import { existsSync, readFileSync } from 'node:fs'
import sitemap from '@astrojs/sitemap'
import type { AstroIntegration } from 'astro'
import { defaultTreeAdapter as tree, parse } from 'parse5'
import type { DefaultTreeAdapterTypes as DOM } from 'parse5'

export function normalizePath(pathname: string): string {
  return pathname.replace(/\/$/, '') || '/'
}

export function hasNoindexMeta(html: string): boolean {
  let found = false
  const visit = (node: DOM.Node): void => {
    if (found) return
    if (tree.isElementNode(node) && node.tagName === 'meta') {
      const name = node.attrs.find((a) => a.name.toLowerCase() === 'name')?.value?.toLowerCase()
      const content = node.attrs.find((a) => a.name.toLowerCase() === 'content')?.value ?? ''
      if (name === 'robots' && /\bnoindex\b/i.test(content)) {
        found = true
        return
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(visit)
  }
  visit(parse(html))
  return found
}

/** Omit static aliases and noindex pages (drafts, search, 404) from the sitemap. */
export default function postSitemap(base: string): AstroIntegration[] {
  const excluded = new Set<string>()
  const basePrefix = base.replace(/\/$/, '')
  let publicDir: URL
  let directoryFormat: boolean
  const collect: AstroIntegration = {
    name: 'post-alias-sitemap',
    hooks: {
      'astro:config:done': ({ config }) => {
        publicDir = config.publicDir
        directoryFormat = config.build.format === 'directory'
      },
      'astro:build:done': ({ dir, assets }) => {
        const toSitePath = (outputPath: string) => {
          const relative = outputPath.replace(directoryFormat ? /\/index\.html$/ : /\.html$/, '')
          const cleaned = relative === 'index' && !directoryFormat ? '' : relative
          return normalizePath(cleaned ? `${basePrefix}/${cleaned}` : basePrefix || '/')
        }

        for (const [route, files] of assets.entries()) {
          for (const file of files) {
            const outputPath = file.href.slice(dir.href.length)
            if (route === '/[...alias]') {
              // Astro skips a generated page when a public file already occupies its URL.
              if (existsSync(new URL(outputPath, publicDir))) {
                throw new Error(`Post alias conflicts with public file: ${decodeURI(outputPath)}`)
              }
              excluded.add(toSitePath(outputPath))
              continue
            }
            if (outputPath.endsWith('.html') && existsSync(file)) {
              const html = readFileSync(file, 'utf8')
              if (hasNoindexMeta(html)) {
                excluded.add(toSitePath(outputPath))
              }
            }
          }
        }
      }
    }
  }
  return [
    collect,
    sitemap({ filter: (url) => !excluded.has(normalizePath(new URL(url).pathname)) })
  ]
}

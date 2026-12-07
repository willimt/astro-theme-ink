import { defaultTreeAdapter as tree, parseFragment } from 'parse5'
import type { DefaultTreeAdapterTypes as DOM } from 'parse5'

interface Article {
  path: string
  aliases: string[]
  title: string
  description: string
  language: string
  html?: string
}

interface Preview {
  article: Article
  links: string[]
  heading: string
  excerpt: string
}

const headings = /^h[1-6]$/
const blocks = new Set('p pre ul ol dl blockquote table figcaption'.split(' '))
const permitted = new Set(
  'p pre code ul ol li dl dt dd blockquote table thead tbody tfoot tr th td figcaption strong b em i kbd sub sup del mark br'.split(
    ' '
  )
)
const omitted = new Set(
  'script style noscript template iframe object embed form button svg annotation'.split(' ')
)
const attr = (el: DOM.Element, name: string) => el.attrs.find((a) => a.name === name)?.value
const escapeText = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function shown(node: DOM.Element) {
  return (
    !omitted.has(node.tagName) &&
    attr(node, 'hidden') === undefined &&
    attr(node, 'aria-hidden') !== 'true' &&
    !attr(node, 'class')?.split(/\s+/).includes('katex-html')
  )
}

/** Collect public article references from rendered links, never from Markdown/code examples. */
function bodyLinks(html: string) {
  const links = new Set<string>()
  const visit = (node: DOM.ChildNode) => {
    if (!tree.isElementNode(node) || !shown(node) || ['pre', 'code'].includes(node.tagName)) return
    if (node.tagName === 'a' && attr(node, 'download') === undefined) {
      const href = attr(node, 'href')
      if (href && !href.startsWith('#')) links.add(href)
    }
    node.childNodes.forEach(visit)
  }
  parseFragment(html).childNodes.forEach(visit)
  return links
}

function articleBlocks(html: string) {
  const result: DOM.Element[] = []
  const visit = (node: DOM.ChildNode) => {
    if (!tree.isElementNode(node) || !shown(node)) return
    if (headings.test(node.tagName) || blocks.has(node.tagName)) result.push(node)
    else node.childNodes.forEach(visit)
  }
  parseFragment(html).childNodes.forEach(visit)
  return result
}

// Serialize only inert text and formatting. Images contribute alt text; URLs, attributes,
// scripts and live embeds never enter the referring article.
function excerpt(elements: DOM.Element[], id: string) {
  const index = id
    ? elements.findIndex((node) => headings.test(node.tagName) && attr(node, 'id') === id)
    : -1
  const section = elements[index]
  const level = section ? Number(section.tagName.slice(1)) : 0
  let remaining = 1400
  const render = (node: DOM.ChildNode): string => {
    if (remaining <= 0) return ''
    if (tree.isTextNode(node)) {
      const text = node.value.slice(0, remaining).replace(/[\uD800-\uDBFF]$/u, '')
      remaining -= text.length
      if (text.length < node.value.length) {
        remaining = 0
        return escapeText(text) + '…'
      }
      return escapeText(text)
    }
    if (!tree.isElementNode(node) || !shown(node)) return ''
    if (node.tagName === 'img') return render(tree.createTextNode(attr(node, 'alt') ?? ''))
    if (node.tagName === 'br') return '<br>'
    const inner = node.childNodes.map(render).join('')
    if (!inner.trim()) return ''
    if (headings.test(node.tagName)) return `<h3>${inner}</h3>`
    return permitted.has(node.tagName) ? `<${node.tagName}>${inner}</${node.tagName}>` : inner
  }
  const heading = section ? section.childNodes.map(render).join('') : ''
  const pieces: string[] = []
  for (let i = index + 1; i < elements.length && pieces.length < 8 && remaining > 0; i++) {
    const el = elements[i]
    if (headings.test(el.tagName) && Number(el.tagName.slice(1)) <= level) break
    const piece = render(el)
    if (piece) pieces.push(piece)
  }
  return { heading, excerpt: pieces.join('') }
}

function routeKey(url: URL) {
  return url.pathname
    .replace(/\/(?:index\.html)?$/, '')
    .split('/')
    .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
    .join('/')
}

export function articlePreviews(
  html: string,
  page: URL,
  site: URL | undefined,
  articles: Article[],
  extraHrefs: string[] = []
) {
  const links = bodyLinks(html)
  for (const href of extraHrefs) {
    if (href) links.add(href)
  }
  if (!links.size) return []
  const routes = new Map<string, Article>()
  for (const article of articles) {
    for (const path of [article.path, ...article.aliases])
      routes.set(routeKey(new URL(path, page)), article)
  }
  const current = routes.get(routeKey(page))
  const parsed = new Map<Article, DOM.Element[]>()
  const previews = new Map<string, Preview>()
  for (const href of links) {
    const url = URL.parse(href, page)
    if (
      !url ||
      !['https:', 'http:'].includes(url.protocol) ||
      (url.origin !== page.origin && url.origin !== site?.origin)
    )
      continue
    let article: Article | undefined
    let id: string
    try {
      article = routes.get(routeKey(url))
      id = decodeURIComponent(url.hash.slice(1))
    } catch {
      continue // An invalid authored escape must not prevent a build.
    }
    if (!article || article === current) continue
    const key = JSON.stringify([article.path, id])
    const previous = previews.get(key)
    if (previous) {
      previous.links.push(href)
      continue
    }
    let elements = parsed.get(article)
    if (!elements) {
      elements = articleBlocks(article.html ?? '')
      parsed.set(article, elements)
    }
    previews.set(key, { article, links: [href], ...excerpt(elements, id) })
  }
  return [...previews.values()]
}

/** Find other articles whose rendered body links point to the current page. */
export function articleBacklinks(page: URL, site: URL | undefined, articles: Article[]): Article[] {
  const routes = new Map<string, Article>()
  for (const article of articles) {
    for (const path of [article.path, ...article.aliases]) {
      routes.set(routeKey(new URL(path, page)), article)
    }
  }
  const current = routes.get(routeKey(page))
  if (!current) return []
  const seen = new Set<Article>()
  const backlinks: Article[] = []
  for (const article of articles) {
    if (article === current || seen.has(article)) continue
    for (const href of bodyLinks(article.html ?? '')) {
      const url = URL.parse(href, page)
      if (
        !url ||
        !['https:', 'http:'].includes(url.protocol) ||
        (url.origin !== page.origin && url.origin !== site?.origin)
      ) {
        continue
      }
      if (routes.get(routeKey(url)) === current) {
        seen.add(article)
        backlinks.push(article)
        break
      }
    }
  }
  return backlinks
}

import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parse } from 'parse5'
import sharp from 'sharp'

// Run explicitly after a build. Only inspect article images on the requested host.
const host = process.argv[2]
if (!host || process.argv.length !== 3 || !/^[a-z\d.-]+$/i.test(host)) {
  throw new Error('Usage: node scripts/cache-image-sizes.mjs cdn.example.com')
}
const cache = 'src/data/image-dimensions.json'
const dimensions = existsSync(cache) ? JSON.parse(await readFile(cache, 'utf8')) : {}
const sources = new Set()
function collect(node, inArticle = false) {
  const attr = (key) => node.attrs?.find(({ name }) => name === key)?.value
  inArticle ||= (attr('class') ?? '').split(/\s+/).includes('prose')
  if (inArticle && node.tagName === 'img') {
    const src = attr('src')
    if (src?.startsWith('https://') && new URL(src).hostname === host.toLowerCase())
      sources.add(src)
  }
  for (const child of node.childNodes ?? []) collect(child, inArticle)
}
for (const file of await readdir('dist/blog', { recursive: true })) {
  if (file.endsWith('.html')) collect(parse(await readFile(path.join('dist/blog', file), 'utf8')))
}

async function getSize(src) {
  // Image dimensions normally live near the start. Bound the transfer even if
  // the server ignores Range, and keep redirects within the explicit host boundary.
  const limit = 1024 * 1024
  const response = await fetch(src, {
    headers: { Range: `bytes=0-${limit - 1}` },
    signal: AbortSignal.timeout(20_000),
    redirect: 'error'
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    const bytes = chunk.subarray(0, limit - length)
    chunks.push(bytes)
    length += bytes.length
    if (length >= limit) break
  }
  const { width, height, autoOrient } = await sharp(Buffer.concat(chunks)).metadata()
  if (!width || !height) throw new Error('Dimensions unavailable in the image header')
  return [autoOrient?.width ?? width, autoOrient?.height ?? height]
}

const missing = [...sources].filter((src) => !Object.hasOwn(dimensions, src))
let added = 0
for (let i = 0; i < missing.length; i += 4) {
  await Promise.all(
    missing.slice(i, i + 4).map(async (src) => {
      try {
        dimensions[src] = await getSize(src)
        added++
      } catch (error) {
        console.error(`${src}: ${error.cause?.message ?? error.message}`)
        process.exitCode = 1
      }
    })
  )
}
if (added) {
  await mkdir(path.dirname(cache), { recursive: true })
  const entries = Object.entries(dimensions).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const lines = entries.map(([url, size]) => `  ${JSON.stringify(url)}: [${size.join(', ')}]`)
  await writeFile(cache, `{\n${lines.join(',\n')}\n}\n`)
}
console.log(
  `${sources.size - missing.length + added}/${sources.size} image sizes available for ${host} (${added} added)`
)

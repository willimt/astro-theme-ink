import assert from 'node:assert/strict'
import test from 'node:test'
import { articleBacklinks, articlePreviews } from '../src/utils/side-reading.ts'

const page = new URL('http://localhost:4321/ink/blog/welcome/')
const site = new URL('https://ink.example.org')
const article = {
  path: '/ink/blog/guide',
  aliases: ['/ink/old-guide'],
  title: 'Guide',
  description: 'A quick guide',
  language: 'en',
  html: '<p>Introduction.</p><h2 id="部署">部署</h2><ul><li>Run <code>build</code>.</li></ul><h3>Server</h3><blockquote>Check logs.</blockquote><h2 id="end">End</h2><p>Other section.</p>'
}
const current = { ...article, path: page.pathname, aliases: [] }
const previews = (html, target = article) => articlePreviews(html, page, site, [current, target])

test('section previews resolve subpath, absolute site URL and aliases; keep authored links intact', () => {
  const html =
    '<a href="../guide/#%E9%83%A8%E7%BD%B2">next</a><a href="https://ink.example.org/ink/old-guide?via=old#部署">old</a>' +
    '<a href="/ink/blog/welcome">self</a><a href="#local">same page</a><a href="/ink/blog/2">list</a>' +
    '<a href="/ink/blog/draft">private</a><a href="https://outside.test/ink/blog/guide">external</a>' +
    '<a href="/blog/guide">outside base</a><a href="/ink/blog/guide" download>file</a><pre><a href="/ink/blog/guide">example</a></pre>'
  const [view, ...rest] = previews(html)
  assert.equal(rest.length, 0)
  assert.deepEqual(view.links, [
    '../guide/#%E9%83%A8%E7%BD%B2',
    'https://ink.example.org/ink/old-guide?via=old#部署'
  ])
  assert.equal(view.heading, '部署')
  assert.equal(
    view.excerpt,
    '<ul><li>Run <code>build</code>.</li></ul><h3>Server</h3><blockquote>Check logs.</blockquote>'
  )
})

test('previews retain safe formatting, limit output and never include active content or remote media', () => {
  const body =
    '<p onclick="bad()"><a href="https://outside.test">Docs</a> <strong>guide</strong> &amp; &lt;safe&gt; <img src="remote.png" alt="example"></p>' +
    '<script>bad()</script><iframe src="outside">iframe</iframe><p hidden>hidden</p><pre><code>' +
    'x'.repeat(2000) +
    '</code></pre>'
  const [view] = previews('<a href="/ink/blog/guide#missing">preview</a>', {
    ...article,
    html: body
  })
  assert.equal(view.heading, '')
  assert.match(view.excerpt, /Docs <strong>guide<\/strong> &amp; &lt;safe&gt; example/)
  assert.match(view.excerpt, /…<\/code><\/pre>/)
  assert.doesNotMatch(view.excerpt, /iframe|script|outside|remote|onclick|hidden|bad\(/)
  assert.ok(view.excerpt.length < 1600)
})

test('articleBacklinks discovers referring articles via path or alias and feeds extraHrefs previews', () => {
  const referer = {
    path: '/ink/blog/notes',
    aliases: [],
    title: 'Notes',
    description: 'Notes referring to welcome',
    language: 'en',
    html: '<p>See <a href="/ink/blog/welcome#intro">welcome</a>.</p>'
  }
  const viaAlias = {
    path: '/ink/blog/other',
    aliases: [],
    title: 'Other',
    description: 'Via alias',
    language: 'en',
    html: '<p>Old link <a href="/ink/old-welcome">old</a>.</p><pre><a href="/ink/blog/welcome">ignored</a></pre>'
  }
  const target = { ...current, aliases: ['/ink/old-welcome'] }
  const backlinks = articleBacklinks(page, site, [referer, viaAlias, target, article])
  assert.deepEqual(
    backlinks.map((b) => b.path),
    ['/ink/blog/notes', '/ink/blog/other']
  )

  const previewsWithBacklinks = articlePreviews(
    '<p>No inline links</p>',
    page,
    site,
    [referer, viaAlias, target],
    backlinks.map((b) => b.path)
  )
  assert.deepEqual(
    previewsWithBacklinks.map((p) => p.article.path),
    ['/ink/blog/notes', '/ink/blog/other']
  )
})

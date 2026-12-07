import assert from 'node:assert/strict'
import test from 'node:test'
import rehypeCallouts from '../src/plugins/rehype-callouts.ts'

const el = (tagName, children = [], properties = {}) => ({
  type: 'element',
  tagName,
  properties,
  children
})
const text = (value) => ({ type: 'text', value })

test('rehypeCallouts converts all five GitHub-style callout markers and custom titles', () => {
  for (const type of ['note', 'tip', 'important', 'warning', 'caution']) {
    const quote = el('blockquote', [el('p', [text(`[!${type.toUpperCase()}]\nLine one`)])])
    const root = { type: 'root', children: [quote] }
    rehypeCallouts()(root)
    assert.equal(quote.tagName, 'aside')
    assert.deepEqual(quote.properties.className, ['callout', `callout-${type}`])
    assert.equal(quote.properties['data-callout'], type)
    assert.equal(quote.children[0].children[1].children[0].value.length > 0, true)
    assert.equal(quote.children[1].children[0].value, 'Line one')
  }

  const custom = el('blockquote', [
    el('p', [text('[!TIP] Custom heading'), el('br'), text('Body '), el('strong', [text('text')])]),
    el('p', [text('Second paragraph')])
  ])
  rehypeCallouts()({ type: 'root', children: [custom] })
  assert.equal(custom.children[0].children[1].children[0].value, 'Custom heading')
  assert.equal(custom.children[1].children[0].value, 'Body ')
  assert.equal(custom.children[1].children[1].tagName, 'strong')
  assert.equal(custom.children[2].children[0].value, 'Second paragraph')
})

test('rehypeCallouts supports Chinese default titles and leaves ordinary blockquotes unchanged', () => {
  const zh = el('blockquote', [el('p', [text('[!WARNING]\nCareful')])])
  rehypeCallouts({ chinese: true })({ type: 'root', children: [zh] })
  assert.equal(zh.children[0].children[1].children[0].value, '注意')

  const normal = el('blockquote', [el('p', [text('Just a quote')])])
  rehypeCallouts()({ type: 'root', children: [normal] })
  assert.equal(normal.tagName, 'blockquote')
})

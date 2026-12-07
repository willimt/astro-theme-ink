import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getPostAliases,
  getRelatedPosts,
  getSeriesNavigation,
  tagSlug,
  tagUrl
} from '../src/utils/post-navigation.ts'

const entry = (id, data = {}) => ({ id, data })

test('post aliases normalize trailing slashes and URL encoding, and retain the canonical entry id', () => {
  const post = entry('library/index', { aliases: ['/blog/old/', '/%E4%B9%A6'] })
  assert.deepEqual(getPostAliases([post]), [
    { alias: 'blog/old', postId: 'library/index' },
    { alias: '书', postId: 'library/index' }
  ])
  assert.deepEqual(getPostAliases([entry('other')]), [])
})

test('aliases reject duplicate paths, canonical posts, external URLs and ambiguous segments', () => {
  const post = entry('library/index', { aliases: ['/past'] })
  for (const alias of [
    '/past/',
    '/Past',
    '/blog/library',
    'elsewhere',
    '//host',
    '/',
    '/%2e%2e',
    '/one%2ftwo',
    '/a?b',
    '/#c'
  ]) {
    assert.throws(
      () => getPostAliases([post, entry('other', { aliases: [alias] })]),
      /alias/i,
      alias
    )
  }
})

test('series respect author order, gaps, endpoints and publication visibility', () => {
  const first = entry('basics', { series: { name: 'Spike', order: 10 } })
  const second = entry('mechanics', { series: { name: 'Spike', order: 20 } })
  const other = entry('standalone')
  const published = [second, other, first]
  assert.deepEqual(getSeriesNavigation(first, published), {
    name: 'Spike',
    parts: [first, second],
    position: 1,
    total: 2,
    previous: undefined,
    next: second
  })
  assert.equal(getSeriesNavigation(second, published).previous, first)
  assert.equal(getSeriesNavigation(second, published).next, undefined)
  assert.equal(getSeriesNavigation(first, [second, other]), undefined)
  assert.equal(getSeriesNavigation(first, [first, other]), undefined)
  assert.equal(getSeriesNavigation(other, published), undefined)
  assert.throws(
    () => getSeriesNavigation(first, [...published, entry('another', first.data)]),
    /Duplicate order/
  )
})

test('tagSlug and tagUrl safely normalize slashes and encode special characters', () => {
  assert.equal(tagSlug('astro'), 'astro')
  assert.equal(tagSlug('ui/ux'), 'ui-ux')
  assert.equal(tagSlug('c#'), 'c#')
  assert.equal(tagUrl('astro'), '/tags/astro')
  assert.equal(tagUrl('ui/ux'), '/tags/ui-ux')
  assert.equal(tagUrl('c#'), '/tags/c%23')
  assert.equal(tagUrl('c++'), '/tags/c%2B%2B')
  assert.equal(tagUrl('主题'), '/tags/%E4%B8%BB%E9%A2%98')
  assert.equal(tagUrl('c#', '/astro-theme-ink/'), '/astro-theme-ink/tags/c%23')
})

test('getRelatedPosts scores shared tags and series, breaking ties by publishDate', () => {
  const target = entry('current', {
    tags: ['astro', 'unocss'],
    series: { name: 'Guide', order: 1 },
    publishDate: new Date('2026-08-01')
  })
  const twoTags = entry('two-tags', {
    tags: ['astro', 'unocss'],
    publishDate: new Date('2026-05-01')
  })
  const oneTagSeries = entry('tag-series', {
    tags: ['astro'],
    series: { name: 'Guide', order: 2 },
    publishDate: new Date('2026-07-01')
  })
  const oneTagNewer = entry('tag-newer', {
    tags: ['astro'],
    publishDate: new Date('2026-09-01')
  })
  const unrelated = entry('unrelated', {
    tags: ['life'],
    publishDate: new Date('2026-10-01')
  })
  const related = getRelatedPosts(
    target,
    [target, unrelated, oneTagNewer, oneTagSeries, twoTags],
    3
  )
  assert.deepEqual(
    related.map((p) => p.id),
    ['two-tags', 'tag-series', 'tag-newer']
  )
})

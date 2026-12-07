import assert from 'node:assert/strict'
import test from 'node:test'
import { hasNoindexMeta, normalizePath } from '../src/plugins/post-sitemap.ts'

test('hasNoindexMeta detects robots noindex directives regardless of attribute order or case', () => {
  assert.equal(
    hasNoindexMeta('<html><head><meta name="robots" content="noindex, nofollow"></head></html>'),
    true
  )
  assert.equal(
    hasNoindexMeta('<html><head><meta content="NOINDEX" name="ROBOTS"></head></html>'),
    true
  )
  assert.equal(
    hasNoindexMeta('<html><head><meta name="robots" content="index, follow"></head></html>'),
    false
  )
  assert.equal(
    hasNoindexMeta('<html><head><meta name="description" content="noindex"></head></html>'),
    false
  )
  assert.equal(hasNoindexMeta('<html><head><title>Normal</title></head></html>'), false)
})

test('normalizePath removes trailing slashes except for root', () => {
  assert.equal(normalizePath('/'), '/')
  assert.equal(normalizePath('/search/'), '/search')
  assert.equal(normalizePath('/astro-theme-ink/search/'), '/astro-theme-ink/search')
})

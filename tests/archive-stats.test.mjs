import assert from 'node:assert/strict'
import test from 'node:test'
import { buildArchiveStats, countWords } from '../src/utils/archive-stats.ts'

test('countWords strips Markdown syntax and counts CJK characters plus Latin tokens', () => {
  assert.equal(countWords(''), 0)
  assert.equal(countWords('```js\nconst ignored = 1\n```\n你好 Astro **world**!'), 4)
})

test('buildArchiveStats computes totals, year span and a 52-week heatmap grid', () => {
  const now = new Date('2026-12-07T00:00:00Z')
  const stats = buildArchiveStats(
    [
      { publishDate: new Date('2024-03-01'), body: '旧文 ten words' },
      { publishDate: new Date('2026-12-06'), body: '近作一' },
      { publishDate: new Date('2026-12-06'), body: '近作二' }
    ],
    now
  )
  assert.equal(stats.totalPosts, 3)
  assert.equal(stats.firstYear, 2024)
  assert.equal(stats.lastYear, 2026)
  assert.equal(stats.totalWords, 10)
  assert.equal(stats.heatmap.weeks.length, 52)
  assert.equal(stats.heatmap.weeks[0].length, 7)
  assert.equal(stats.heatmap.maxCount, 2)
  assert.equal(stats.heatmap.activeDays, 1)
  const cell = stats.heatmap.weeks.flat().find((c) => c.date === '2026-12-06')
  assert.deepEqual(cell, { date: '2026-12-06', count: 2, level: 4 })
})

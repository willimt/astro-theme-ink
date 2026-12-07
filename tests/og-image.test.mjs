import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { buildPostOgSvg, wrapOgTitle } from '../src/utils/og-image.ts'

test('wrapOgTitle wraps CJK and Latin titles cleanly within line bounds', () => {
  assert.deepEqual(wrapOgTitle('Short title'), ['Short title'])
  const wrapped = wrapOgTitle(
    '这是一段特别特别长的中文博客文章标题用来验证超过三行之后自动换行和省略号截断效果是否足够自然美观且不会溢出画布边界'
  )
  assert.equal(wrapped.length, 3)
  assert.match(wrapped[2], /…$/)
})

test('buildPostOgSvg escapes XML, adapts palettes and rasterizes cleanly to PNG', async () => {
  const svg = buildPostOgSvg({
    title: 'Astro & <Ink> 博客卡片测试',
    dateLabel: '2026年12月7日',
    tags: ['astro', 'unocss', 'theme', 'extra'],
    siteTitle: "Hansen's ink",
    author: 'Hansen W.',
    palette: 'fresh'
  })
  assert.match(svg, /Astro &amp; &lt;Ink&gt; 博客卡片测试/)
  assert.match(svg, /#f5f7fa/)
  assert.match(svg, /#astro   #unocss   #theme/)
  assert.doesNotMatch(svg, /#extra/)

  const png = await sharp(Buffer.from(svg)).png().toBuffer()
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  const meta = await sharp(png).metadata()
  assert.equal(meta.width, 1200)
  assert.equal(meta.height, 630)
})

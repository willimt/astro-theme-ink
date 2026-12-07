import type { APIRoute, GetStaticPaths } from 'astro'
import { getCollection, type CollectionEntry } from 'astro:content'
import sharp from 'sharp'
import { config } from '@/site-config'
import { formatDate } from '@/utils'
import { articleLanguage } from '@/utils/locale'
import { buildPostOgSvg } from '@/utils/og-image'

export const prerender = true

export const getStaticPaths = (async () => {
  const posts = await getCollection('blog', ({ data }) => !data.heroImage)
  return posts.map((post) => ({
    params: { slug: post.id.replace(/\/index$/, '') },
    props: { post }
  }))
}) satisfies GetStaticPaths

interface Props {
  post: CollectionEntry<'blog'>
}

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as Props
  const { data } = post
  const svg = buildPostOgSvg({
    title: data.title,
    dateLabel: formatDate(data.publishDate, articleLanguage(data.language)),
    tags: data.tags,
    siteTitle: config.site.title,
    author: config.site.author,
    palette: config.site.palette
  })
  const png = await sharp(Buffer.from(svg)).png().toBuffer()
  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png' }
  })
}

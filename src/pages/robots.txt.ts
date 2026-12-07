import type { APIRoute } from 'astro'
import { withBase } from '@/utils'

export const GET: APIRoute = ({ site, url }) => {
  const sitemap = new URL(withBase('/sitemap-index.xml'), site ?? url)
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${sitemap.href}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  })
}

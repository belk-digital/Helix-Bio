import { buildSitemapXml } from '@/lib/sitemap'

// Served publicly at /sitemap.xml through the rewrite in next.config.ts.
//
// Do not move this back to app/sitemap.ts, or to app/sitemap.xml/route.ts: Next.js 16's Vercel
// build step ships any route whose path ends in /sitemap.xml as a fixed file and ignores
// `revalidate`, so the sitemap froze at each deploy (vercel/next.js#99055).
export const revalidate = 3600

export async function GET() {
  const xml = await buildSitemapXml()
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } })
}

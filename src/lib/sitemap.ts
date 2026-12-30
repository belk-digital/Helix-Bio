import type { MetadataRoute } from 'next'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

const baseUrl = process.env.NEXT_PUBLIC_SERVER_URL || 'https://helixbiochem.com'

type Freq = MetadataRoute.Sitemap[number]['changeFrequency']

// Grouped by crawl priority rather than alphabetically, so the sitemap's own ordering
// reflects which pages matter most (highest first) — homepage/shop first, then core
// conversion-adjacent pages, then supporting/legal pages.
//
// `lastModified` is deliberately NOT set for pages whose content has no reliable "last changed"
// date. Emitting `new Date()` (the request time) made every static URL claim it changed on every
// regeneration, which teaches search engines to ignore <lastmod> everywhere. Where a truthful date
// exists (home / shop / blog index — derived from the newest product/post below) it is applied;
// otherwise it falls back to STATIC_PAGES_LAST_REVIEWED, a fixed "last reviewed" date rather than
// a dynamic one, updated by hand when these static pages' content actually changes.
const STATIC_PAGES_LAST_REVIEWED = new Date('2026-12-12')

const STATIC_PATHS: { path: string; priority: number; changeFrequency: Freq }[] = [
  { path: '', priority: 1.0, changeFrequency: 'daily' },
  { path: '/shop', priority: 0.9, changeFrequency: 'daily' },
  { path: '/blog', priority: 0.8, changeFrequency: 'daily' },
  { path: '/peptide-calculator', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/certificates', priority: 0.6, changeFrequency: 'weekly' },
  { path: '/about-us', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/faq', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/affiliates', priority: 0.5, changeFrequency: 'monthly' },
  { path: '/contact-us', priority: 0.5, changeFrequency: 'yearly' },
  { path: '/privacy-policy', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/terms-and-conditions', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/refund-policy', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/shipping-policy', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/medical-disclaimer', priority: 0.3, changeFrequency: 'yearly' },
]

function entry(
  path: string,
  opts?: { lastModified?: Date; priority?: number; changeFrequency?: Freq },
): MetadataRoute.Sitemap[number] {
  return {
    url: `${baseUrl}${path}`,
    ...(opts?.lastModified ? { lastModified: opts.lastModified } : {}),
    ...(opts?.priority !== undefined ? { priority: opts.priority } : {}),
    ...(opts?.changeFrequency ? { changeFrequency: opts.changeFrequency } : {}),
  }
}

function newest(dates: (Date | undefined)[]): Date | undefined {
  const valid = dates.filter((d): d is Date => !!d && !Number.isNaN(d.getTime()))
  return valid.length ? new Date(Math.max(...valid.map((d) => d.getTime()))) : undefined
}

/**
 * Collects every sitemap entry. Database errors are deliberately NOT caught: the route that calls
 * this is regenerated hourly, and when a regeneration throws, the last good copy keeps being
 * served. Swallowing the error would replace it with a sitemap that is missing most URLs.
 */
async function getSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  const payload = await getPayload({ config: configPromise })
  const [{ docs: products }, { docs: posts }] = await Promise.all([
    payload.find({
      collection: 'products',
      // isVisible: false covers internal/test products that are active (purchasable) but not
      // meant to be publicly discoverable — same flag already used to hide them from the shop
      // grid, search, and mega menu.
      where: { and: [{ status: { equals: 'active' } }, { isVisible: { not_equals: false } }] },
      limit: 1000,
      depth: 0,
    }),
    payload.find({
      collection: 'blog-posts',
      where: { status: { equals: 'published' } },
      limit: 1000,
      depth: 0,
    }),
  ])

  const productDates: Date[] = []
  const postDates: Date[] = []

  const productEntries = products.map((product) => {
    const lastModified = product.updatedAt ? new Date(product.updatedAt) : undefined
    if (lastModified) productDates.push(lastModified)
    return entry(`/product/${product.slug}`, { lastModified, priority: 0.8, changeFrequency: 'weekly' })
  })

  const postEntries = posts.map((post) => {
    const lastModified = post.updatedAt ? new Date(post.updatedAt) : undefined
    if (lastModified) postDates.push(lastModified)
    return entry(`/${post.slug}`, { lastModified, priority: 0.6, changeFrequency: 'monthly' })
  })

  // Truthful dates for the listing pages: they change when their contents change.
  const derivedLastModified: Record<string, Date | undefined> = {
    '': newest([...productDates, ...postDates]),
    '/shop': newest(productDates),
    '/blog': newest(postDates),
  }

  const staticEntries = STATIC_PATHS.map(({ path, priority, changeFrequency }) =>
    entry(path, {
      priority,
      changeFrequency,
      lastModified: derivedLastModified[path] ?? STATIC_PAGES_LAST_REVIEWED,
    }),
  )

  return [...staticEntries, ...productEntries, ...postEntries]
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/** Builds the XML served at /sitemap.xml (same format Next.js produces for a sitemap.ts file). */
export async function buildSitemapXml(): Promise<string> {
  const entries = await getSitemapEntries()

  const body = entries
    .map(({ url, lastModified, changeFrequency, priority }) =>
      [
        '<url>',
        `<loc>${escapeXml(url)}</loc>`,
        lastModified ? `<lastmod>${new Date(lastModified).toISOString()}</lastmod>` : '',
        changeFrequency ? `<changefreq>${changeFrequency}</changefreq>` : '',
        priority !== undefined ? `<priority>${priority}</priority>` : '',
        '</url>',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
}

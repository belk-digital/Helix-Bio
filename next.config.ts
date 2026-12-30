import { withPayload } from '@payloadcms/next/withPayload'
import createNextIntlPlugin from 'next-intl/plugin'
import { withSentryConfig } from '@sentry/nextjs'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts')

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

const nextConfig: NextConfig = {
  productionBrowserSourceMaps: false,
  typescript: {
    ignoreBuildErrors: false,
  },
  // Next 16 no longer runs ESLint as part of `next build` (the old `eslint.ignoreDuringBuilds`
  // option was removed from NextConfig) — lint separately with `pnpm lint`.
  images: {
    // Kept off deliberately: Vercel's Hobby plan caps Image Optimization at 1,000 unique
    // source images/month, then requests start failing. This catalog has 100+ products with
    // multiple images each, so re-enabling this on the free plan would break images sitewide
    // once traffic/catalog size grows past the quota. Revisit if/when on a paid Vercel plan
    // (or self-hosting where sharp runs uncapped — see Dockerfile, which already supports it).
    unoptimized: true,
    localPatterns: [
      {
        pathname: '/api/media/file/**',
      },
      {
        pathname: '/**',
      },
    ],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'pub-4c2ad32bd46946819b7bd8c103044a10.r2.dev',
        port: '',
        pathname: '/**',
      },
      {
        // Current R2 bucket (set via R2_PUBLIC_URL) — the old hostname above is kept in
        // case any already-stored media URLs still point at it.
        protocol: 'https',
        hostname: 'pub-82f90d490a8048aa9629f0ae3ea6f567.r2.dev',
        port: '',
        pathname: '/**',
      },
    ],
  },
  async redirects() {
    return [
      // Product 121 was renamed Retatrutide -> GLP-3RTA (see scripts/rename-glp-products.ts),
      // which also changed its slug, so /product/retatrutide stopped resolving. With no redirect
      // it fell through to the existence check in product/[slug]/layout.tsx and served the global
      // 404 "Formula Not Found" page, which Next renders with <meta name="robots" content="noindex">
      // — hence Search Console reporting the old URL as "Excluded by 'noindex' tag" while the new
      // URL inherited none of its search equity.
      //
      // `statusCode: 301` rather than `permanent: true` on purpose: `permanent` emits a 308. Both
      // are permanent and Google honours them the same way, but 301 is the status this migration
      // specifies and the one third-party SEO crawlers and log analysis expect here.
      //
      // The source is an exact path, not a wildcard: every other unknown product slug must keep
      // the genuine 404 from the layout guard. Next forwards the query string automatically, and
      // the destination is a different path that returns 200, so this cannot loop.
      { source: '/product/retatrutide', destination: '/product/glp-3rta', statusCode: 301 },
      // Product 123 was renamed Tirzepatide -> GLP-1TRZ in the same pass, with the same
      // consequence: /product/tirzepatide 404s and its search equity goes nowhere. Both renames
      // are confirmed permanent, so both old URLs get a 301 to the SAME product record under its
      // new slug — this maps a URL, it asserts nothing about the compounds themselves.
      //
      // No -spray entries: /product/retatrutide-spray and /product/tirzepatide-spray never
      // existed (zero commits in full git history), so there is no origin URL to redirect.
      { source: '/product/tirzepatide', destination: '/product/glp-1trz', statusCode: 301 },
      // The two SS-31 monograph posts (blog-posts id 46 and id 109) covered nearly identical
      // ground — names, cardiolipin mechanism, trial evidence, FDA status — splitting Google's
      // ranking signal between them. id 109 (published 2026-11-16) is the more complete,
      // canonical version; id 46's unique sections (sequence/CAS, identity verification, the
      // mitochondrial-peptide comparison) were merged into id 109, so id 46 is now retired here.
      { source: '/ss-31-peptide-elamipretide-cardiolipin-fda-status', destination: '/ss-31-elamipretide-names-trial-evidence', statusCode: 301 },
    ]
  },
  async rewrites() {
    return [
      // IndexNow ownership file: engines require https://<host>/<key>.txt at the site root.
      // afterFiles semantics mean real files in /public (llms.txt, llms-full.txt) still win.
      { source: '/:k([A-Za-z0-9-]{8,128}).txt', destination: '/api/indexnow/key?k=:k' },
      // See src/app/api/sitemap/route.ts for why this is not a sitemap.ts file.
      { source: '/sitemap.xml', destination: '/api/sitemap' },
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  turbopack: {
    root: path.resolve(dirname),
  },
  // Next.js streams <title>/meta/canonical/OG tags in on any page whose generateMetadata
  // depends on async data (every CMS-driven page here) instead of blocking on them, on the
  // assumption that the requester will render the follow-up JS and pick the tags up then.
  // Its default bot list already blocks-and-waits for Bing/Twitter/Facebook/etc. for exactly
  // this reason, but deliberately excludes plain "Googlebot", trusting its headless renderer
  // to catch the injected tags in a later render pass — a separate, slower queue than the
  // initial crawl. Adding Googlebot to the default list (verbatim, from next/dist/shared/lib/
  // router/utils/html-bots.js) forces the same safe blocking behavior for it too, so title/
  // description/canonical/robots are guaranteed present on Google's very first fetch.
  htmlLimitedBots:
    /Googlebot|[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight/i,
}

export default withSentryConfig(
  withPayload(withNextIntl(nextConfig), { devBundleServerPackages: false }),
  {
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT,
    authToken: process.env.SENTRY_AUTH_TOKEN,
    widenClientFileUpload: true,
    tunnelRoute: '/monitoring',
    silent: !process.env.CI,
  },
)

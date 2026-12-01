import React from 'react'
import { getTranslations, getMessages } from 'next-intl/server'
import { NextIntlClientProvider } from 'next-intl'
import Script from 'next/script'
import { AuthSessionProvider } from '@/components/providers/AuthSessionProvider'
import { LayoutClientWrapper } from '@/components/shared/LayoutClientWrapper'
import { Header } from '@/components/shared/Header'
import { Footer } from '@/components/shared/Footer'
import { SmoothScroll } from '@/components/shared/SmoothScroll'
import { Toaster } from '@/components/ui/sonner'
import { GlobalNavigationSpinner } from '@/components/shared/GlobalNavigationSpinner'
import { CustomScrollbar } from '@/components/shared/CustomScrollbar'
import { AgeGate } from '@/components/shared/AgeGate'
import { HomePreloaderWrapper } from '@/components/home/HomePreloaderWrapper'
import { getOgImageUrl } from '@/lib/utils'

import '@/app/globals.css'

import { GA_MEASUREMENT_ID, CLARITY_PROJECT_ID, FB_PIXEL_ID, IS_PRODUCTION_DEPLOYMENT, IS_PRODUCTION_HOST_JS } from '@/lib/analyticsConfig'
import { MetaPixelPageView } from '@/components/shared/MetaPixelPageView'

export async function generateMetadata() {
  const t = await getTranslations('common')
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SERVER_URL || 'https://helixbiochem.com'),
    title: 'Helix Bio Chem',
    description: t('siteTagline'),
    openGraph: {
      images: [{ url: getOgImageUrl('Helix Bio Chem', t('siteTagline')) }],
    },
    twitter: {
      card: 'summary_large_image',
      images: [getOgImageUrl('Helix Bio Chem', t('siteTagline'))],
    },
  }
}

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const messages = await getMessages()

  return (
    <html lang="en" translate="no" className="min-h-screen notranslate" suppressHydrationWarning>
      <head>
        <meta name="google" content="notranslate" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://pub-0b0f2f98407442588d161ae09cb84207.r2.dev" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=Outfit:wght@100..900&family=Plus+Jakarta+Sans:ital,wght@0,200..800;1,200..800&family=Space+Grotesk:wght@300..700&family=Big+Shoulders+Display:wght@100..900&display=swap"
          rel="stylesheet"
        />
        {IS_PRODUCTION_DEPLOYMENT && GA_MEASUREMENT_ID && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} strategy="afterInteractive" />
            <Script id="ga4-init" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                if (!${IS_PRODUCTION_HOST_JS}) { window['ga-disable-${GA_MEASUREMENT_ID}'] = true; }
                gtag('js', new Date());
                gtag('config', '${GA_MEASUREMENT_ID}');
              `}
            </Script>
          </>
        )}
        {IS_PRODUCTION_DEPLOYMENT && CLARITY_PROJECT_ID && (
          <Script id="microsoft-clarity-init" strategy="afterInteractive">
            {`
              if (${IS_PRODUCTION_HOST_JS}) (function(c,l,a,r,i,t,y){
                  c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
                  t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
                  y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
              })(window, document, "clarity", "script", "${CLARITY_PROJECT_ID}");
            `}
          </Script>
        )}
        {IS_PRODUCTION_DEPLOYMENT && FB_PIXEL_ID && (
          <>
            <Script id="meta-pixel-init" strategy="afterInteractive">
              {`
                if (${IS_PRODUCTION_HOST_JS}) {
                !function(f,b,e,v,n,t,s)
                {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                n.callMethod.apply(n,arguments):n.queue.push(arguments)};
                if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
                n.queue=[];t=b.createElement(e);t.async=!0;
                t.src=v;s=b.getElementsByTagName(e)[0];
                s.parentNode.insertBefore(t,s)}(window, document,'script',
                'https://connect.facebook.net/en_US/fbevents.js');
                fbq('init', '${FB_PIXEL_ID}');
                fbq('track', 'PageView');
                }
              `}
            </Script>
            <noscript
              dangerouslySetInnerHTML={{
                __html: `<img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${FB_PIXEL_ID}&ev=PageView&noscript=1" alt="" />`,
              }}
            />
          </>
        )}
      </head>
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        <AuthSessionProvider>
          <NextIntlClientProvider messages={messages}>
            <div className="min-h-screen bg-cream text-ink font-sans antialiased print:bg-white print:min-h-0">
              <AgeGate />
              <React.Suspense fallback={null}>
                <MetaPixelPageView />
                <GlobalNavigationSpinner />
              </React.Suspense>
              <SmoothScroll>
                <CustomScrollbar />
                <LayoutClientWrapper header={<Header />} footer={<Footer />}>
                  <HomePreloaderWrapper>{children}</HomePreloaderWrapper>
                </LayoutClientWrapper>
                <Toaster />
                {/* The Winter Sale runs without a popup by owner's decision. The
                    sale is announced by the announcement bar and the marquee
                    instead. Re-mount <SalePopup /> here to bring it back. */}
              </SmoothScroll>
            </div>
          </NextIntlClientProvider>
        </AuthSessionProvider>
      </body>
    </html>
  )
}

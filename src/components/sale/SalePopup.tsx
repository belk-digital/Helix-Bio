'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { Link } from '@/i18n/navigation'
import {
  SALE_NAME,
  SALE_TIERS,
  SALE_EXCLUSION_NOTE,
  isSaleActive,
} from '@/lib/sale/autoDiscount'

/**
 * Sale popup: the Winter Sale offer over a dimmed page.
 *
 * The Black Friday artwork was removed with that promotion and deliberately not
 * replaced, so the card states the offer as text read off SALE_NAME and
 * SALE_TIERS rather than carrying an image. Rate and name therefore track the
 * sale configuration and cannot drift from what checkout charges.
 *
 * There is no end-date line: the Winter Sale is open-ended and the popup
 * retires only when SALE_ENDS_AT is set to a past instant.
 */

// Keyed to this sale, so a visitor who dismissed the Black Friday popup still
// sees this one.
const POPUP_DISMISSED_KEY = 'helix-winter-sale-popup-dismissed'
const BADGE_DISMISSED_KEY = 'helix-winter-sale-badge-dismissed'
const OPEN_DELAY_MS = 3000

/** The popup is a marketing surface — never over the funnel. */
const SUPPRESSED_PREFIXES = ['/cart', '/checkout']

/** localStorage throws in private windows and with site data blocked. */
function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}
function writeFlag(key: string) {
  try {
    window.localStorage.setItem(key, '1')
  } catch {
    /* non-fatal: the popup simply returns next visit */
  }
}

export function SalePopup() {
  const pathname = usePathname() || ''
  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [popupDismissed, setPopupDismissed] = useState(true)
  const [badgeDismissed, setBadgeDismissed] = useState(true)

  const suppressed = SUPPRESSED_PREFIXES.some((p) => pathname.startsWith(p))

  useEffect(() => {
    setMounted(true)
    setPopupDismissed(readFlag(POPUP_DISMISSED_KEY))
    setBadgeDismissed(readFlag(BADGE_DISMISSED_KEY))
  }, [])

  useEffect(() => {
    if (!mounted || suppressed || popupDismissed || !isSaleActive()) return
    const timer = setTimeout(() => setOpen(true), OPEN_DELAY_MS)
    return () => clearTimeout(timer)
  }, [mounted, suppressed, popupDismissed])

  const close = useCallback(() => {
    setOpen(false)
    setPopupDismissed(true)
    writeFlag(POPUP_DISMISSED_KEY)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  if (!mounted || suppressed || !isSaleActive()) return null

  const topTier = SALE_TIERS[SALE_TIERS.length - 1]

  // Badge stands in for the popup once dismissed.
  if (!open) {
    if (!popupDismissed || badgeDismissed) return null
    return (
      <div className="fixed bottom-4 left-4 z-[190] flex items-center gap-1 rounded-full border border-white/20 bg-ink/95 py-1.5 pl-3 pr-1.5 shadow-xl backdrop-blur print:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80 transition-colors hover:text-white"
        >
          {SALE_NAME}: {topTier.percent}% off
        </button>
        <button
          type="button"
          onClick={() => {
            setBadgeDismissed(true)
            writeFlag(BADGE_DISMISSED_KEY)
          }}
          aria-label="Dismiss sale badge"
          className="rounded-full p-1 text-white/40 transition-colors hover:text-white"
        >
          <X size={13} strokeWidth={2.5} />
        </button>
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ink/80 p-3 backdrop-blur-sm sm:p-6 print:hidden"
      onClick={close}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${SALE_NAME} — ${topTier.percent}% off eligible products`}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[980px] overflow-hidden rounded-[18px] border border-white/10 bg-ink shadow-2xl"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute right-2 top-2 z-10 rounded-full bg-ink/60 p-2 text-white/80 backdrop-blur transition-colors hover:bg-ink hover:text-white sm:right-3 sm:top-3"
        >
          <X size={18} strokeWidth={2.5} />
        </button>

        {/* No artwork by design — the offer is stated as text read off the sale
            configuration, and the whole block is the link to the shop. */}
        <Link
          href="/shop"
          onClick={close}
          className="block px-6 py-10 text-center sm:px-10 sm:py-14"
          aria-label="Shop the sale"
        >
          <span className="block text-[11px] font-bold uppercase tracking-[0.28em] text-white/50">
            {SALE_NAME}
          </span>
          <span className="mt-3 block text-4xl font-bold tracking-tight text-white sm:text-6xl">
            {topTier.percent}% off
          </span>
          <span className="mt-2 block text-sm text-white/60 sm:text-base">
            on eligible products
          </span>
          <span className="mt-7 inline-block rounded-full bg-white px-7 py-2.5 text-sm font-bold text-ink">
            Shop the sale
          </span>
        </Link>

        {/* Compliance line: states the restrictions the headline above does not. */}
        <p className="border-t border-white/[0.07] px-4 py-3 text-[10px] leading-relaxed text-white/35 sm:px-6">
          Applies automatically at checkout to eligible products, no code needed. {SALE_EXCLUSION_NOTE}.
          It can&apos;t be combined with coupon codes or other offers: if you enter one, we&apos;ll
          apply whichever single deal is better. Research use only, not for human or veterinary use.
        </p>
      </div>
    </div>
  )
}

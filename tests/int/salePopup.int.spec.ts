import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react'
import { SALE_TIERS } from '@/lib/sale/autoDiscount'

const DURING = new Date('2026-12-01T12:00:00.000Z')
/** The Winter Sale is open-ended: no instant may switch the popup off. */
const FAR_FUTURE = new Date('2030-06-15T00:00:00.000Z')

let pathname = '/'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: any) =>
    React.createElement('a', { href, ...rest }, children),
}))

async function freshPopup() {
  vi.resetModules()
  const mod = await import('@/components/sale/SalePopup')
  return mod.SalePopup
}

/** Mount and run past the open delay. */
async function openPopup(Popup: React.ComponentType) {
  const r = render(React.createElement(Popup))
  await act(async () => {
    vi.advanceTimersByTime(3100)
  })
  return r
}

beforeEach(() => {
  pathname = '/'
  window.localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(DURING)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.localStorage.clear()
})

describe('SalePopup', () => {
  it('opens a few seconds after load, not immediately', async () => {
    const Popup = await freshPopup()
    const { container } = render(React.createElement(Popup))

    await act(async () => {
      vi.advanceTimersByTime(2000)
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => {
      vi.advanceTimersByTime(1500)
    })
    expect(container.querySelector('[role="dialog"]')).toBeTruthy()
  })

  it('renders the Winter Sale banner artwork and Shop Now CTA', async () => {
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)

    const img = container.querySelector('img')
    expect(img).toBeTruthy()
    expect(img?.getAttribute('src')).toContain('winter-sale-banner.png')
    expect(container.textContent).toContain('Shop Now')
    expect(container.innerHTML).not.toContain('early-black-friday-banner.png')
    expect(container.innerHTML.toLowerCase()).not.toContain('black friday')
    expect(container.innerHTML.toLowerCase()).not.toContain('halloween')
  })

  it('states the offer as text, driven by the sale module, and links to /shop', async () => {
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)

    for (const tier of SALE_TIERS) {
      expect(container.textContent).toContain(`${tier.percent}% off`)
    }
    expect(container.textContent).toMatch(/winter sale/i)
    expect(container.textContent).toMatch(/research use only/i)

    const link = container.querySelector('a[aria-label="Shop the sale"]')!
    expect(link.getAttribute('href')).toBe('/shop')
  })

  it('closes on the X, on Escape and on a backdrop click', async () => {
    for (const how of ['x', 'escape', 'backdrop'] as const) {
      window.localStorage.clear()
      const Popup = await freshPopup()
      const { container } = await openPopup(Popup)
      expect(container.querySelector('[role="dialog"]')).toBeTruthy()

      await act(async () => {
        if (how === 'x') fireEvent.click(screen.getByLabelText('Close'))
        if (how === 'escape') fireEvent.keyDown(window, { key: 'Escape' })
        if (how === 'backdrop') fireEvent.click(container.querySelector('[role="presentation"]')!)
      })

      expect(container.querySelector('[role="dialog"]')).toBeNull()
      cleanup()
    }
  })

  it('a click inside the card does not close it', async () => {
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)
    await act(async () => {
      fireEvent.click(container.querySelector('[role="dialog"]')!)
    })
    expect(container.querySelector('[role="dialog"]')).toBeTruthy()
  })

  it('dismissal persists browser-wide and leaves a badge that reopens it', async () => {
    const Popup = await freshPopup()
    await openPopup(Popup)
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Close'))
    })
    expect(window.localStorage.getItem('helix-winter-sale-popup-dismissed')).toBe('1')
    cleanup()

    // A fresh module + fresh mount stands in for a reload or a new tab
    const Reloaded = await freshPopup()
    let container!: HTMLElement
    await act(async () => {
      container = render(React.createElement(Reloaded)).container
    })
    await act(async () => {
      vi.advanceTimersByTime(5000)
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    // ...but the badge is there, in the monochrome sale styling, and reopens it
    const badge = screen.getByText(new RegExp(`${SALE_TIERS[0].percent}% off`, 'i'))
    expect(badge.className).toContain('text-white')
    await act(async () => {
      fireEvent.click(badge)
    })
    expect(container.querySelector('[role="dialog"]')).toBeTruthy()
  })

  it('the badge can itself be dismissed, and stays gone', async () => {
    window.localStorage.setItem('helix-winter-sale-popup-dismissed', '1')
    const Popup = await freshPopup()
    let container!: HTMLElement
    await act(async () => {
      container = render(React.createElement(Popup)).container
    })

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Dismiss sale badge'))
    })
    expect(container.innerHTML).toBe('')
    expect(window.localStorage.getItem('helix-winter-sale-badge-dismissed')).toBe('1')
  })

  it('the offer link points at plain /shop and closes the popup', async () => {
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)
    const cta = screen.getByLabelText('Shop the sale')
    expect(cta.getAttribute('href')).toBe('/shop')
    expect(cta.getAttribute('href')).not.toContain('?')

    await act(async () => {
      fireEvent.click(cta)
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('never appears on cart or checkout', async () => {
    for (const p of ['/cart', '/checkout']) {
      window.localStorage.clear()
      pathname = p
      const Popup = await freshPopup()
      const { container } = await openPopup(Popup)
      expect(container.innerHTML).toBe('')
      cleanup()
    }
  })

  it('still renders far in the future — the sale has no end date', async () => {
    vi.setSystemTime(FAR_FUTURE)
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)
    expect(container.innerHTML).not.toBe('')
    expect(container.textContent).toMatch(/winter sale/i)
  })

  it('carries no end-date wording, no countdown and no expiry of any kind', async () => {
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)
    const text = container.textContent || ''

    expect(container.innerHTML).not.toMatch(/\d{1,2}:\d{2}:\d{2}/) // no ticking clock
    expect(text).not.toMatch(/ends/i)
    expect(text).not.toMatch(/expires?/i)
    expect(text).not.toMatch(/until/i)
    expect(text).not.toMatch(/last chance/i)
    expect(text).not.toMatch(/ist|et\)/i)
    expect(text).toMatch(/research use only/i)
  })

  it('states the exclusions, so no shopper expects 40% off BAC water or needles', async () => {
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)
    expect(container.textContent).toMatch(/bac water, needles, kits and bundles are excluded/i)
    expect(container.textContent).toMatch(/eligible products/i)
  })

  it('carries no Halloween artwork, copy or storage keys', async () => {
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)
    expect(container.innerHTML.toLowerCase()).not.toMatch(/halloween|pumpkin/)
    expect(Object.keys(window.localStorage).join(' ')).not.toMatch(/halloween/)
  })

  it('the component itself introduces no orange classes', async () => {
    // The banner artwork is orange; what is checked here is the component code,
    // whose own styling stays on the Helix dark/blue tokens.
    const Popup = await freshPopup()
    const { container } = await openPopup(Popup)
    const classes = Array.from(container.querySelectorAll('*'))
      .map((el) => el.getAttribute('class') || '')
      .join(' ')
      .toLowerCase()

    for (const banned of ['orange', 'amber', 'gold', 'yellow']) {
      expect(classes).not.toContain(banned)
    }
  })
})

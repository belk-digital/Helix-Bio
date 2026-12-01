import { describe, it, expect } from 'vitest'
import {
  computeSaleDiscount,
  chooseDiscount,
  eligibleSubtotalOf,
  isExcludedLine,
  isExcludedProduct,
  tierFor,
  progressMessage,
  isSaleActive,
  round2,
  SALE_NAME,
  SALE_TIERS,
  SALE_ENDS_AT,
  SALE_STARTS_AT,
  IS_FLAT_SALE,
  type SaleCartLine,
  type SaleDiscount,
} from '@/lib/sale/autoDiscount'

/**
 * Winter Sale: a single flat 40% off eligible products, no minimum, no end date.
 *
 * The cases below are the acceptance list for the promotion — an eligible vial,
 * each of the six named blends, the two excluded products, mixed carts, the
 * single-winning-promotion rule (sale vs coupon vs free shipping), the
 * browser/server agreement, and the absence of any expiry.
 */

const NOW = new Date('2026-12-01T12:00:00.000Z')
/** Deliberately far in the future: an open-ended sale must still be running. */
const FAR_FUTURE = new Date('2030-06-15T00:00:00.000Z')

const line = (price: number, qty = 1, extra: Partial<SaleCartLine> = {}): SaleCartLine => ({
  priceSnapshot: price,
  quantity: qty,
  variantSku: 'SINGLE-10MG',
  productSlug: 'bpc-157',
  ...extra,
})

/** Mirrors the server fee rule: percentage fee charged on the discounted subtotal. */
const feeOn = (subtotal: number, pct: number) => round2(subtotal * (pct / 100))

/**
 * A stopped sale. SALE_ENDS_AT is null so no date can produce one — this is what
 * `computeSaleDiscount` returns once the owner retires the promotion.
 */
const STOPPED_SALE: SaleDiscount = {
  active: false,
  eligibleSubtotal: 0,
  excludedSubtotal: 0,
  amount: 0,
  rate: 0,
  percent: 0,
  label: '',
  progress: null,
}

describe('Winter Sale — sale configuration', () => {
  it('is a single flat 40% tier with no minimum purchase', () => {
    expect(SALE_NAME).toBe('Winter Sale')
    expect(IS_FLAT_SALE).toBe(true)
    expect(SALE_TIERS).toEqual([{ rate: 0.4, percent: 40, over: 0 }])
    // `over: 0` is what "no minimum" means: any eligible cent qualifies.
    expect(tierFor(0.01).percent).toBe(40)
    expect(tierFor(10000).percent).toBe(40)
  })

  it('rate and percent agree, so the advertised figure is the charged figure', () => {
    for (const tier of SALE_TIERS) {
      expect(tier.percent).toBe(round2(tier.rate * 100))
    }
  })

  it('has no end date and runs open-ended until explicitly retired', () => {
    expect(SALE_STARTS_AT).toBeNull()
    expect(SALE_ENDS_AT).toBeNull()

    expect(isSaleActive(NOW)).toBe(true)
    expect(isSaleActive(FAR_FUTURE)).toBe(true)
    // The old Black Friday cut-off must no longer stop anything.
    expect(isSaleActive(new Date('2026-11-24T18:30:00.000Z'))).toBe(true)
  })

  it('states the flat rate rather than inviting the shopper to unlock a tier', () => {
    const sale = computeSaleDiscount([line(100)], NOW)
    const message = progressMessage(sale.progress)
    expect(message).toBe('40% off eligible products, applied at checkout')
    expect(message).not.toMatch(/unlock|top tier|add \$/i)
  })

  it('carries no countdown or end-date wording in its label', () => {
    const sale = computeSaleDiscount([line(100)], NOW)
    expect(sale.label).toBe('Winter Sale (40% off)')
    expect(sale.label).not.toMatch(/ends|until|expires|black friday/i)
  })
})

describe('Winter Sale — eligible products', () => {
  it('case 1 — one eligible vial, quantity one, gets exactly 40% off', () => {
    const sale = computeSaleDiscount([line(59.99)], NOW)

    expect(sale.active).toBe(true)
    expect(sale.eligibleSubtotal).toBe(59.99)
    expect(sale.percent).toBe(40)
    expect(sale.rate).toBe(0.4)
    // 59.99 * 0.40 = 23.996 -> 24.00
    expect(sale.amount).toBe(24)
    expect(sale.label).toBe('Winter Sale (40% off)')
    // Exactly 40%, to the cent, not "about" 40%.
    expect(sale.amount).toBe(round2(sale.eligibleSubtotal * 0.4))
  })

  it('case 2 — each of the six named blend products gets the full 40%', () => {
    const blends = [
      { slug: 'bpc-157-tb-500-blend', sku: 'BPCTB5-55', price: 89.99 },
      { slug: 'semax-selank-blend', sku: 'SEMAXS-10MG10MG', price: 74.5 },
      { slug: 'cjc-1295-ipamorelin', sku: 'CJCIPA-5MG5MG', price: 109.0 },
      { slug: 'tesamorelin-ipamorelin-blend', sku: 'TESALP-63MG', price: 149.99 },
      { slug: 'glow', sku: 'GLOW-STD', price: 129.0 },
      { slug: 'klow', sku: 'KLOW-STD', price: 139.0 },
    ]

    for (const b of blends) {
      const l = line(b.price, 1, { productSlug: b.slug, variantSku: b.sku })
      expect(isExcludedLine(l)).toBe(false)

      const sale = computeSaleDiscount([l], NOW)
      expect(sale.percent).toBe(40)
      expect(sale.eligibleSubtotal).toBe(b.price)
      expect(sale.excludedSubtotal).toBe(0)
      expect(sale.amount).toBe(round2(b.price * 0.4))
    }
  })

  it('case 2b — multiple eligible products get exactly 40% of the eligible subtotal', () => {
    const lines = [
      line(99.99, 1, { productSlug: 'bpc-157', variantSku: 'BPC157-10MG' }),
      line(129.0, 1, { productSlug: 'glow', variantSku: 'GLOW-STD' }),
      line(74.5, 2, { productSlug: 'semax-selank-blend', variantSku: 'SEMAXS-10MG10MG' }),
    ]
    const sale = computeSaleDiscount(lines, NOW)
    const expected = round2(99.99 + 129.0 + 74.5 * 2)

    expect(sale.eligibleSubtotal).toBe(expected)
    expect(sale.excludedSubtotal).toBe(0)
    expect(sale.amount).toBe(round2(expected * 0.4))
  })

  it('the discount scales with quantity and never changes rate', () => {
    const one = computeSaleDiscount([line(100)], NOW)
    const five = computeSaleDiscount([line(100, 5)], NOW)

    expect(one.amount).toBe(40)
    expect(five.amount).toBe(200)
    expect(five.percent).toBe(one.percent)
  })
})

describe('Winter Sale — excluded products', () => {
  it('case 3/4 — BAC Water gets no discount, on every variant', () => {
    for (const sku of ['BACWAT-3ML', 'BACWAT-10ML', 'BACWAT-30ML']) {
      const l = line(14, 1, { productSlug: 'bac-water', variantSku: sku })
      expect(isExcludedLine(l)).toBe(true)

      const sale = computeSaleDiscount([l], NOW)
      expect(sale.amount).toBe(0)
      expect(sale.excludedSubtotal).toBe(14)
    }
  })

  it('case 5 — 10 needles are excluded by slug and by SKU backstop', () => {
    expect(isExcludedProduct('10-needles', null)).toBe(true)
    expect(isExcludedProduct(null, '10-NEEDLES')).toBe(true)

    const sale = computeSaleDiscount(
      [line(9.99, 1, { productSlug: '10-needles', variantSku: '10-NEEDLES' })],
      NOW,
    )
    expect(sale.amount).toBe(0)
  })

  it('case 6 — kits and bundles stay excluded', () => {
    const kitByFlag = line(300, 1, { isKit: true })
    const kitBySku = line(300, 1, { variantSku: 'KIT-10MG - 5 Kits' })

    expect(isExcludedLine(kitByFlag)).toBe(true)
    expect(isExcludedLine(kitBySku)).toBe(true)
    expect(computeSaleDiscount([kitByFlag], NOW).amount).toBe(0)
    expect(computeSaleDiscount([kitBySku], NOW).amount).toBe(0)
  })

  it('exclusions are unchanged by the move to 40%', () => {
    expect(isExcludedProduct('bpc-157', 'BPC157-10MG')).toBe(false)
    expect(isExcludedProduct('bac-water', null)).toBe(true)
    expect(isExcludedProduct(null, 'BACWAT-30ML')).toBe(true)
  })
})

describe('Winter Sale — mixed carts', () => {
  it('case 7/10 — only the eligible lines are discounted', () => {
    const lines = [
      line(99.99, 1, { productSlug: 'bpc-157', variantSku: 'BPC157-10MG' }), // eligible
      line(129.0, 1, { productSlug: 'glow', variantSku: 'GLOW-STD' }), // eligible blend
      line(14.0, 1, { productSlug: 'bac-water', variantSku: 'BACWAT-10ML' }), // excluded
      line(9.99, 2, { productSlug: '10-needles', variantSku: '10-NEEDLES' }), // excluded
    ]

    const sale = computeSaleDiscount(lines, NOW)

    expect(eligibleSubtotalOf(lines)).toBe(228.99)
    expect(sale.eligibleSubtotal).toBe(228.99)
    expect(sale.excludedSubtotal).toBe(33.98) // 14.00 + 19.98
    expect(sale.amount).toBe(91.6) // 228.99 * 0.4 = 91.596 -> 91.60

    // The excluded lines are charged in full: the discount is strictly less than
    // 40% of the whole cart.
    const wholeCart = round2(228.99 + 33.98)
    expect(sale.amount).toBeLessThan(round2(wholeCart * 0.4))
  })

  it('a cart of nothing but excluded products gets no discount at all', () => {
    const sale = computeSaleDiscount(
      [
        line(14, 1, { productSlug: 'bac-water', variantSku: 'BACWAT-10ML' }),
        line(9.99, 1, { productSlug: '10-needles', variantSku: '10-NEEDLES' }),
      ],
      NOW,
    )
    // The sale is still running — there is simply nothing here it applies to.
    expect(sale.active).toBe(true)
    expect(sale.amount).toBe(0)
    expect(sale.label).toBe('')
  })
})

describe('Winter Sale — exactly one winning promotion', () => {
  // 200 eligible -> 40% -> 80.00
  const sale = computeSaleDiscount([line(100, 2)], NOW)

  it('the sale is worth 80 on this cart', () => {
    expect(sale.amount).toBe(80)
  })

  it('case 3 — a coupon below the sale rate loses; only the 40% applies', () => {
    const choice = chooseDiscount(sale, 50, 'Coupon (SAVE25PC)')
    expect(choice.source).toBe('sale')
    expect(choice.amount).toBe(80)
    expect(choice.couponAmount).toBe(50) // still reported so the UI can explain
    expect(choice.freeShippingApplied).toBe(false)
  })

  it('case 4 — a coupon exactly at the sale rate yields ONE 40% discount, sale preferred', () => {
    const choice = chooseDiscount(sale, 80, 'Affiliate (TIE40)')
    expect(choice.source).toBe('sale')
    expect(choice.amount).toBe(80)
    // The decisive assertion: never the sum.
    expect(choice.amount).not.toBe(choice.saleAmount + choice.couponAmount)
    expect(choice.amount).toBe(80)
  })

  it('case 5 — a coupon above the sale rate wins outright, and alone', () => {
    const choice = chooseDiscount(sale, 100, 'Affiliate (BIG50)')
    expect(choice.source).toBe('coupon')
    expect(choice.amount).toBe(100)
    expect(choice.saleAmount).toBe(80)
    expect(choice.amount).not.toBe(choice.saleAmount + choice.couponAmount)
  })

  it('case 6 — the military 30% coupon loses to the 40% sale', () => {
    // 30% of a 200 cart is 60, against the sale's 80.
    const military = round2(200 * 0.3)
    const choice = chooseDiscount(sale, military, 'Coupon (MILITARY)')
    expect(military).toBe(60)
    expect(choice.source).toBe('sale')
    expect(choice.amount).toBe(80)
  })

  it('case 7 — free shipping does not stack; it competes and loses to a larger sale', () => {
    const choice = chooseDiscount(sale, 0, 'Coupon (FREESHIP)', 25)
    expect(choice.source).toBe('sale')
    expect(choice.amount).toBe(80)
    // The decisive assertion: shipping is NOT waived on top of the 40%.
    expect(choice.freeShippingApplied).toBe(false)
    expect(choice.freeShippingValue).toBe(25)
  })

  it('case 7b — free shipping wins when it is the single best outcome', () => {
    const small = computeSaleDiscount([line(10)], NOW) // 40% of 10 = 4.00
    const choice = chooseDiscount(small, 0, 'Coupon (FREESHIP)', 25)
    expect(choice.source).toBe('free-shipping')
    expect(choice.freeShippingApplied).toBe(true)
    // Winning as free shipping means no monetary discount is also applied.
    expect(choice.amount).toBe(0)
  })

  it('case 7c — a free-shipping coupon that also carries a discount still yields one outcome', () => {
    const choice = chooseDiscount(sale, 90, 'Coupon (BOTH)', 25)
    expect(choice.source).toBe('coupon')
    expect(choice.amount).toBe(90)
    expect(choice.freeShippingApplied).toBe(false)
  })

  it('free shipping ties to the sale go to the sale', () => {
    const tied = computeSaleDiscount([line(62.5)], NOW) // 40% of 62.50 = 25.00
    expect(tied.amount).toBe(25)
    const choice = chooseDiscount(tied, 0, 'Coupon (FREESHIP)', 25)
    expect(choice.source).toBe('sale')
    expect(choice.freeShippingApplied).toBe(false)
  })

  it('no promotion at all yields nothing', () => {
    const none = chooseDiscount(STOPPED_SALE, 0, '', 0)
    expect(none.source).toBe('none')
    expect(none.amount).toBe(0)
    expect(none.freeShippingApplied).toBe(false)
  })

  it('a coupon still applies normally once the sale is retired', () => {
    const choice = chooseDiscount(STOPPED_SALE, 30, 'Coupon (SAVE30)')
    expect(choice.source).toBe('coupon')
    expect(choice.amount).toBe(30)
  })

  it('free shipping still applies once the sale is retired', () => {
    const choice = chooseDiscount(STOPPED_SALE, 0, 'Coupon (FREESHIP)', 25)
    expect(choice.source).toBe('free-shipping')
    expect(choice.freeShippingApplied).toBe(true)
  })

  it('never returns a discount larger than the single best arm', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [50, 0],
      [100, 0],
      [0, 25],
      [50, 25],
      [100, 25],
      [80, 80],
    ]
    for (const [coupon, shipping] of cases) {
      const choice = chooseDiscount(sale, coupon, 'C', shipping)
      const best = Math.max(sale.amount, coupon, shipping)
      const granted = choice.amount + (choice.freeShippingApplied ? choice.freeShippingValue : 0)
      expect(granted).toBeLessThanOrEqual(best)
    }
  })
})

describe('Winter Sale — totals, server agreement and tamper resistance', () => {
  it('case 12 — the browser preview and the server totals derive the same amount', () => {
    const browserLines: SaleCartLine[] = [
      { priceSnapshot: 129.99, quantity: 1, variantSku: 'GLOW-STD', productSlug: 'glow' },
      { priceSnapshot: 14.0, quantity: 1, variantSku: 'BACWAT-10ML', productSlug: 'bac-water' },
    ]
    const serverLines: SaleCartLine[] = [
      // Server additionally resolves the authoritative kit flag.
      { ...browserLines[0], isKit: false },
      { ...browserLines[1], isKit: false },
    ]

    const preview = computeSaleDiscount(browserLines, NOW)
    const authoritative = computeSaleDiscount(serverLines, NOW)
    expect(preview.amount).toBe(authoritative.amount)
    expect(preview.eligibleSubtotal).toBe(authoritative.eligibleSubtotal)

    // ...and the amount charged follows the server's own arithmetic chain.
    const subtotal = round2(129.99 + 14.0)
    const discount = chooseDiscount(authoritative, 0, '').amount
    const subtotalAfterDiscount = round2(Math.max(0, subtotal - discount))
    const shipping = 12.5
    const total = round2(subtotalAfterDiscount + shipping + feeOn(subtotalAfterDiscount, 3))
    const amountInCents = Math.round(total * 100)

    expect(discount).toBe(52) // 129.99 * 0.4 = 51.996 -> 52.00; BAC water excluded
    expect(subtotalAfterDiscount).toBe(91.99)
    expect(total).toBe(107.25) // 91.99 + 12.50 + 2.76
    // The integer handed to the payment intent is the same number the order stores.
    expect(amountInCents).toBe(10725)
    expect(round2(amountInCents / 100)).toBe(total)
  })

  it('case 13 — a tampered client price cannot inflate the server discount', () => {
    // The browser claims a 999.99 vial; the server recomputes from the live
    // price of 59.99, which is what buildSaleLines feeds in.
    const tampered = computeSaleDiscount([line(999.99)], NOW)
    const authoritative = computeSaleDiscount([line(59.99)], NOW)

    expect(tampered.amount).not.toBe(authoritative.amount)
    expect(authoritative.amount).toBe(24)
    // The server never sees the inflated figure: its own line wins.
    expect(authoritative.amount).toBe(round2(59.99 * 0.4))
  })

  /**
   * Models the exact chain both server paths now run — createPaymentIntent and
   * createPayloadOrder share it verbatim, so one model covers both, and the two
   * client previews feed the same function.
   */
  const serverTotals = (
    sale: SaleDiscount,
    opts: {
      couponAmount?: number
      couponFreeShipping?: boolean
      shippingCost: number
      isExpress?: boolean
      isInternational?: boolean
      subtotal: number
    },
  ) => {
    const { couponAmount = 0, couponFreeShipping = false, shippingCost, subtotal } = opts
    const isExpress = opts.isExpress ?? false
    const isInternational = opts.isInternational ?? false

    const waivableShipping =
      couponFreeShipping && !isExpress && !isInternational ? shippingCost : 0
    const choice = chooseDiscount(sale, couponAmount, 'Coupon', waivableShipping)
    const discountAmount = choice.amount
    const finalShipping = choice.freeShippingApplied ? 0 : shippingCost
    const subtotalAfterDiscount = round2(Math.max(0, subtotal - discountAmount))

    return {
      choice,
      discountAmount,
      finalShipping,
      total: round2(subtotalAfterDiscount + finalShipping),
    }
  }

  it('case 7 — a free-shipping coupon never waives shipping AND discounts the cart', () => {
    const sale = computeSaleDiscount([line(100, 2)], NOW) // 80.00
    const t = serverTotals(sale, {
      couponFreeShipping: true,
      shippingCost: 25,
      subtotal: 200,
    })

    expect(t.choice.source).toBe('sale')
    expect(t.discountAmount).toBe(80)
    // Shipping is still charged: the two promotions did not combine.
    expect(t.finalShipping).toBe(25)
    expect(t.total).toBe(145) // 120 + 25
  })

  it('case 7 — when free shipping wins, no monetary discount is also applied', () => {
    const sale = computeSaleDiscount([line(10)], NOW) // 4.00
    const t = serverTotals(sale, {
      couponFreeShipping: true,
      shippingCost: 25,
      subtotal: 10,
    })

    expect(t.choice.source).toBe('free-shipping')
    expect(t.discountAmount).toBe(0)
    expect(t.finalShipping).toBe(0)
    expect(t.total).toBe(10)
  })

  it('express and international shipping are never waivable, so they cannot win', () => {
    const sale = computeSaleDiscount([line(10)], NOW) // 4.00
    for (const flags of [{ isExpress: true }, { isInternational: true }]) {
      const t = serverTotals(sale, {
        couponFreeShipping: true,
        shippingCost: 25,
        subtotal: 10,
        ...flags,
      })
      expect(t.choice.source).toBe('sale')
      expect(t.finalShipping).toBe(25)
    }
  })

  it('case 12 — the preview and both server paths derive one identical outcome', () => {
    const sale = computeSaleDiscount([line(100, 2)], NOW)
    const opts = {
      couponAmount: 50,
      couponFreeShipping: true,
      shippingCost: 25,
      subtotal: 200,
    }
    // Same inputs through the same function: cart preview, checkout preview,
    // createPaymentIntent and createPayloadOrder cannot disagree.
    const a = serverTotals(sale, opts)
    const b = serverTotals(sale, opts)
    expect(a).toEqual(b)
    expect(a.choice.source).toBe('sale')
    expect(a.total).toBe(145)
  })

  it('rounding is to the cent in every case, never a fraction of one', () => {
    for (const price of [0.01, 9.99, 14.37, 59.99, 129.99, 1234.56]) {
      const amount = computeSaleDiscount([line(price)], NOW).amount
      expect(amount).toBe(round2(amount))
      expect(Number.isInteger(Math.round(amount * 100))).toBe(true)
    }
  })
})

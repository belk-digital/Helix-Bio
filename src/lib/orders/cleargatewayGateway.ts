/**
 * Server-side helpers for talking to ClearGateway that are shared by the checkout action and the
 * webhook route. Deliberately NOT a 'use server' file: nothing in here should be callable from a
 * browser. Mirrors src/lib/orders/nextlvlpayGateway.ts, the closest existing precedent — ClearGateway
 * is also a hosted-checkout gateway with a PaymentIntent-shaped object and its own checkout_url.
 */

const CLEARGATEWAY_API_URL = process.env.CLEARGATEWAY_API_URL as string
const CLEARGATEWAY_API_KEY = process.env.CLEARGATEWAY_API_KEY as string

export type ClearGatewayPaymentIntent = {
  id: string
  status: string
  amount_cents: number
  merchant_order_id?: string
  checkout_url?: string
  client_secret?: string
}

/** Authenticated status lookup — the real, current payment_intent state straight from ClearGateway. */
export async function fetchClearGatewayPaymentIntent(paymentId: string): Promise<ClearGatewayPaymentIntent | null> {
  try {
    const response = await fetch(`${CLEARGATEWAY_API_URL}/v1/payment_intents/${paymentId}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${CLEARGATEWAY_API_KEY}`,
      },
    })
    if (!response.ok) return null
    return (await response.json()) as ClearGatewayPaymentIntent
  } catch {
    return null
  }
}

// Statuses where the payment_intent is still live and the customer can be sent back to its
// existing checkout_url rather than creating a second one for the same order.
const REUSABLE_STATUSES = ['created', 'awaiting_payment']
// Statuses where money has been, or is about to be, taken — don't create another payment.
const PAID_OR_PAYING_STATUSES = ['confirming', 'succeeded']

export type ExistingClearGatewayPayment =
  | { kind: 'reuse'; paymentId: string; checkoutUrl: string }
  | { kind: 'already_paid' }
  | { kind: 'create' }

/**
 * An order must only ever have one live ClearGateway payment_intent at a time. The duplicate-click
 * guard in createPayloadOrder can hand back an order that already has a paymentId — if that
 * payment_intent is still payable and its amount still matches the order's current total, keep
 * using it instead of creating (and billing against) a second one.
 */
export async function findExistingClearGatewayPayment(order: {
  id: number | string
  total?: number | null
  cleargatewayPaymentId?: string | null
}): Promise<ExistingClearGatewayPayment> {
  const paymentId = order.cleargatewayPaymentId
  if (!paymentId) return { kind: 'create' }

  const existing = await fetchClearGatewayPaymentIntent(paymentId)
  if (!existing) return { kind: 'create' }

  const expectedCents = Math.round((order.total || 0) * 100)
  if (existing.amount_cents !== expectedCents) return { kind: 'create' }

  if (REUSABLE_STATUSES.includes(existing.status) && existing.checkout_url) {
    return { kind: 'reuse', paymentId, checkoutUrl: existing.checkout_url }
  }
  if (PAID_OR_PAYING_STATUSES.includes(existing.status)) return { kind: 'already_paid' }
  // expired, canceled, failed, or any other terminal/unknown status — that payment_intent is dead.
  return { kind: 'create' }
}

'use server'

import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { headers } from 'next/headers'
import { createPayloadOrder, notifyAdminFailedPayment } from './actions'
import { fetchClearGatewayPaymentIntent, findExistingClearGatewayPayment } from '@/lib/orders/cleargatewayGateway'

const CLEARGATEWAY_API_URL = process.env.CLEARGATEWAY_API_URL as string
const CLEARGATEWAY_API_KEY = process.env.CLEARGATEWAY_API_KEY as string

/**
 * Creates the pending order (same reservation/dedupe path as every other payment method), then
 * opens a ClearGateway payment_intent for it on their hosted checkout. The order's own id (plus
 * attempt count) is passed as both merchant_order_id and the Idempotency-Key, so a retried
 * "Place order" click can never double-charge — mirrors createCircoFlowsPayment /
 * createNextlvlpayPayment, with the reuse-vs-create decision delegated to
 * findExistingClearGatewayPayment (see that file for why).
 */
export async function createClearGatewayPayment(
  items: any[],
  shippingMethodName: string,
  couponCode: string | undefined,
  isRedeemingPoints: boolean,
  formData: any,
  userId?: string,
  isNewAddress = false
): Promise<{ orderId?: string; redirectUrl?: string; error?: string; updatedItems?: any[]; priceChanged?: boolean }> {
  const orderRes = await createPayloadOrder(
    items,
    shippingMethodName,
    couponCode,
    isRedeemingPoints,
    formData,
    'cleargateway_pending',
    userId,
    'cleargateway',
    isNewAddress
  )

  if (orderRes.error || !orderRes.orderId) {
    return orderRes
  }

  const payload = await getPayload({ config: configPromise })
  const order = await payload.findByID({ collection: 'orders', id: Number(orderRes.orderId), depth: 0, overrideAccess: true })
  if (!order) {
    return { error: 'Order not found after creation' }
  }

  const headersList = await headers()
  const origin = process.env.SITE_URL || headersList.get('origin') || `https://${headersList.get('host')}`

  const existing = await findExistingClearGatewayPayment(order)
  if (existing.kind === 'reuse') {
    return { orderId: orderRes.orderId, redirectUrl: existing.checkoutUrl }
  }
  if (existing.kind === 'already_paid') {
    // Confirming or already succeeded: send them to the confirmation page, which verifies and finalizes.
    return { orderId: orderRes.orderId, redirectUrl: `${origin}/order-confirmation/${order.id}` }
  }

  // Every create attempt for this order gets a fresh, strictly-increasing attempt number, which
  // doubles as the Idempotency-Key suffix — so retrying after an expired/declined/canceled
  // payment_intent is a genuinely new idempotency key, while a duplicate click on the exact same
  // in-flight attempt (same attempt number) is deduplicated by ClearGateway itself.
  const nextAttempt = (order.cleargatewayPaymentAttempt || 0) + 1
  const amountCents = Math.round((order.total || 0) * 100)

  if (amountCents < 50) {
    await cancelUnfinalizedOrder(order.id)
    return { error: 'Order total too low for card processing (minimum $0.50)' }
  }

  try {
    const response = await fetch(`${CLEARGATEWAY_API_URL}/v1/payment_intents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CLEARGATEWAY_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `order-${order.id}-${nextAttempt}`,
      },
      body: JSON.stringify({
        amount_cents: amountCents,
        merchant_order_id: `${order.id}-${nextAttempt}`,
        customer_email: formData?.email || undefined,
        // This codebase's "thank-you page" is /order-confirmation/[id] (see
        // OrderConfirmationClient's polling fallback), not a separate /orders/.../thank-you
        // route — every other gateway's success/return URL already points here.
        success_url: `${origin}/order-confirmation/${order.id}`,
        cancel_url: `${origin}/cart`,
      }),
    })

    const data = await response.json()

    if (!response.ok || !data?.id || !data?.checkout_url) {
      // Release the reservation immediately rather than leaving a dead pending order sitting on
      // reserved stock/coupon/points — same cleanup path used for a failed CircoFlows/nextlvlpay
      // session. Never log checkout_url/client_secret, and the error body's own .code is logged,
      // not shown to the customer.
      await cancelUnfinalizedOrder(order.id)
      const code = data?.error?.code || 'unknown_error'
      console.error(`ClearGateway payment_intents create failed for order ${order.id}: ${code}`)
      await notifyAdminFailedPayment(String(order.id), data?.error?.message || `ClearGateway error: ${code}`).catch(console.error)
      return { error: 'Failed to initialize payment. Please try again.' }
    }

    await payload.update({
      collection: 'orders',
      id: order.id,
      data: {
        cleargatewayPaymentId: data.id,
        cleargatewayPaymentAttempt: nextAttempt,
      } as any,
      overrideAccess: true,
    })

    return { orderId: orderRes.orderId, redirectUrl: data.checkout_url }
  } catch (error: any) {
    await cancelUnfinalizedOrder(order.id)
    await notifyAdminFailedPayment(String(order.id), error.message || 'ClearGateway session creation threw').catch(console.error)
    console.error('ClearGateway session creation failed:', error)
    return { error: 'Failed to reach ClearGateway. Please try again.' }
  }
}

export async function cancelUnfinalizedOrder(orderId: string | number) {
  try {
    const payload = await getPayload({ config: configPromise })
    const order = await payload.findByID({ collection: 'orders', id: Number(orderId), depth: 0, overrideAccess: true })
    if (order && !order.isFinalized && order.status === 'pending') {
      await payload.update({ collection: 'orders', id: Number(orderId), data: { status: 'cancelled' }, overrideAccess: true, context: { paymentFailed: true } })
    }
  } catch (err) {
    console.error(`Failed to cancel unfinalized ClearGateway order ${orderId}:`, err)
  }
}

/**
 * Fallback status check for when the customer lands back on the confirmation page before the
 * webhook ping has arrived — mirrors syncNextlvlpayPaymentStatus's role, and is also the function
 * the webhook route itself calls for a `payment_intent.succeeded` event: the webhook body is never
 * trusted as the actual verdict, only used to learn which order to check. The real status/amount
 * always comes from an authenticated GET back to ClearGateway's own /v1/payment_intents/{id}.
 */
export async function syncClearGatewayPaymentStatus(orderId: string): Promise<{ success?: boolean; status?: string; error?: string }> {
  try {
    const payload = await getPayload({ config: configPromise })
    const order = await payload.findByID({ collection: 'orders', id: Number(orderId), depth: 0, overrideAccess: true })
    if (!order) return { error: 'Order not found' }

    const paymentId = order.cleargatewayPaymentId
    if (!paymentId) return { error: 'No payment reference on this order' }

    const data = await fetchClearGatewayPaymentIntent(paymentId)
    if (!data) {
      return { error: 'Failed to reach ClearGateway for status check' }
    }

    // Never trust the caller-supplied orderId beyond using it to look up the order above — the
    // order to finalize is only ever the one whose stored cleargatewayPaymentId matches this
    // payment_intent, confirmed again via merchant_order_id below.
    const trueOrderId = data.merchant_order_id?.split('-')[0]
    if (!trueOrderId || trueOrderId !== String(orderId)) {
      console.error(`syncClearGatewayPaymentStatus: orderId mismatch (requested ${orderId}, payment_intent belongs to ${trueOrderId})`)
      return { error: 'Order/payment mismatch' }
    }

    if (data.status === 'requires_review') {
      const notes = Array.isArray(order.notes) ? order.notes : []
      const noteText = 'ClearGateway flagged this payment for manual review. Do not fulfil until a person clears it.'
      if (!notes.some((n: any) => n?.note === noteText)) {
        await payload.update({
          collection: 'orders',
          id: order.id,
          data: { notes: [...notes, { type: 'internal', note: noteText }] } as any,
          overrideAccess: true,
        })
      }
      return { success: false, status: data.status }
    }

    if (data.status === 'expired' || data.status === 'failed' || data.status === 'canceled') {
      await cancelUnfinalizedOrder(order.id)
      return { success: false, status: data.status }
    }

    if (data.status !== 'succeeded') {
      return { success: false, status: data.status }
    }

    const expectedCents = Math.round((order.total || 0) * 100)
    if (data.amount_cents !== expectedCents) {
      console.error(`syncClearGatewayPaymentStatus: amount mismatch for order ${orderId} (paid ${data.amount_cents}, expected ${expectedCents})`)
      const notes = Array.isArray(order.notes) ? order.notes : []
      const noteText = `ClearGateway reported a paid amount ($${(data.amount_cents / 100).toFixed(2)}) that does not match this order's total ($${(order.total || 0).toFixed(2)}). Flagged for review; not fulfilled.`
      if (!notes.some((n: any) => n?.note === noteText)) {
        await payload.update({
          collection: 'orders',
          id: order.id,
          data: { notes: [...notes, { type: 'internal', note: noteText }] } as any,
          overrideAccess: true,
        })
      }
      return { error: 'Payment amount does not match order total' }
    }

    const { finalizeOrder } = await import('@/lib/orders/finalizeOrder')
    await finalizeOrder(orderId, { helixOrderId: String(orderId) })
    return { success: true, status: data.status }
  } catch (error: any) {
    console.error('Failed to sync ClearGateway payment status:', error)
    return { error: error.message }
  }
}

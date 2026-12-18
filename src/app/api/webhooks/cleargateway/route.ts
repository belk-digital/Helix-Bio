import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { verifyClearGatewaySignature } from '@/lib/cleargateway/cleargatewayHelpers'

// ClearGateway webhook. This is the ONLY place that marks a ClearGateway order paid.
//
// Trust model mirrors the rest of this codebase's gateways (CircoFlows, NextLvlPay, Data-opt): the
// webhook body is only ever used to learn *which* order to check, never as the actual payment
// verdict — that always comes from syncClearGatewayPaymentStatus's own authenticated GET back to
// ClearGateway. Unlike CircoFlows (which only warns on a bad signature because it doesn't reliably
// send one), ClearGateway's signature is required and genuinely enforced: a bad signature is a 400,
// full stop, matching Data-opt's verifyWebhookSignature precedent plus the timestamp freshness
// window ClearGateway's own docs specify.
export const runtime = 'nodejs'

export async function POST(req: Request) {
  try {
    const rawBody = await req.text()
    const signature = req.headers.get('ClearGateway-Signature')

    const valid = verifyClearGatewaySignature(rawBody, signature, process.env.CLEARGATEWAY_WEBHOOK_SECRET)
    if (!valid) {
      return new Response('Invalid signature', { status: 400 })
    }

    const event = JSON.parse(rawBody)
    const eventId = event?.id
    const type = event?.type
    const paymentObject = event?.data?.object

    if (!eventId || !type) {
      return new Response('Missing id or type', { status: 400 })
    }

    const payload = await getPayload({ config: configPromise })

    // Delivery is at-least-once and may arrive out of order — skip anything already processed.
    // The unique index on eventId makes this race-safe: if two deliveries of the same event land
    // concurrently, only one create() wins and the other throws, which we treat as "already seen".
    const { docs: seen } = await payload.find({
      collection: 'cleargateway_webhook_events',
      where: { eventId: { equals: eventId } },
      limit: 1,
      overrideAccess: true,
    })
    if (seen.length > 0) {
      return new Response('Already processed', { status: 200 })
    }

    try {
      await payload.create({
        collection: 'cleargateway_webhook_events',
        data: { eventId, type },
        overrideAccess: true,
      })
    } catch {
      // Unique constraint hit — a concurrent delivery of the same event already claimed it.
      return new Response('Already processed', { status: 200 })
    }

    const orderId = paymentObject?.merchant_order_id?.split('-')[0]
    if (!orderId) {
      return new Response('Ignored', { status: 200 })
    }

    if (type === 'payment_intent.succeeded') {
      const { syncClearGatewayPaymentStatus } = await import('@/app/(frontend)/(shop)/checkout/cleargatewayActions')
      const result = await syncClearGatewayPaymentStatus(String(orderId))
      if (result.error) {
        // Let ClearGateway retry — this failed for a reason other than "not paid yet".
        return new Response(result.error, { status: 500 })
      }
    } else if (type === 'payment_intent.expired' || type === 'payment_intent.failed') {
      // Leave the order unpaid so the customer can retry — same reversible action as every other
      // gateway's "failed" ping (see nextlvlpayActions.cancelUnfinalizedOrder's own comment: if the
      // customer retries and pays after all, finalizeOrder's reinstateCancelledOrder recovers it).
      const { cancelUnfinalizedOrder } = await import('@/app/(frontend)/(shop)/checkout/cleargatewayActions')
      await cancelUnfinalizedOrder(orderId)
    } else if (type === 'payment_intent.requires_review') {
      // Flag for a person; don't ship. syncClearGatewayPaymentStatus already writes the review
      // note for a requires_review status, so just route through the same check.
      const { syncClearGatewayPaymentStatus } = await import('@/app/(frontend)/(shop)/checkout/cleargatewayActions')
      await syncClearGatewayPaymentStatus(String(orderId))
    }
    // Any other event type: acknowledged below, nothing to do.

    return new Response('Webhook handled successfully', { status: 200 })
  } catch (error: any) {
    console.error('ClearGateway webhook error:', error)
    return new Response(`Webhook Error: ${error.message}`, { status: 400 })
  }
}

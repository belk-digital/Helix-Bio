import crypto from 'crypto'

/**
 * Verifies Data-opt's HMAC-SHA256 webhook signature (`X-DataOpt-Signature: sha256={hex}`).
 * Kept outside the Next.js App Router `route.ts` file so route typegen only sees HTTP handlers.
 */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null, signingSecret: string | undefined): boolean {
  if (!signatureHeader || !signingSecret) return false

  const match = signatureHeader.match(/^sha256=(.+)$/)
  if (!match) return false
  const providedSignature = match[1]

  const expectedSignature = crypto.createHmac('sha256', signingSecret).update(rawBody).digest('hex')

  try {
    const providedBuf = Buffer.from(providedSignature, 'hex')
    const expectedBuf = Buffer.from(expectedSignature, 'hex')
    if (providedBuf.length !== expectedBuf.length) return false
    return crypto.timingSafeEqual(providedBuf, expectedBuf)
  } catch {
    return false
  }
}

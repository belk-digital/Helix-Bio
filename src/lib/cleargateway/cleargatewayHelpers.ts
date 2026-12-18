import crypto from 'crypto'

/**
 * Verifies ClearGateway's webhook signature header:
 *   ClearGateway-Signature: t=<unix seconds>,v1=<hex>[,v1=<hex>]
 * The signed payload is `${t}.${rawBody}`, HMAC-SHA256 with the webhook signing secret, hex-encoded.
 * Multiple v1 values can appear during a secret rotation — any match is accepted. Unlike CircoFlows'
 * webhook (which only warns on a bad signature because CircoFlows doesn't reliably send one), this
 * genuinely rejects: ClearGateway's spec requires strict verification, and the header is always sent.
 *
 * Kept outside the Next.js App Router `route.ts` file so route typegen only sees HTTP handlers.
 */
export function verifyClearGatewaySignature(
  rawBody: string,
  signatureHeader: string | null,
  signingSecret: string | undefined,
  maxAgeSeconds = 300,
): boolean {
  if (!signatureHeader || !signingSecret) return false

  const parts = signatureHeader.split(',').map((p) => p.trim())
  let timestamp: string | undefined
  const v1Signatures: string[] = []
  for (const part of parts) {
    const [key, value] = part.split('=')
    if (key === 't') timestamp = value
    else if (key === 'v1' && value) v1Signatures.push(value)
  }
  if (!timestamp || v1Signatures.length === 0) return false

  const timestampNum = Number(timestamp)
  if (!Number.isFinite(timestampNum)) return false

  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - timestampNum)
  if (ageSeconds > maxAgeSeconds) return false

  const expected = crypto.createHmac('sha256', signingSecret).update(`${timestamp}.${rawBody}`).digest('hex')
  const expectedBuf = Buffer.from(expected, 'hex')

  return v1Signatures.some((candidate) => {
    try {
      const candidateBuf = Buffer.from(candidate, 'hex')
      return candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf)
    } catch {
      return false
    }
  })
}

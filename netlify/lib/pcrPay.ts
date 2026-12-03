/**
 * A fresh payment link for one of the signed-in customer's own unpaid Peptides CR orders, as PCR's developer gave it
 * (2 December 2026; section 4 of their app API doc, which isn't in this repository):
 *
 *   POST https://catalog.peptidescostarica.net/api/orders/pay
 *   Authorization: Bearer <the customer's Supabase access token>
 *   { "orderNumber": "APP-…", "lang": "es" }
 *
 * Success has `paymentUrl` (opened exactly as it comes), `expiresAt`, `paymentMethod`, `status` and the totals. The
 * links an order comes back with run out (card 30 minutes, SINPE or bank 7 days), so the app doesn't keep them: it
 * asks here each time an unpaid order is opened.
 *
 * When the order can't be paid: `errorCode` and a ready-to-show message in Spanish and English. Codes:
 * already_paid, cancelled, declined, order_expired (older than 30 days), payment_in_progress, no_payment_link
 * (WhatsApp orders), instructions_changed, order_not_found, sign_in_required.
 *
 * **Not confirmed (section 4 not seen):** how the two-language message is laid out. It's read as `message` (a string,
 * or `{ es, en }`), or `message_es`/`message_en`, or `messageEs`/`messageEn`, bare or under `data`.
 */
import type { FetchLike } from './catalogue.ts'
import { customerToken } from './checkout.ts'
import { PCR_API } from './pcrOrders.ts'

const PAY_URL = `${PCR_API}/api/orders/pay`
const TIMEOUT_MS = 10_000
const ORDER_NUMBER = /^[A-Za-z0-9-]{3,64}$/
const MAX_BODY_CHARS = 2_000

export type PayLinkReply =
  | { ok: true; paymentUrl: string; expiresAt?: string }
  /** `code`: PCR's errorCode; `message`: PCR's own words for the customer, in the asked language. */
  | { ok: false; error: 'refused'; code?: string; message?: string }
  | { ok: false; error: 'invalid' | 'unauthorized' | 'unavailable' | 'failed' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function payload(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) return {}
  return isRecord(body.data) ? body.data : body
}

function clean(value: unknown): string | undefined {
  // eslint-disable-next-line no-control-regex
  return typeof value === 'string' && value.trim() ? value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, 400) : undefined
}

/** PCR's message for the customer in `lang`, from whichever layout it uses (see the header); the other language if that's all there is. */
export function pickMessage(body: unknown, lang: 'es' | 'en'): string | undefined {
  const b = payload(body)
  const other = lang === 'es' ? 'en' : 'es'
  const cap = (l: string) => l.charAt(0).toUpperCase() + l.slice(1)
  const fromObject = (v: unknown, l: string) => (isRecord(v) ? clean(v[l]) : undefined)
  return (
    fromObject(b.message, lang) ??
    clean(b[`message_${lang}`]) ??
    clean(b[`message${cap(lang)}`]) ??
    clean(b.message) ??
    fromObject(b.message, other) ??
    clean(b[`message_${other}`]) ??
    clean(b[`message${cap(other)}`])
  )
}

/** An https link, kept exactly as PCR sent it. */
function httpsLink(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000) return undefined
  try {
    return new URL(value).protocol === 'https:' ? value : undefined
  } catch {
    return undefined
  }
}

/** Asks PCR for a fresh payment link for one of the customer's orders. */
export async function fetchPcrPayLink(fetchFn: FetchLike, token: string, orderNumber: string, lang: 'es' | 'en'): Promise<PayLinkReply> {
  let status: number
  let json: unknown
  try {
    const response = await fetchFn(PAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderNumber, lang }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    status = response.status
    json = await response.json().catch(() => null)
  } catch (err) {
    console.error('order-pay: pcr request failed:', err instanceof Error ? err.name : 'error')
    return { ok: false, error: 'failed' }
  }
  const b = payload(json)
  const paymentUrl = httpsLink(b.paymentUrl)
  if (status >= 200 && status < 300 && paymentUrl) {
    const expiresAt = clean(b.expiresAt)
    return { ok: true, paymentUrl, ...(expiresAt ? { expiresAt: expiresAt.slice(0, 40) } : {}) }
  }
  const rawCode = typeof b.errorCode === 'string' ? b.errorCode : typeof b.error === 'string' ? b.error : undefined
  const code = rawCode?.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || undefined
  if (status === 401 || code === 'sign_in_required') return { ok: false, error: 'unauthorized' }
  const message = pickMessage(json, lang)
  if (code || message) {
    console.log(`order-pay: pcr refused (${status} ${code ?? 'no code'})`)
    return { ok: false, error: 'refused', ...(code ? { code } : {}), ...(message ? { message } : {}) }
  }
  console.error(`order-pay: pcr answered ${status} with no link and no errorCode`)
  return { ok: false, error: 'failed' }
}

function reply(body: PayLinkReply, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return origin === new URL(req.url).origin
  } catch {
    return false
  }
}

/** /api/orders/pay: `{ orderNumber, lang }` with the customer's Bearer token → a fresh link, or PCR's reason. */
export async function handlePayLinkRequest(req: Request, brand: string, fetchFn: FetchLike): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } })
  if (!sameOrigin(req)) return new Response('Forbidden', { status: 403 })
  // Only Peptides CR has this endpoint so far.
  if (brand !== 'pcr') return reply({ ok: false, error: 'unavailable' }, 404)
  const token = customerToken(req.headers.get('authorization'))
  if (!token) return reply({ ok: false, error: 'unauthorized' }, 401)
  const text = await req.text()
  if (text.length > MAX_BODY_CHARS) return reply({ ok: false, error: 'invalid' }, 413)
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch {
    return reply({ ok: false, error: 'invalid' }, 400)
  }
  const orderNumber = isRecord(input) && typeof input.orderNumber === 'string' && ORDER_NUMBER.test(input.orderNumber) ? input.orderNumber : undefined
  const lang = isRecord(input) && input.lang === 'en' ? 'en' : 'es'
  if (!orderNumber) return reply({ ok: false, error: 'invalid' }, 400)
  const result = await fetchPcrPayLink(fetchFn, token, orderNumber, lang)
  const status = result.ok ? 200 : result.error === 'unauthorized' ? 401 : result.error === 'refused' ? 422 : 502
  return reply(result, status)
}

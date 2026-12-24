/**
 * Payment results (Part B, phase B1). ChargX tells this site when a card
 * payment goes through (`payment.succeeded`), signed with the site's webhook
 * secret; the app then asks whether its order is paid.
 *
 *   POST /api/chargx-webhook          ChargX → us. Verified, then recorded.
 *   GET  /api/order-status?order=…    the app → us. { paid: boolean }, nothing else.
 *
 * The store marks its own order paid from its own webhook; this is only how
 * the app hears about it. ChargX's docs name `data.object.external_order_id`
 * as the merchant's reference, which the app sets on UPD's payments; failing
 * that the order number is found by its shape (APP-… for Peptides CR's app
 * orders, USP-… for USA Peptide Depot) wherever it sits in the event. Until a real sandbox
 * event confirms the shape, an event without one logs its field names (never
 * their values) so it can be read off the function log.
 *
 * USA Peptide Depot's live cards are taken by Givver, not ChargX (its developer, 24 December 2026), so those events come
 * to POST /api/givver-webhook, signed with Givver's own secret (GIVVER_WEBHOOK_SECRET, Production). It's read the same way,
 * on the assumption that Givver signs as ChargX does; a refused event is logged with the reason.
 *
 * Needs CHARGX_WEBHOOK_SECRET in the site's environment, per deploy context: the
 * secret of our webhook on the sandbox ChargX store (staging), or on UPD's live
 * ChargX store (production, where UPD's own /api/checkout/card starts the
 * payment). The live store also reports the website's payments; they are
 * recorded the same way and never asked about.
 */
import { verifyChargxWebhook } from './signing.ts'
import type { CatalogueBrand } from './catalogue.ts'

export interface PaidRecord {
  paidAt: string
  eventId: string
}

export interface PaymentStore {
  get(orderNumber: string): Promise<PaidRecord | null>
  set(orderNumber: string, record: PaidRecord): Promise<void>
}

/** UPD's order numbers; Peptides CR's app orders carry the number this app gives them (netlify/lib/pcrOrders.ts). */
const ORDER_PREFIX: Record<CatalogueBrand, string> = { pcr: 'APP-', upd: 'USP-' }
const MAX_WEBHOOK_CHARS = 64_000

/** A full order number for this brand: its prefix and up to 36 letters, digits or dashes. */
export function isOrderNumber(value: unknown, brand: CatalogueBrand): value is string {
  return typeof value === 'string' && matchesOrderNumber(value, brand)
}

function matchesOrderNumber(value: string, brand: CatalogueBrand): boolean {
  return value.startsWith(ORDER_PREFIX[brand]) && /^[A-Za-z0-9-]{5,40}$/.test(value)
}

/** Fields that name the order, searched first. */
const ORDER_FIELD = /order|reference|invoice|description|memo/i
/** Never read: UPD's SKUs share the USP- prefix ("USP-BPC157-5"). */
const SKIPPED_FIELD = /sku|product|item/i

function search(payload: unknown, brand: CatalogueBrand, preferred: boolean, depth: number): string | undefined {
  if (depth > 5 || payload === null || typeof payload !== 'object') return undefined
  for (const [key, value] of Object.entries(payload)) {
    if (SKIPPED_FIELD.test(key)) continue
    if (typeof value === 'string' && (!preferred || ORDER_FIELD.test(key))) {
      if (matchesOrderNumber(value, brand)) return value
      // An order number inside a reference such as "Order PTR-1042".
      const match = value.match(new RegExp(`\\b${ORDER_PREFIX[brand]}[A-Za-z0-9-]{1,36}\\b`))
      if (match && matchesOrderNumber(match[0], brand)) return match[0]
    }
    const nested = search(value, brand, preferred, depth + 1)
    if (nested) return nested
  }
  return undefined
}

/**
 * This brand's order number in the event: ChargX's documented reference first
 * (`data.object.external_order_id`, which UPD's payments carry because the app
 * sets it), then a field named like an order or reference, then any field but
 * a product's.
 */
export function findOrderNumber(payload: unknown, brand: CatalogueBrand): string | undefined {
  const data = payload !== null && typeof payload === 'object' ? (payload as Record<string, unknown>).data : undefined
  const object = data !== null && typeof data === 'object' ? (data as Record<string, unknown>).object : undefined
  const external = object !== null && typeof object === 'object' ? (object as Record<string, unknown>).external_order_id : undefined
  if (isOrderNumber(external, brand)) return external
  return search(payload, brand, true, 0) ?? search(payload, brand, false, 0)
}

/** The event's field names, dotted ("data.object.amount"), for the log when the shape isn't known yet. */
function fieldNames(payload: unknown, prefix = '', depth = 0): string[] {
  if (depth > 3 || payload === null || typeof payload !== 'object' || Array.isArray(payload)) return []
  return Object.entries(payload).flatMap(([key, value]) => {
    const name = prefix ? `${prefix}.${key}` : key
    const nested = fieldNames(value, name, depth + 1)
    return nested.length ? nested : [name]
  })
}

function eventType(payload: Record<string, unknown>): unknown {
  return payload.type ?? payload.event ?? payload.event_type
}

/** Which company's webhook this is: its name in the log, and the variable its secret is in. */
export interface WebhookSource {
  log: string
  secretName: string
}
export const CHARGX_WEBHOOK: WebhookSource = { log: 'chargx-webhook', secretName: 'CHARGX_WEBHOOK_SECRET' }
export const GIVVER_WEBHOOK: WebhookSource = { log: 'givver-webhook', secretName: 'GIVVER_WEBHOOK_SECRET' }

export async function handleWebhookRequest(
  req: Request,
  brand: CatalogueBrand,
  secret: string | undefined,
  store: PaymentStore,
  now: Date = new Date(),
  source: WebhookSource = CHARGX_WEBHOOK,
): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } })
  if (!secret) {
    console.error(`${source.log}: ${source.secretName} is not set`)
    return new Response('not configured', { status: 503 })
  }
  const raw = await req.text()
  if (raw.length > MAX_WEBHOOK_CHARS) return new Response('Payload too large', { status: 413 })

  const check = verifyChargxWebhook(req.headers, raw, secret, now)
  if (!check.ok) {
    console.error(`${source.log}: refused (${check.reason})`)
    return new Response('Invalid signature', { status: 400 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    console.error(`${source.log}: signed body is not JSON`)
    return new Response('Invalid JSON', { status: 400 })
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return new Response('ok')
  const type = eventType(payload as Record<string, unknown>)
  if (type !== 'payment.succeeded') {
    console.log(`${source.log}: ignored ${typeof type === 'string' ? type.slice(0, 60) : 'an untyped event'}`)
    return new Response('ok')
  }

  const orderNumber = findOrderNumber(payload, brand)
  if (!orderNumber) {
    console.error(`${source.log}: payment.succeeded without a ${ORDER_PREFIX[brand]} order number; fields: ${fieldNames(payload).join(', ')}`)
    return new Response('ok')
  }
  const eventId = req.headers.get('webhook-id') ?? ''
  if (!(await store.get(orderNumber))) {
    await store.set(orderNumber, { paidAt: now.toISOString(), eventId: eventId.slice(0, 100) })
    console.log(`${source.log}: ${orderNumber} paid`)
  }
  // Answered 2xx once verified, so the sender doesn't keep retrying an event we've read.
  return new Response('ok')
}

/** GET /api/order-status?order=PTR-… → { paid }. Says nothing else about the order. */
export async function handleStatusRequest(req: Request, brand: CatalogueBrand, store: PaymentStore): Promise<Response> {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } })
  const orderNumber = new URL(req.url).searchParams.get('order')
  if (!isOrderNumber(orderNumber, brand)) return new Response('Bad order number', { status: 400 })
  const record = await store.get(orderNumber)
  return Response.json({ paid: record !== null }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * GET /api/order-history — the signed-in customer's past orders from the store, for the Shop's Orders view.
 *
 * Neither store has an orders list yet (checked 27 November 2026: `/api/customer/orders` answers 404 at both, the
 * same as a made-up address, while `/api/customer/rewards` asks for a sign-in). It has been asked of both
 * developers, in the shape below; until it exists this answers 404 and the app shows the orders placed in the app
 * on that phone.
 *
 * ASSUMED shape (what we asked for): `GET /api/customer/orders` with the customer's Bearer token, answering a list
 * (bare, or in `orders`, `data` or `data.orders`) of `{ orderNumber, date, status, currency, total, items: [{
 * name, qty, price }] }`. A few likely alternative names are read too (`order_number`, `createdAt`, `grandTotal`,
 * `quantity`, `product`). Change readStoreOrder when a store documents its real reply.
 *
 * Like /api/rewards: the token is passed on and never logged or kept; on the first answer the field NAMES (never
 * the values) are logged, so the reader can be checked against what the store really sends.
 */
import type { CatalogueBrand, FetchLike } from './catalogue.ts'
import { customerToken } from './checkout.ts'
import { fieldNames } from './rewards.ts'

export const ORDER_HISTORY_URL: Record<CatalogueBrand, string> = {
  upd: 'https://www.usapeptidedepot.com/api/customer/orders',
  pcr: 'https://catalog.peptidescostarica.net/api/customer/orders',
}
const TIMEOUT_MS = 10_000
const MAX_ANSWER_CHARS = 500_000
const MAX_ORDERS = 50
const MAX_ITEMS = 50

export interface StoreOrderItem {
  name: string
  qty: number
  /** Each, in the order's currency. */
  price?: number
}

export interface StoreOrder {
  orderNumber: string
  /** ISO date and time. */
  date: string
  /** The store's own word (pending, paid, shipped, delivered…), lower-cased. */
  status?: string
  currency: 'USD' | 'CRC'
  total?: number
  items: StoreOrderItem[]
}

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(record: Rec, keys: string[], max = 120): string | undefined {
  for (const key of keys) {
    const v = record[key]
    // eslint-disable-next-line no-control-regex
    if (typeof v === 'string' && v.trim()) return v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, max)
  }
  return undefined
}

function amount(record: Rec, keys: string[]): number | undefined {
  for (const key of keys) {
    const v = record[key]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000_000) return v
  }
  return undefined
}

/** The list inside the store's answer: bare, or in `orders`, `data` or `data.orders`. */
function listIn(body: unknown): unknown[] | undefined {
  if (Array.isArray(body)) return body
  if (!isRecord(body)) return undefined
  if (Array.isArray(body.orders)) return body.orders
  if (Array.isArray(body.data)) return body.data
  if (isRecord(body.data) && Array.isArray(body.data.orders)) return body.data.orders
  return undefined
}

export function readStoreOrder(raw: unknown): StoreOrder | null {
  if (!isRecord(raw)) return null
  const orderNumber = text(raw, ['orderNumber', 'order_number'], 64)
  const date = text(raw, ['date', 'createdAt', 'created_at', 'placedAt'], 40)
  if (!orderNumber || !/^[A-Za-z0-9-]{3,64}$/.test(orderNumber) || !date || Number.isNaN(Date.parse(date))) return null
  const currency = text(raw, ['currency'], 3)?.toUpperCase() === 'CRC' ? 'CRC' : 'USD'
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .filter(isRecord)
    .slice(0, MAX_ITEMS)
    .map((item): StoreOrderItem | null => {
      const name = text(item, ['name', 'product', 'title'])
      const qty = amount(item, ['qty', 'quantity'])
      if (!name || qty === undefined || !Number.isInteger(qty) || qty < 1) return null
      const price = amount(item, ['price', 'unitPrice', 'unit_price'])
      return { name, qty, ...(price !== undefined ? { price } : {}) }
    })
    .filter((i): i is StoreOrderItem => i !== null)
  const status = text(raw, ['status'], 40)?.toLowerCase()
  const total = amount(raw, currency === 'CRC' ? ['total', 'totalCrc', 'grandTotal'] : ['total', 'totalUsd', 'grandTotal'])
  return { orderNumber, date, currency, items, ...(status ? { status } : {}), ...(total !== undefined ? { total } : {}) }
}

/** The orders the app can show, newest first; undefined when the answer has no list it can read. */
export function readStoreOrders(body: unknown): StoreOrder[] | undefined {
  const list = listIn(body)
  if (!list) return undefined
  return list
    .map(readStoreOrder)
    .filter((o): o is StoreOrder => o !== null)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, MAX_ORDERS)
}

let loggedShape = false

function reply(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function handleOrderHistoryRequest(req: Request, brand: CatalogueBrand, fetchFn: FetchLike): Promise<Response> {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } })
  const token = customerToken(req.headers.get('authorization'))
  if (!token) return reply({ error: 'unauthorized' }, 401)
  let response: Response
  try {
    response = await fetchFn(ORDER_HISTORY_URL[brand], {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    console.error(`order-history: ${brand} request failed:`, err instanceof Error ? err.name : 'error')
    return reply({ error: 'unavailable' }, 502)
  }
  if (response.status === 401) return reply({ error: 'unauthorized' }, 401)
  // Not built at the store yet (both, November 2026): the app keeps to the orders on the phone.
  if (response.status === 404) return reply({ error: 'not-available' }, 404)
  if (!response.ok) {
    console.error(`order-history: ${brand} answered ${response.status}`)
    return reply({ error: 'unavailable' }, 502)
  }
  const raw = await response.text()
  let body: unknown
  try {
    body = raw.length <= MAX_ANSWER_CHARS ? JSON.parse(raw) : null
  } catch {
    body = null
  }
  if (!loggedShape && body !== null) {
    loggedShape = true
    console.log(`order-history: ${brand} answer fields: ${fieldNames(body).join(', ')}`)
  }
  const orders = readStoreOrders(body)
  if (!orders) {
    console.error(`order-history: ${brand} answered something without a readable list`)
    return reply({ error: 'unavailable' }, 502)
  }
  return reply({ orders }, 200)
}

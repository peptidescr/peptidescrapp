/**
 * The signed-in customer's past orders from the store, for the Shop's Orders view.
 *
 * Both stores, the same way (PCR's developer gave the query, 27 November 2026; the user confirmed UPD is the same):
 * there is no orders endpoint; the app reads them straight from the store's Supabase with the customer's own session,
 * the same as the store's account page:
 *
 *   from('orders').select('id,order_number,created_at,status,tracking_number,items,total_usd,total_crc,currency,
 *     payment_method,shipping_address').order('created_at', { ascending: false })
 *
 * UPD's table has no `items` column (Supabase: "column orders.items does not exist", 27 November 2026); its lines are
 * in `order_items`, as its site code showed (18 November). So on UPD the app asks for every column plus the order's
 * `order_items` (`*, order_items(*)`), which can't fail on a column name, and reads what it recognises. If the
 * embed is refused (no relationship Supabase knows), it asks again for the orders alone. UPD's exact column names
 * aren't confirmed: a total is read from `total_usd` or `total`, an item's name from `product`, `name`, `title`
 * or `product_name`.
 *
 * Row-level security returns only that customer's orders. App orders sent with the Bearer token are linked to the
 * account automatically, so this list includes them, and website orders too.
 *
 * But row-level security lets a store admin's account read every order: on 18 December 2026 a PCR admin signed in
 * to the app saw other customers' orders. So on PCR the app also asks only for the account's own rows, by PCR's rule
 * (its developer's app doc, 18 December: an order is the customer's when it's "a confirmed account with the same
 * email as the order"): `customer_user_id` is the signed-in user id, or `customer_email` is the account's email.
 * Both columns exist on PCR's table (checked by name with the public key that day); that `customer_user_id` holds
 * the Supabase user id is read from its name. UPD's columns aren't known yet, so UPD still relies on row-level
 * security alone.
 *
 * When the list can't be read (signed out, or the store refuses the query), the Orders view shows the orders placed
 * in the app on this phone instead (checkout.ts, loadOrderHistory).
 *
 * The shape of `items` wasn't given; it's read as a list of `{ product | name, qty | quantity, price }`, the way
 * PCR's order API takes items. An item that can't be read is left out, never guessed.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { BRAND } from '@/brand'
import { STORE_SIGN_IN, storeClient, useStoreCustomer } from '../store/session'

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
  /** The store's word, lower-cased (pending, paid, shipped, delivered…). */
  status?: string
  currency: 'USD' | 'CRC'
  /** In the order's currency. */
  total?: number
  items: StoreOrderItem[]
  trackingNumber?: string
  /** The store's code: card, sinpe, bank_transfer, whatsapp. */
  paymentMethod?: string
  shippingAddress?: string
}

/** 'local': no store list (not signed in, a store without one, or it couldn't be read): show the phone's. */
export type StoreOrdersState = { status: 'loading' } | { status: 'local' } | { status: 'ready'; orders: StoreOrder[] }


const PCR_COLUMNS = 'id,order_number,created_at,status,tracking_number,items,total_usd,total_crc,currency,payment_method,shipping_address'
/** UPD: every column and the order's lines; then the orders alone if the lines can't be joined. */
const UPD_QUERIES = ['*, order_items(*)', '*']
const MAX_ORDERS = 50
const MAX_ITEMS = 50

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(record: Rec, keys: string[], max = 120): string | undefined {
  for (const key of keys) {
    const v = record[key]
    // eslint-disable-next-line no-control-regex
    if (typeof v === 'string' && v.trim()) return v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  }
  return undefined
}

/** A number, or a numeric string (Postgres numerics often arrive as strings). */
function amount(record: Rec, keys: string[]): number | undefined {
  for (const key of keys) {
    const raw = record[key]
    const v = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000_000) return v
  }
  return undefined
}

function readItems(value: unknown): StoreOrderItem[] {
  // A JSON column may come back as a string.
  let list = value
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list)
    } catch {
      return []
    }
  }
  if (!Array.isArray(list)) return []
  return list
    .filter(isRecord)
    .slice(0, MAX_ITEMS)
    .map((item): StoreOrderItem | null => {
      const name = text(item, ['product', 'name', 'title', 'product_name'])
      const qty = amount(item, ['qty', 'quantity'])
      if (!name || qty === undefined || !Number.isInteger(qty) || qty < 1) return null
      const price = amount(item, ['price', 'unit_price'])
      return { name, qty, ...(price !== undefined ? { price } : {}) }
    })
    .filter((i): i is StoreOrderItem => i !== null)
}

/** One row of the store's `orders` table (with UPD's `order_items` when joined) as the app shows it; null when it has no usable number or date. */
export function readOrderRow(row: unknown): StoreOrder | null {
  if (!isRecord(row)) return null
  const orderNumber = text(row, ['order_number'], 64)
  const date = text(row, ['created_at'], 40)
  if (!orderNumber || !date || Number.isNaN(Date.parse(date))) return null
  const currency = text(row, ['currency'], 3)?.toUpperCase() === 'CRC' ? 'CRC' : 'USD'
  const total = amount(row, currency === 'CRC' ? ['total_crc'] : ['total_usd', 'total'])
  const status = text(row, ['status'], 40)?.toLowerCase()
  const trackingNumber = text(row, ['tracking_number'], 80)
  const paymentMethod = text(row, ['payment_method'], 40)?.toLowerCase()
  const shippingAddress = text(row, ['shipping_address'], 300)
  return {
    orderNumber,
    date,
    currency,
    items: readItems(row.items ?? row.order_items),
    ...(status ? { status } : {}),
    ...(total !== undefined ? { total } : {}),
    ...(trackingNumber ? { trackingNumber } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(shippingAddress ? { shippingAddress } : {}),
  }
}

const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * PCR's filter for the account's own orders (PostgREST `or`): its user id, or its email. The email is quoted, as
 * PostgREST asks for values with dots; one with a quote or backslash in it is left out and the user id alone
 * decides. Null when the user id isn't a user id: then nothing is read.
 */
export function pcrOwnerFilter(userId: string, email: string | undefined): string | null {
  if (!USER_ID.test(userId)) return null
  const byId = `customer_user_id.eq.${userId}`
  const address = email?.trim().toLowerCase()
  if (!address || /["\\]/.test(address)) return byId
  return `${byId},customer_email.eq."${address}"`
}

/** The signed-in account's Supabase user id and email; null when there's no session. */
async function signedInAccount(client: SupabaseClient): Promise<{ id: string; email?: string } | null> {
  try {
    const { data } = await client.auth.getSession()
    const user = data.session?.user
    return user ? { id: user.id, ...(user.email ? { email: user.email } : {}) } : null
  } catch {
    return null
  }
}

/** The customer's orders from the store, newest first; null when there's no list to show. */
export async function fetchStoreOrders(): Promise<StoreOrder[] | null> {
  const client = await storeClient()
  if (!client) return null
  // Only the signed-in account's own orders, even for an admin whose row-level security shows every order.
  let owner: string | null = null
  if (BRAND.id === 'pcr') {
    const account = await signedInAccount(client)
    owner = account ? pcrOwnerFilter(account.id, account.email) : null
    if (!owner) return null
  }
  for (const columns of BRAND.id === 'pcr' ? [PCR_COLUMNS] : UPD_QUERIES) {
    try {
      let query = client.from('orders').select(columns)
      if (owner) query = query.or(owner)
      const { data, error } = await query.order('created_at', { ascending: false }).limit(MAX_ORDERS)
      if (!error && Array.isArray(data)) return data.map(readOrderRow).filter((o): o is StoreOrder => o !== null)
    } catch {
      // Try the next query, if any.
    }
  }
  return null
}

/** The store's list for the signed-in customer, read when the Orders view opens and when they sign in as someone else. */
export function useStoreOrders(): StoreOrdersState {
  const email = useStoreCustomer()?.email
  const on = STORE_SIGN_IN && email !== undefined
  // The answer, and whose it is: a different customer's (or none yet) reads as still loading.
  const [answer, setAnswer] = useState<{ email: string; orders: StoreOrder[] | null } | null>(null)
  useEffect(() => {
    if (!on || !email) return
    let stopped = false
    void fetchStoreOrders().then((orders) => {
      if (!stopped) setAnswer({ email, orders })
    })
    return () => {
      stopped = true
    }
  }, [on, email])
  if (!on) return { status: 'local' }
  if (answer?.email !== email) return { status: 'loading' }
  return answer.orders ? { status: 'ready', orders: answer.orders } : { status: 'local' }
}

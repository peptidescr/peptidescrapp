/**
 * The signed-in customer's past orders from the store, for the Shop's Orders view.
 *
 * Peptides CR (its developer, 27 November 2026): there is no orders endpoint; the app reads them straight from
 * PCR's Supabase with the customer's own session, the same as PCR's account page:
 *
 *   from('orders').select('id,order_number,created_at,status,tracking_number,items,total_usd,total_crc,currency,
 *     payment_method,shipping_address').order('created_at', { ascending: false })
 *
 * Row-level security returns only that customer's orders. App orders sent with the Bearer token are linked to the
 * account automatically, so this list includes them, and website orders too.
 *
 * USA Peptide Depot: not offered yet (its orders table is laid out differently and the app reading it hasn't been
 * agreed), so the Orders view shows the orders placed in the app on this phone (checkout.ts, loadOrderHistory).
 *
 * The shape of `items` wasn't given; it's read as a list of `{ product | name, qty | quantity, price }`, the way
 * PCR's order API takes items. An item that can't be read is left out, never guessed.
 */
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

/** Whether this brand's store lets the app read the customer's orders. */
export const STORE_ORDERS = BRAND.id === 'pcr'

const COLUMNS = 'id,order_number,created_at,status,tracking_number,items,total_usd,total_crc,currency,payment_method,shipping_address'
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
      const name = text(item, ['product', 'name', 'title'])
      const qty = amount(item, ['qty', 'quantity'])
      if (!name || qty === undefined || !Number.isInteger(qty) || qty < 1) return null
      const price = amount(item, ['price', 'unit_price'])
      return { name, qty, ...(price !== undefined ? { price } : {}) }
    })
    .filter((i): i is StoreOrderItem => i !== null)
}

/** One row of PCR's `orders` table as the app shows it; null when it has no usable number or date. */
export function readOrderRow(row: unknown): StoreOrder | null {
  if (!isRecord(row)) return null
  const orderNumber = text(row, ['order_number'], 64)
  const date = text(row, ['created_at'], 40)
  if (!orderNumber || !date || Number.isNaN(Date.parse(date))) return null
  const currency = text(row, ['currency'], 3)?.toUpperCase() === 'CRC' ? 'CRC' : 'USD'
  const total = amount(row, [currency === 'CRC' ? 'total_crc' : 'total_usd'])
  const status = text(row, ['status'], 40)?.toLowerCase()
  const trackingNumber = text(row, ['tracking_number'], 80)
  const paymentMethod = text(row, ['payment_method'], 40)?.toLowerCase()
  const shippingAddress = text(row, ['shipping_address'], 300)
  return {
    orderNumber,
    date,
    currency,
    items: readItems(row.items),
    ...(status ? { status } : {}),
    ...(total !== undefined ? { total } : {}),
    ...(trackingNumber ? { trackingNumber } : {}),
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(shippingAddress ? { shippingAddress } : {}),
  }
}

/** The customer's orders from the store, newest first; null when there's no list to show. */
export async function fetchStoreOrders(): Promise<StoreOrder[] | null> {
  if (!STORE_ORDERS) return null
  const client = await storeClient()
  if (!client) return null
  try {
    const { data, error } = await client.from('orders').select(COLUMNS).order('created_at', { ascending: false }).limit(MAX_ORDERS)
    if (error || !Array.isArray(data)) return null
    return data.map(readOrderRow).filter((o): o is StoreOrder => o !== null)
  } catch {
    return null
  }
}

/** The store's list for the signed-in customer, read when the Orders view opens and when they sign in as someone else. */
export function useStoreOrders(): StoreOrdersState {
  const email = useStoreCustomer()?.email
  const on = STORE_ORDERS && STORE_SIGN_IN && email !== undefined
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

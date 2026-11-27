/**
 * The signed-in customer's past orders from the store, through our /api/order-history
 * (netlify/lib/orderHistory.ts). Neither store has the list yet (November 2026), so today this always ends up
 * 'not-available' and the Orders view shows the orders placed in the app on this phone (checkout.ts,
 * loadOrderHistory). Once a store answers, its list is shown instead, with no change here.
 */
import { useEffect, useState } from 'react'
import { refreshStoreSession, storeAccessToken, STORE_SIGN_IN, useStoreCustomer } from '../store/session'

export interface StoreOrderItem {
  name: string
  qty: number
  price?: number
}

export interface StoreOrder {
  orderNumber: string
  /** ISO date and time. */
  date: string
  /** The store's word, lower-cased (pending, paid, processing, shipped, delivered, completed, cancelled, refunded…). */
  status?: string
  currency: 'USD' | 'CRC'
  total?: number
  items: StoreOrderItem[]
}

/** 'local': no store list (not signed in, not built at the store yet, or it couldn't be read): show the phone's. */
export type StoreOrdersState = { status: 'loading' } | { status: 'local' } | { status: 'ready'; orders: StoreOrder[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Our server's answer, already in our shape; anything else is read as no list. */
export function readOrderHistory(body: unknown): StoreOrder[] | null {
  if (!isRecord(body) || !Array.isArray(body.orders)) return null
  return body.orders.filter(
    (o): o is StoreOrder =>
      isRecord(o) && typeof o.orderNumber === 'string' && typeof o.date === 'string' && (o.currency === 'USD' || o.currency === 'CRC') && Array.isArray(o.items),
  )
}

async function ask(token: string, fetchFn: typeof fetch): Promise<Response> {
  return fetchFn('/api/order-history', { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } })
}

export async function fetchStoreOrders(fetchFn: typeof fetch = fetch): Promise<StoreOrder[] | null> {
  if (!STORE_SIGN_IN) return null
  try {
    let token = await storeAccessToken()
    if (!token) return null
    let response = await ask(token, fetchFn)
    if (response.status === 401) {
      token = await refreshStoreSession()
      if (!token) return null
      response = await ask(token, fetchFn)
    }
    if (!response.ok) return null
    return readOrderHistory(await response.json().catch(() => null))
  } catch {
    return null
  }
}

/** The store's list for the signed-in customer, read when the Orders view opens and when they sign in as someone else. */
export function useStoreOrders(): StoreOrdersState {
  const email = useStoreCustomer()?.email
  // The answer, and whose it is: a different customer's (or none yet) reads as still loading.
  const [answer, setAnswer] = useState<{ email: string; orders: StoreOrder[] | null } | null>(null)
  useEffect(() => {
    if (!STORE_SIGN_IN || !email) return
    let stopped = false
    void fetchStoreOrders().then((orders) => {
      if (!stopped) setAnswer({ email, orders })
    })
    return () => {
      stopped = true
    }
  }, [email])
  if (!STORE_SIGN_IN || !email) return { status: 'local' }
  if (answer?.email !== email) return { status: 'loading' }
  return answer.orders ? { status: 'ready', orders: answer.orders } : { status: 'local' }
}

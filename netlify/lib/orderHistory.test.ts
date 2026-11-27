import { describe, expect, it } from 'vitest'
import type { FetchLike } from './catalogue.ts'
import { handleOrderHistoryRequest, readStoreOrders } from './orderHistory.ts'

const get = (auth?: string) => new Request('https://app.example.com/api/order-history', { headers: auth ? { Authorization: auth } : {} })

function store(reply: () => Response) {
  const calls: { url: string; headers?: Record<string, string> }[] = []
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, headers: init?.headers })
    return reply()
  }
  return { fetchFn, calls }
}

describe('readStoreOrders (the shape asked of both stores; assumed until they build it)', () => {
  it('reads the list bare or wrapped, newest first, and skips what it cannot read', () => {
    const list = [
      { orderNumber: 'USP-1', date: '2026-11-01T10:00:00Z', status: 'Delivered', currency: 'USD', total: 92.5, items: [{ name: 'BPC-157 5mg', qty: 2, price: 45 }] },
      { order_number: 'USP-2', createdAt: '2026-11-20T10:00:00Z', grandTotal: 50, items: [{ product: 'TB-500', quantity: 1 }, { name: '', qty: 1 }] },
      { orderNumber: 'bad number!', date: '2026-11-21' },
      { orderNumber: 'USP-3', date: 'not a date' },
    ]
    const orders = readStoreOrders({ data: { orders: list } })
    expect(orders).toEqual([
      { orderNumber: 'USP-2', date: '2026-11-20T10:00:00Z', currency: 'USD', total: 50, items: [{ name: 'TB-500', qty: 1 }] },
      { orderNumber: 'USP-1', date: '2026-11-01T10:00:00Z', currency: 'USD', status: 'delivered', total: 92.5, items: [{ name: 'BPC-157 5mg', qty: 2, price: 45 }] },
    ])
    expect(readStoreOrders(list)).toHaveLength(2)
    expect(readStoreOrders({ orders: [] })).toEqual([])
    expect(readStoreOrders({ something: 'else' })).toBeUndefined()
  })
})

describe('GET /api/order-history', () => {
  it("asks the build's store with the customer's token, and nothing without one", async () => {
    const none = store(() => Response.json({ orders: [] }))
    expect((await handleOrderHistoryRequest(get(), 'upd', none.fetchFn)).status).toBe(401)
    expect(none.calls).toHaveLength(0)
    const pcr = store(() => Response.json({ orders: [] }))
    await handleOrderHistoryRequest(get('Bearer aaa.bbb.ccc'), 'pcr', pcr.fetchFn)
    expect(pcr.calls[0]).toMatchObject({ url: 'https://catalog.peptidescostarica.net/api/customer/orders', headers: { Authorization: 'Bearer aaa.bbb.ccc' } })
  })

  it("says 'not-available' while the store has no list (as both answer today), and passes a refused token on", async () => {
    const missing = await handleOrderHistoryRequest(get('Bearer aaa.bbb.ccc'), 'upd', store(() => new Response('<html>', { status: 404 })).fetchFn)
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'not-available' })
    expect((await handleOrderHistoryRequest(get('Bearer aaa.bbb.ccc'), 'upd', store(() => Response.json({}, { status: 401 })).fetchFn)).status).toBe(401)
    expect((await handleOrderHistoryRequest(get('Bearer aaa.bbb.ccc'), 'upd', store(() => Response.json({ nope: 1 })).fetchFn)).status).toBe(502)
  })

  it('answers the app in our own shape', async () => {
    const res = await handleOrderHistoryRequest(
      get('Bearer aaa.bbb.ccc'),
      'upd',
      store(() => Response.json({ orders: [{ orderNumber: 'USP-9', date: '2026-11-25T09:00:00Z', total: 10, items: [] }] })).fetchFn,
    )
    expect(await res.json()).toEqual({ orders: [{ orderNumber: 'USP-9', date: '2026-11-25T09:00:00Z', currency: 'USD', total: 10, items: [] }] })
  })
})

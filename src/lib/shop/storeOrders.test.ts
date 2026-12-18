import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BRAND } from '@/brand'
import { fetchStoreOrders, pcrOwnerFilter, readOrderRow } from './storeOrders'

const USER = '0b6f3c2a-1d4e-4f5a-9b8c-7d6e5f4a3b2c'

// A stand-in for the store's Supabase client: records the query and answers with `rows`.
const store = vi.hoisted(() => ({
  userId: null as string | null,
  email: undefined as string | undefined,
  rows: [] as unknown[],
  calls: [] as string[],
}))

vi.mock('../store/session', () => {
  const query = {
    select: (columns: string) => (store.calls.push(`select ${columns}`), query),
    eq: (column: string, value: string) => (store.calls.push(`eq ${column}=${value}`), query),
    or: (filter: string) => (store.calls.push(`or ${filter}`), query),
    order: () => query,
    limit: () => Promise.resolve({ data: store.rows, error: null }),
  }
  const client = {
    auth: { getSession: () => Promise.resolve({ data: { session: store.userId ? { user: { id: store.userId, email: store.email } } : null } }) },
    from: (table: string) => (store.calls.push(`from ${table}`), query),
  }
  return { STORE_SIGN_IN: true, storeClient: () => Promise.resolve(client), useStoreCustomer: () => null }
})

// The columns PCR's developer named (27 November 2026; UPD's are the same); the values are made up.
const row = {
  id: 'b1c2',
  order_number: 'APP-0123456789ABCDEF',
  created_at: '2026-11-27T15:04:05.123+00:00',
  status: 'Shipped',
  tracking_number: 'CR123456789',
  items: [
    { product: 'GLPTZ 10 mg', qty: 2, price: 155 },
    { name: 'BAC Water 3 ml', quantity: 1, price: '8.50' },
    { product: '', qty: 1 },
    { product: 'Half', qty: 0.5 },
  ],
  total_usd: '318.5',
  total_crc: 141446,
  currency: 'USD',
  payment_method: 'SINPE',
  shipping_address: 'Barrio Escalante, Casa 14, San José',
}

describe("readOrderRow (the store's orders table)", () => {
  it('reads a row into what the Orders view shows, numbers as numbers', () => {
    expect(readOrderRow(row)).toEqual({
      orderNumber: 'APP-0123456789ABCDEF',
      date: '2026-11-27T15:04:05.123+00:00',
      status: 'shipped',
      currency: 'USD',
      total: 318.5,
      items: [
        { name: 'GLPTZ 10 mg', qty: 2, price: 155 },
        { name: 'BAC Water 3 ml', qty: 1, price: 8.5 },
      ],
      trackingNumber: 'CR123456789',
      paymentMethod: 'sinpe',
      shippingAddress: 'Barrio Escalante, Casa 14, San José',
    })
  })

  it('shows a colones order in colones, and reads items stored as JSON text', () => {
    const crc = readOrderRow({ ...row, currency: 'crc', items: JSON.stringify([{ product: 'BPC-157 10 mg', qty: 1 }]) })
    expect(crc).toMatchObject({ currency: 'CRC', total: 141446, items: [{ name: 'BPC-157 10 mg', qty: 1 }] })
  })

  it("reads UPD's lines from order_items and a plain total (no items or total_usd column)", () => {
    const upd = readOrderRow({
      order_number: 'USP-MWZC3CVI-5EEA',
      created_at: '2026-11-27T10:00:00Z',
      status: 'paid',
      total: '96.00',
      order_items: [{ product_name: 'BPC-157 10 mg', quantity: 2, unit_price: 48 }],
    })
    expect(upd).toMatchObject({ currency: 'USD', total: 96, items: [{ name: 'BPC-157 10 mg', qty: 2, price: 48 }] })
  })

  it('leaves out what it cannot read rather than guessing', () => {
    expect(readOrderRow({ ...row, order_number: null })).toBeNull()
    expect(readOrderRow({ ...row, created_at: 'yesterday' })).toBeNull()
    expect(readOrderRow(null)).toBeNull()
    const bare = readOrderRow({ order_number: 'W-1001', created_at: '2026-11-01T00:00:00Z' })
    expect(bare).toEqual({ orderNumber: 'W-1001', date: '2026-11-01T00:00:00Z', currency: 'USD', items: [] })
  })
})

describe('fetchStoreOrders (only the signed-in account’s orders)', () => {
  beforeEach(() => {
    store.userId = USER
    store.email = 'lab.owner@example.com'
    store.rows = [row]
    store.calls = []
  })

  it.runIf(BRAND.id === 'pcr')('on Peptides CR asks only for the account’s orders, by user id or email, even for an admin', async () => {
    const orders = await fetchStoreOrders()
    expect(store.calls).toContain(`or customer_user_id.eq.${USER},customer_email.eq."lab.owner@example.com"`)
    expect(orders?.map((o) => o.orderNumber)).toEqual(['APP-0123456789ABCDEF'])
  })

  it.runIf(BRAND.id === 'pcr')('on Peptides CR reads nothing without a user id (the phone’s own orders show instead)', async () => {
    store.userId = null
    expect(await fetchStoreOrders()).toBeNull()
    expect(store.calls).toEqual([])
  })

  it.runIf(BRAND.id === 'upd')('on UPD still relies on row-level security (its owner columns aren’t known yet)', async () => {
    await fetchStoreOrders()
    expect(store.calls.some((c) => c.startsWith('eq ') || c.startsWith('or '))).toBe(false)
  })
})

describe('pcrOwnerFilter', () => {
  it('matches the user id or the email, lower-cased and quoted', () => {
    expect(pcrOwnerFilter(USER, ' Lab.Owner@Example.com ')).toBe(`customer_user_id.eq.${USER},customer_email.eq."lab.owner@example.com"`)
  })

  it('falls back to the user id alone without a usable email', () => {
    expect(pcrOwnerFilter(USER, undefined)).toBe(`customer_user_id.eq.${USER}`)
    expect(pcrOwnerFilter(USER, 'a"b@example.com')).toBe(`customer_user_id.eq.${USER}`)
    expect(pcrOwnerFilter(USER, 'a\\b@example.com')).toBe(`customer_user_id.eq.${USER}`)
  })

  it('reads nothing when the user id is not a user id', () => {
    expect(pcrOwnerFilter('user-1,customer_email.neq.x', 'a@example.com')).toBeNull()
  })
})

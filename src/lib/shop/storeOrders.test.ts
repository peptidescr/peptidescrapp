import { describe, expect, it } from 'vitest'
import { readOrderRow } from './storeOrders'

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

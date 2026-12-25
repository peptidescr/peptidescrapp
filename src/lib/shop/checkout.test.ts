import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLines, viewCart } from './cart'
import type { ShopProduct } from './catalogue'
import {
  arriveByDate,
  cleanPromoCode,
  embeddableUrl,
  emptyCheckoutForm,
  firstInvalidField,
  forgetSavedCustomer,
  loadOrderHistory,
  loadOrderHistoryFor,
  loadPlacedOrder,
  loadSavedCustomer,
  markOrderPaid,
  markPaymentSent,
  MAX_KEPT_ORDERS,
  paymentLinkFresh,
  paymentSentFor,
  placeOrder,
  quoteCart,
  quoteOrder,
  readOrderResponse,
  saveCustomer,
  savePlacedOrder,
  type CheckoutForm,
  usualOrderFor,
  type PlacedOrder,
} from './checkout'

const products: ShopProduct[] = [
  { name: 'BPC-157 5mg', slug: 'bpc', orderRef: 'bpc', inStock: true, price: { currency: 'USD', amount: 45 } },
  { name: 'TB-500 10mg', slug: 'tb', orderRef: 'tb', inStock: true, price: { currency: 'USD', amount: 60.5 } },
  { name: 'GHK-Cu', slug: 'ghk', orderRef: 'ghk', inStock: false, price: { currency: 'USD', amount: 30 } },
  { name: 'Browse only', slug: 'woo', inStock: true },
]

describe('viewCart', () => {
  it('prices the orderable lines and sets aside the rest', () => {
    const view = viewCart(
      [
        { ref: 'bpc', qty: 2 },
        { ref: 'tb', qty: 1 },
        { ref: 'ghk', qty: 1 },
        { ref: 'gone', qty: 1 },
      ],
      products,
    )
    expect(view.lines.map((l) => l.line.ref)).toEqual(['bpc', 'tb'])
    expect(view.unavailable.map((l) => l.line.ref)).toEqual(['ghk', 'gone'])
    expect(view.count).toBe(3)
    expect(view.subtotal).toEqual({ currency: 'USD', amount: 150.5 })
  })

  it('shows no subtotal when a line has no price', () => {
    const view = viewCart([{ ref: 'x', qty: 1 }], [{ name: 'X', slug: 'x', orderRef: 'x', inStock: true }])
    expect(view.subtotal).toBeUndefined()
  })
})

describe('firstInvalidField', () => {
  const pcr: CheckoutForm = {
    ...emptyCheckoutForm('pcr'),
    name: 'Ana Mora',
    phone: '+506 8888 7777',
    email: 'ana@example.com',
    idNumber: '1-2345-6789',
    line1: 'Barrio Escalante',
    city: 'San José',
    researchUseAck: true,
  }

  it('passes a complete form', () => {
    expect(firstInvalidField(pcr, 'pcr')).toBeNull()
    for (const paymentMethod of ['sinpe', 'bank_transfer', 'whatsapp'] as const) expect(firstInvalidField({ ...pcr, paymentMethod }, 'pcr')).toBeNull()
  })

  it('points at the first problem, in the form\'s order', () => {
    expect(firstInvalidField({ ...pcr, phone: '8888 7777' }, 'pcr')).toBe('phone')
    expect(firstInvalidField({ ...pcr, email: 'ana@' }, 'pcr')).toBe('email')
    // PCR's courier needs an ID number; UPD asks for none.
    expect(firstInvalidField({ ...pcr, idNumber: '12' }, 'pcr')).toBe('idNumber')
    expect(firstInvalidField({ ...pcr, idNumber: '', region: 'TX', postalCode: '78701' }, 'upd')).toBeNull()
    expect(firstInvalidField({ ...pcr, paymentMethod: 'sinpe', region: 'TX', postalCode: '78701' }, 'upd')).toBe('paymentMethod')
    expect(firstInvalidField({ ...pcr, researchUseAck: false }, 'pcr')).toBe('researchUseAck')
    expect(firstInvalidField({ ...pcr, region: '', postalCode: '' }, 'upd')).toBe('region')
    expect(firstInvalidField({ ...pcr, paymentMethod: 'whatsapp', region: 'TX', postalCode: '78701' }, 'upd')).toBe('paymentMethod')
  })
})

describe('readOrderResponse', () => {
  it('reads a placed order and keeps only an https payment link', () => {
    expect(readOrderResponse(200, { ok: true, orderNumber: 'PTR-1', paymentUrl: 'https://catalog.peptidescostarica.net/pay-card/1' })).toEqual({
      kind: 'placed',
      orderNumber: 'PTR-1',
      paymentUrl: 'https://catalog.peptidescostarica.net/pay-card/1',
    })
    expect(readOrderResponse(200, { ok: true, orderNumber: 'PTR-1', paymentUrl: 'javascript:alert(1)' })).toEqual({ kind: 'placed', orderNumber: 'PTR-1' })
  })

  it('tells "not sent" apart from "unconfirmed"', () => {
    expect(readOrderResponse(429, null)).toEqual({ kind: 'notSent' })
    expect(readOrderResponse(502, { ok: false, error: 'unconfirmed' })).toEqual({ kind: 'unconfirmed' })
    expect(readOrderResponse(504, null)).toEqual({ kind: 'unconfirmed' })
    expect(readOrderResponse(422, { ok: false, error: 'refused', message: 'Agotado.' })).toEqual({ kind: 'refused', message: 'Agotado.' })
  })
})

describe('placeOrder', () => {
  it('sends references and quantities only, never a price', async () => {
    let sent: unknown
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body))
      return Response.json({ ok: true, orderNumber: 'USP-1' })
    }) as unknown as typeof fetch
    const form: CheckoutForm = { ...emptyCheckoutForm('upd'), name: 'Jane', phone: '4055550134', email: 'j@example.com', line1: '1 Main', city: 'Austin', region: 'TX', postalCode: '78701', researchUseAck: true }
    await placeOrder([{ ref: 'bpc', qty: 2 }], form, 'en', fetchFn)
    expect(sent).toMatchObject({ items: [{ ref: 'bpc', qty: 2 }], paymentMethod: 'card', language: 'en', researchUseAck: true })
    expect(JSON.stringify(sent)).not.toMatch(/price|amount|total/i)
  })

  it('sends a promo code, and the store sign-in as a Bearer token, only when there is one', async () => {
    const calls: { body: Record<string, unknown>; headers: Record<string, string> }[] = []
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      calls.push({ body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> })
      return Response.json({ ok: true, orderNumber: 'USP-1' })
    }) as unknown as typeof fetch
    const form: CheckoutForm = { ...emptyCheckoutForm('upd'), name: 'Jane', phone: '4055550134', email: 'j@example.com', line1: '1 Main', city: 'Austin', region: 'TX', postalCode: '78701', researchUseAck: true }
    await placeOrder([{ ref: 'bpc', qty: 1 }], form, 'en', fetchFn, { promoCode: 'SAVE10', accessToken: 'tok.en.value' })
    await placeOrder([{ ref: 'bpc', qty: 1 }], form, 'en', fetchFn, { promoCode: '', accessToken: null })
    expect(calls[0]!.body.promoCode).toBe('SAVE10')
    expect(calls[0]!.headers.Authorization).toBe('Bearer tok.en.value')
    expect(calls[1]!.body).not.toHaveProperty('promoCode')
    expect(calls[1]!.headers).not.toHaveProperty('Authorization')
  })

  it('checks a promo code before sending it', () => {
    expect(cleanPromoCode('  SAVE-10 ')).toBe('SAVE-10')
    expect(cleanPromoCode('')).toBe('')
    expect(cleanPromoCode('   ')).toBe('')
    expect(cleanPromoCode('no spaces')).toBeNull()
    expect(cleanPromoCode('x')).toBeNull()
    expect(cleanPromoCode('<script>')).toBeNull()
  })
})

// A tiny localStorage, since these tests run without a browser.
function stubStorage(): Map<string, string> {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  })
  return data
}

describe('quoteOrder', () => {
  const form: CheckoutForm = { ...emptyCheckoutForm('pcr'), name: 'María', phone: '+506 8888 7777', email: 'm@example.com', line1: 'Casa 14', city: 'San José', idNumber: '123456789' }

  it("asks the quote endpoint with the order's body and sign-in, and reads the deal's line", async () => {
    let call: { url: string; body: Record<string, unknown>; headers: Record<string, string> } | undefined
    const fetchFn = (async (url: string, init?: RequestInit) => {
      call = { url, body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> }
      return Response.json({ ok: true, totals: { currency: 'USD', total: 180, shipping: 0, goods: 200, discounts: [{ kind: 'deal', amount: 20, name: 'Deal of the Week' }, { kind: 'bogus', amount: 5 }] } })
    }) as unknown as typeof fetch
    const answer = await quoteOrder([{ ref: 'ghk-cu-100-mg', qty: 2 }], form, 'en', fetchFn, { accessToken: 'aaa.bbb.ccc' })
    expect(call?.url).toBe('/api/orders/quote')
    expect(call?.headers.Authorization).toBe('Bearer aaa.bbb.ccc')
    expect(call?.body).toMatchObject({ items: [{ ref: 'ghk-cu-100-mg', qty: 2 }], paymentMethod: form.paymentMethod })
    expect(answer).toEqual({ totals: { currency: 'USD', total: 180, shipping: 0, goods: 200, discounts: [{ kind: 'deal', amount: 20, name: 'Deal of the Week' }] } })
  })

  it("sends UPD's promo code with the quote, and reads its promo line and card fee", async () => {
    let body: Record<string, unknown> | undefined
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body))
      return Response.json({ ok: true, totals: { currency: 'USD', total: 97.5, goods: 100, discounts: [{ kind: 'promo', amount: 5, name: 'SAVE5' }], cardFee: 2.5 } })
    }) as unknown as typeof fetch
    const answer = await quoteOrder([{ ref: 'bpc-157-5mg', qty: 2 }], form, 'en', fetchFn, { accessToken: 'aaa.bbb.ccc', promoCode: 'SAVE5' })
    expect(body).toMatchObject({ promoCode: 'SAVE5' })
    expect(answer).toEqual({ totals: { currency: 'USD', total: 97.5, goods: 100, discounts: [{ kind: 'promo', amount: 5, name: 'SAVE5' }], cardFee: 2.5 } })
  })

  it("reads what the store said about the promo code: refused with its message, or the deal saved more", async () => {
    const answer = (promo: unknown) => (async () => Response.json({ ok: true, totals: { currency: 'USD', total: 180 }, promo })) as unknown as typeof fetch
    const ask = (promo: unknown) => quoteOrder([{ ref: 'a', qty: 1 }], form, 'en', answer(promo), { accessToken: 't', promoCode: 'NOPE10' })
    const totals = { currency: 'USD', total: 180 }
    expect(await ask({ status: 'refused', message: ' Código promocional inválido. ' })).toEqual({ totals, promo: { status: 'refused', message: 'Código promocional inválido.' } })
    expect(await ask({ status: 'refused' })).toEqual({ totals, promo: { status: 'refused' } })
    expect(await ask({ status: 'deal-better', deal: 'Deal of the Week' })).toEqual({ totals, promo: { status: 'deal-better', deal: 'Deal of the Week' } })
    expect(await ask({ status: 'something-else' })).toEqual({ totals: { currency: 'USD', total: 180 } })
    expect(await ask(undefined)).toEqual({ totals: { currency: 'USD', total: 180 } })
  })

  it("gives the store's message when it won't take the order", async () => {
    const refused = (async () => Response.json({ ok: false, error: 'refused', message: ' Add 2 more vials or another product. ' }, { status: 422 })) as unknown as typeof fetch
    expect(await quoteOrder([{ ref: 'a', qty: 1 }], form, 'en', refused, { accessToken: 't' })).toEqual({ refused: 'Add 2 more vials or another product.' })
    expect(await quoteCart([{ ref: 'a', qty: 1 }], 'en', refused, 't')).toEqual({ refused: 'Add 2 more vials or another product.' })
  })

  it('gives nothing without a sign-in, a quote or a reason, or a connection', async () => {
    const never = (async () => {
      throw new Error('should not be asked')
    }) as unknown as typeof fetch
    expect(await quoteOrder([{ ref: 'a', qty: 1 }], form, 'en', never, {})).toBeNull()
    const noQuote = (async () => Response.json({ ok: false, error: 'refused', reason: 'upd-quote-500' }, { status: 422 })) as unknown as typeof fetch
    expect(await quoteOrder([{ ref: 'a', qty: 1 }], form, 'en', noQuote, { accessToken: 't' })).toBeNull()
    const offline = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    expect(await quoteOrder([{ ref: 'a', qty: 1 }], form, 'en', offline, { accessToken: 't' })).toBeNull()
  })
})

describe('the in-app payment and the balance', () => {
  it('shows only ChargX\'s own form inside the app', () => {
    expect(embeddableUrl('https://dashboard.chargx.io/payment-form/01X?external_order_id=USP-1')).toBe('https://dashboard.chargx.io/payment-form/01X?external_order_id=USP-1')
    expect(embeddableUrl('http://dashboard.chargx.io/payment-form/01X')).toBeUndefined()
    expect(embeddableUrl('https://chargx.io.evil.example/x')).toBeUndefined()
    expect(embeddableUrl('https://catalog.peptidescostarica.net/pay-card/1')).toBeUndefined()
    expect(readOrderResponse(200, { ok: true, orderNumber: 'USP-1', embedUrl: 'https://evil.example/x' })).toEqual({ kind: 'placed', orderNumber: 'USP-1' })
    expect(readOrderResponse(200, { ok: true, orderNumber: 'USP-1', embedUrl: 'https://dashboard.chargx.io/payment-form/1' })).toMatchObject({ embedUrl: 'https://dashboard.chargx.io/payment-form/1' })
  })

  it('sends the consent ticked, redeem only with a sign-in, and the ID number cleaned', async () => {
    const sent: Record<string, unknown>[] = []
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      return Response.json({ ok: true, orderNumber: 'USP-1' })
    }) as unknown as typeof fetch
    const form: CheckoutForm = { ...emptyCheckoutForm('upd'), name: 'Jane', phone: '4055550134', email: 'j@example.com', line1: '1 Main', city: 'Austin', region: 'TX', postalCode: '78701', researchUseAck: true, smsConsent: true }
    await placeOrder([{ ref: 'bpc', qty: 1 }], form, 'en', fetchFn, { redeem: { creditUsd: 5 }, accessToken: 'aaa.bbb.ccc' })
    await placeOrder([{ ref: 'bpc', qty: 1 }], { ...form, smsConsent: false, idNumber: '1-2345 6789' }, 'en', fetchFn, { redeem: { creditUsd: 5 } })
    expect(sent[0]).toMatchObject({ redeem: { creditUsd: 5 }, consent: { marketing: false, sms: true, call: false } })
    expect(sent[0]).not.toHaveProperty('idNumber')
    expect(sent[1]).not.toHaveProperty('redeem')
    expect(sent[1]).toMatchObject({ idNumber: '123456789', consent: { marketing: false, sms: false, call: false } })
  })

  it('keeps every order placed on this phone, newest first, and marks one paid in the list', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) })
    const order = (n: number): PlacedOrder => ({ orderNumber: `USP-${n}`, placedAt: `2026-11-${String(n).padStart(2, '0')}T12:00:00Z`, paymentMethod: 'card', paymentUrl: 'https://pay.chargx.io/c/1' })
    savePlacedOrder(order(1))
    savePlacedOrder(order(2))
    expect(loadOrderHistory().map((o) => o.orderNumber)).toEqual(['USP-2', 'USP-1'])
    markOrderPaid('USP-1')
    expect(loadOrderHistory().find((o) => o.orderNumber === 'USP-1')?.paid).toBe(true)
    // The last order stays the newer one.
    expect(loadPlacedOrder()?.orderNumber).toBe('USP-2')
    for (let n = 3; n <= MAX_KEPT_ORDERS + 5; n++) savePlacedOrder({ ...order(n), placedAt: new Date(Date.UTC(2026, 10, 1) + n * 3600_000).toISOString() })
    expect(loadOrderHistory()).toHaveLength(MAX_KEPT_ORDERS)
  })

  it('never remembers the consent boxes with the customer\'s details', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) })
    saveCustomer({ ...emptyCheckoutForm('upd'), name: 'Jane Doe', phone: '(405) 555-0134', email: 'j@example.com', line1: '12 Main St', city: 'Austin', region: 'TX', postalCode: '78701', researchUseAck: true, marketingConsent: true, smsConsent: true, callConsent: true })
    expect(data.get('shop-customer-v1')).not.toMatch(/Consent|researchUseAck/)
    vi.unstubAllGlobals()
  })
})

describe('readLines', () => {
  it('keeps whole quantities of 1-100 of a named product, once each', () => {
    expect(
      readLines([
        { ref: 'bpc', qty: 2 },
        { ref: 'bpc', qty: 5 },
        { ref: 'tb', qty: 0 },
        { ref: 'tb', qty: 101 },
        { ref: 'ghk', qty: 1.5 },
        { ref: '', qty: 1 },
        { ref: 7, qty: 1 },
        null,
        { ref: 'ok', qty: 100 },
      ]),
    ).toEqual([
      { ref: 'bpc', qty: 2 },
      { ref: 'ok', qty: 100 },
    ])
    expect(readLines('nope')).toEqual([])
  })
})

describe('the last order and the customer, kept on the phone', () => {
  afterEach(() => vi.unstubAllGlobals())

  const placed = { orderNumber: 'USP-1', placedAt: '2026-10-20T15:00:00.000Z', paymentMethod: 'card' as const }

  it('remembers that a payment was sent, on the last order and in the list', () => {
    stubStorage()
    savePlacedOrder(placed)
    expect(paymentSentFor('USP-1')).toBe(false)
    markPaymentSent('USP-1')
    expect(paymentSentFor('USP-1')).toBe(true)
    expect(loadPlacedOrder()?.paymentSent).toBe(true)
    expect(paymentSentFor('USP-2')).toBe(false)
  })

  it('keeps what was ordered, and reads an order from before that was kept as having no lines', () => {
    const data = stubStorage()
    savePlacedOrder({ ...placed, lines: [{ ref: 'bpc', qty: 5 }, { ref: 'ghk', qty: 2 }] })
    expect(loadPlacedOrder()?.lines).toEqual([{ ref: 'bpc', qty: 5 }, { ref: 'ghk', qty: 2 }])
    data.set('shop-last-order-v1', JSON.stringify(placed))
    expect(loadPlacedOrder()).toEqual({ ...placed, paid: false, paymentUrl: undefined, totals: undefined })
    data.set('shop-last-order-v1', JSON.stringify({ ...placed, lines: [{ ref: 'x', qty: 0 }] }))
    expect(loadPlacedOrder()?.lines).toBeUndefined()
  })

  it("offers as Your usual only the signed-in customer's own latest order with lines", () => {
    stubStorage()
    savePlacedOrder({ ...placed, orderNumber: 'USP-OLD', lines: [{ ref: 'bpc', qty: 5 }] })
    savePlacedOrder({ ...placed, orderNumber: 'USP-A', placedAt: '2026-10-21T15:00:00.000Z', account: 'a@example.com', lines: [{ ref: 'ghk', qty: 1 }] })
    savePlacedOrder({ ...placed, orderNumber: 'USP-B', placedAt: '2026-10-22T15:00:00.000Z', account: 'b@example.com', lines: [{ ref: 'bpc', qty: 2 }] })
    expect(usualOrderFor(' A@Example.com ')?.orderNumber).toBe('USP-A')
    expect(usualOrderFor('new@example.com')).toBeNull()
    expect(usualOrderFor(undefined)).toBeNull()
    expect(loadOrderHistoryFor('b@example.com').map((o) => o.orderNumber)).toEqual(['USP-B'])
    expect(loadOrderHistoryFor(null)).toEqual([])
  })

  const jane: CheckoutForm = { ...emptyCheckoutForm('upd'), name: 'Jane Doe', phone: '(405) 555-0134', email: 'j@example.com', line1: '12 Main St', city: 'Austin', region: 'TX', postalCode: '78701', researchUseAck: true }

  it('remembers the details but never the research-use confirmation', () => {
    const data = stubStorage()
    saveCustomer(jane)
    expect(data.get('shop-customer-v1')).not.toMatch(/researchUseAck/)
    expect(loadSavedCustomer('upd')).toMatchObject({ name: 'Jane Doe', line1: '12 Main St', paymentMethod: 'card' })
    expect(loadSavedCustomer('upd')).not.toHaveProperty('researchUseAck')
  })

  it('ignores details that would no longer pass the form, and forgets on request', () => {
    const data = stubStorage()
    saveCustomer({ ...jane, postalCode: 'abc' })
    expect(loadSavedCustomer('upd')).toBeNull()
    data.set('shop-customer-v1', '{not json')
    expect(loadSavedCustomer('upd')).toBeNull()
    saveCustomer(jane)
    expect(loadSavedCustomer('upd')).not.toBeNull()
    forgetSavedCustomer()
    expect(loadSavedCustomer('upd')).toBeNull()
  })

  it('checks saved details against the store they are loaded for', () => {
    stubStorage()
    saveCustomer({ ...jane, phone: '4055550134' })
    // PCR needs the number in international form, so a US-style number isn't enough there.
    expect(loadSavedCustomer('pcr')).toBeNull()
  })
})

describe('paymentLinkFresh', () => {
  const placedAt = '2026-12-01T15:00:00.000Z'
  const at = (minutes: number) => Date.parse(placedAt) + minutes * 60_000

  it("offers UPD's live card link for 30 minutes, as UPD's token lasts", () => {
    const order = { placedAt, paymentUrl: 'https://usapeptidedepot.com/pay' }
    expect(paymentLinkFresh(order, 'upd', 'production', at(29))).toBe(true)
    expect(paymentLinkFresh(order, 'upd', 'production', at(30))).toBe(false)
    expect(paymentLinkFresh({ ...order, placedAt: 'not a date' }, 'upd', 'production', at(1))).toBe(false)
  })

  it("follows PCR's lifetimes: card 30 minutes, SINPE or bank 7 days", () => {
    const card = { placedAt, paymentMethod: 'card' as const, paymentUrl: 'https://catalog.peptidescostarica.net/pay-card' }
    expect(paymentLinkFresh(card, 'pcr', 'staging', at(29))).toBe(true)
    expect(paymentLinkFresh(card, 'pcr', 'staging', at(31))).toBe(false)
    const sinpe = { placedAt, paymentMethod: 'sinpe' as const, paymentUrl: 'https://catalog.peptidescostarica.net/pay-bank' }
    expect(paymentLinkFresh(sinpe, 'pcr', 'production', at(6 * 24 * 60))).toBe(true)
    expect(paymentLinkFresh(sinpe, 'pcr', 'production', at(7 * 24 * 60))).toBe(false)
  })

  it('sets no limit where none was stated (UPD staging), and never offers a missing link', () => {
    expect(paymentLinkFresh({ placedAt, embedUrl: 'https://chargx.io/form' }, 'upd', 'staging', at(600))).toBe(true)
    expect(paymentLinkFresh({ placedAt }, 'pcr', 'staging', at(1))).toBe(false)
  })
})

describe('arriveByDate', () => {
  it('counts calendar days from the order date, across a month end', () => {
    expect(arriveByDate(new Date(2026, 9, 29, 18, 30), 3)).toEqual(new Date(2026, 10, 1))
    expect(arriveByDate(new Date(2026, 9, 20), 2)).toEqual(new Date(2026, 9, 22))
  })
})

describe('quoteCart', () => {
  it("asks for the cart's total with only the items and the language, signed in", async () => {
    let call: { body: Record<string, unknown>; headers: Record<string, string> } | undefined
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      call = { body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> }
      return Response.json({ ok: true, totals: { currency: 'USD', total: 310, shipping: 0 } })
    }) as unknown as typeof fetch
    expect(await quoteCart([{ ref: 'glptz-10-mg', qty: 2 }], 'es-CR', fetchFn, 'aaa.bbb.ccc')).toEqual({ totals: { currency: 'USD', total: 310, shipping: 0 } })
    expect(call?.body).toEqual({ cart: true, items: [{ ref: 'glptz-10-mg', qty: 2 }], language: 'es' })
    expect(call?.headers.Authorization).toBe('Bearer aaa.bbb.ccc')
  })

  it('gives nothing without a sign-in', async () => {
    const never = (async () => {
      throw new Error('should not be asked')
    }) as unknown as typeof fetch
    expect(await quoteCart([{ ref: 'a', qty: 1 }], 'en', never, null)).toBeNull()
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FetchLike } from './catalogue.ts'
import { handleOrderRequest, handleQuoteRequest, parseCheckoutRequest } from './checkout.ts'
import { buildPcrOrderBody, newPcrOrderNumber, pcrTotals, placePcrOrder, quotePcrOrder, RESEARCH_ACK_VERSION } from './pcrOrders.ts'

// Trimmed from PCR's real product list (November 2026): GLPTZ in seven sizes ($155 for 10 mg), BAC Water in two.
const products: unknown = JSON.parse(readFileSync(new URL('./fixtures/pcr-products.json', import.meta.url), 'utf8'))
const PRODUCTS = 'https://peptidescostarica.net/api/products/'
const ORDERS = 'https://catalog.peptidescostarica.net/api/orders/create'
const TOKEN = 'aaa.bbb.ccc'

const input = (over: Record<string, unknown> = {}) => ({
  items: [
    { ref: 'glptz-10-mg', qty: 2 },
    { ref: 'bac-water-3-ml', qty: 1 },
  ],
  customer: {
    name: 'María Rodríguez',
    phone: '+506 8888 7777',
    email: 'maria@example.com',
    address: { line1: 'Barrio Escalante, Casa 14', city: 'San José', region: 'San José' },
  },
  idNumber: '1 2345 6789',
  paymentMethod: 'card',
  language: 'es',
  researchUseAck: true,
  ...over,
})

const request = (over: Record<string, unknown> = {}) => {
  const parsed = parseCheckoutRequest(input(over), 'pcr')
  if (!parsed.ok) throw new Error(`setup: ${parsed.field}`)
  return parsed.request
}

const QUOTE = { totalUsd: 300, totalCrc: 133230, shippingUsd: 5, shippingCrc: 2221, exchangeRate: 444.1, pricing: { totalUsd: 330, totalCrc: 146553 }, rewards: { creditUsd: 30 } }

type Reply = (body: Record<string, unknown>) => Response

/** A fake PCR: its product list, then each order request answered in turn by `replies`. Records every call. */
function pcr(...replies: Reply[]) {
  const calls: { url: string; body?: Record<string, unknown>; headers?: Record<string, string> }[] = []
  let n = 0
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, body: init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined, headers: init?.headers })
    if (url === PRODUCTS) return Response.json(products)
    if (url !== ORDERS) throw new Error(`unexpected request to ${url}`)
    const reply = replies[n++]
    if (!reply) throw new Error('no reply left')
    return reply(JSON.parse(init?.body ?? '{}') as Record<string, unknown>)
  }
  return { fetchFn, calls, orders: () => calls.filter((c) => c.url === ORDERS) }
}

const quote: Reply = () => Response.json(QUOTE)
const placed =
  (extra: Record<string, unknown> = { paymentToken: 'pay-tok-123' }): Reply =>
  (body) =>
    Response.json({ ok: true, orderNumber: (body.order as { order_number: string }).order_number, totalUsd: 300, totalCrc: 133230, rewards: { creditUsd: 30 }, ...extra })

describe('the PCR order body', () => {
  it('is the shape PCR documents: channel app, the quote flag, the invite code, redeem, and the order', () => {
    const body = buildPcrOrderBody(request({ redeem: { creditUsd: 10, rewards: ['free_delivery'] }, ref: 'ABCD2345' }), [{ product: 'GLPTZ 10 mg', qty: 2, price: 155 }], 'APP-TEST123', null)
    expect(body).toEqual({
      channel: 'app',
      dryRun: true,
      referralCode: 'ABCD2345',
      redeem: { points: 0, creditUsd: 10, rewards: ['free_delivery'] },
      order: {
        order_number: 'APP-TEST123',
        customer_name: 'María Rodríguez',
        customer_email: 'maria@example.com',
        customer_phone: '+506 8888 7777',
        customer_id_number: '123456789',
        shipping_address: 'Barrio Escalante, Casa 14, San José, San José',
        payment_method: 'card',
        currency: 'USD',
        items: [{ product: 'GLPTZ 10 mg', qty: 2, price: 155 }],
        total_usd: 0,
        total_crc: 0,
        research_ack: { accepted: true, version: RESEARCH_ACK_VERSION },
        lang: 'es',
      },
    })
    // The real order: no dryRun, the quote's pricing totals.
    const real = buildPcrOrderBody(request(), [], 'APP-TEST123', { totalUsd: 330, totalCrc: 146553 })
    expect(real).not.toHaveProperty('dryRun')
    expect(real.order).toMatchObject({ total_usd: 330, total_crc: 146553 })
  })

  it('gives order numbers in the app format, new each time', () => {
    const a = newPcrOrderNumber()
    expect(a).toMatch(/^APP-[A-Z0-9]{16}$/)
    expect(newPcrOrderNumber()).not.toBe(a)
  })
})

describe('placePcrOrder', () => {
  it("places only the customer's products, with PCR's exact names; never the quote's gift line", async () => {
    const quotedItems = [
      { product: 'GLPTZ 10mg', qty: 2, price: 155 },
      { product: 'BAC Water 3ml', qty: 1, price: 10 },
      { product: 'Agua Bacteriostática 3ml (Regalo)', qty: 1, price: 0 },
    ]
    const named: Reply = () => Response.json({ ...QUOTE, pricing: { ...QUOTE.pricing, items: quotedItems } })
    const net = pcr(named, named, placed())
    expect((await placePcrOrder(net.fetchFn, request(), TOKEN)).kind).toBe('placed')
    const exactItems = [
      { product: 'GLPTZ 10mg', qty: 2, price: 155 },
      { product: 'BAC Water 3ml', qty: 1, price: expect.any(Number) },
    ]
    // Quoted again with PCR's names, then placed with them.
    expect(net.orders()[1]!.body!.dryRun).toBe(true)
    expect((net.orders()[1]!.body!.order as { items: unknown }).items).toEqual(exactItems)
    expect((net.orders()[2]!.body!.order as { items: unknown }).items).toEqual(exactItems)
  })

  it("places with the total of a quote made with PCR's exact names, which is the one its deals apply to", async () => {
    // As PCR answered on 17 December 2026: the Deal of the Week's $20 off at $200 only for the exact name.
    const deal: Reply = (body) => {
      const items = (body.order as { items: { product: string; qty: number }[] }).items
      const exact = items.every((i) => i.product === 'GLPTZ 10mg' || i.product === 'BAC Water 3ml')
      const pricing = exact ? { totalUsd: 300, totalCrc: 132708, promoDiscount: 20 } : { totalUsd: 320, totalCrc: 141555 }
      const named = [
        { product: 'GLPTZ 10mg', qty: 2, price: 155 },
        { product: 'BAC Water 3ml', qty: 1, price: 10 },
      ]
      if (!body.dryRun && (body.order as { total_usd: number }).total_usd !== pricing.totalUsd) {
        return Response.json({ error: 'Los precios cambiaron.', errorCode: 'price_changed', pricing }, { status: 409 })
      }
      return body.dryRun ? Response.json({ ...QUOTE, totalUsd: pricing.totalUsd, pricing: { ...pricing, items: named } }) : placed()(body)
    }
    const net = pcr(deal, deal, deal)
    expect((await placePcrOrder(net.fetchFn, request(), TOKEN)).kind).toBe('placed')
    expect(net.orders()).toHaveLength(3)
    expect(net.orders()[2]!.body!.order).toMatchObject({ total_usd: 300, total_crc: 132708 })
  })

  it("quotes, then places with the quote's pricing, and hands back PCR's card page", async () => {
    const net = pcr(quote, placed())
    const result = await placePcrOrder(net.fetchFn, request(), TOKEN)
    const [q, o] = net.orders()
    // Names and shelf prices from PCR's own list, never from the app.
    expect((q!.body!.order as { items: unknown }).items).toEqual([
      { product: 'GLPTZ 10 mg', qty: 2, price: 155 },
      { product: 'BAC Water 3 ml', qty: 1, price: expect.any(Number) },
    ])
    expect(q!.body!.dryRun).toBe(true)
    expect(o!.body).not.toHaveProperty('dryRun')
    expect(o!.body!.order).toMatchObject({ total_usd: 330, total_crc: 146553 })
    // One order number for the quote and the order.
    expect((o!.body!.order as { order_number: string }).order_number).toBe((q!.body!.order as { order_number: string }).order_number)
    expect(q!.headers?.Authorization).toBe(`Bearer ${TOKEN}`)
    const number = (o!.body!.order as { order_number: string }).order_number
    expect(result).toEqual({
      kind: 'placed',
      orderNumber: number,
      totals: { currency: 'USD', total: 300, shipping: 5, discount: 30, rewards: { creditUsd: 30 } },
      paymentUrl: `https://catalog.peptidescostarica.net/pay-card?order=${number}&token=pay-tok-123&lang=es`,
    })
  })

  it("opens PCR's bank page for SINPE or a transfer, and no page for WhatsApp", async () => {
    const sinpe = await placePcrOrder(pcr(quote, placed({ bankPaymentToken: 'bank-tok-456' })).fetchFn, request({ paymentMethod: 'sinpe' }), TOKEN)
    expect(sinpe.kind === 'placed' && sinpe.paymentUrl).toBe('https://catalog.peptidescostarica.net/pay-bank?lang=es#bank-tok-456')
    const whatsapp = await placePcrOrder(pcr(quote, placed({})).fetchFn, request({ paymentMethod: 'whatsapp' }), TOKEN)
    expect(whatsapp.kind === 'placed' && whatsapp.paymentUrl).toBeUndefined()
  })

  it('quotes afresh once when the exchange rate moved in between, and places with the new totals', async () => {
    const changed: Reply = () => Response.json({ error: 'price_changed', pricing: { totalUsd: 330, totalCrc: 146553 } }, { status: 409 })
    const newRate: Reply = () => Response.json({ ...QUOTE, pricing: { totalUsd: 330, totalCrc: 147000 } })
    const net = pcr(quote, changed, newRate, placed())
    expect((await placePcrOrder(net.fetchFn, request(), TOKEN)).kind).toBe('placed')
    const [, , requote, order] = net.orders()
    expect(requote!.body!.dryRun).toBe(true)
    expect(order!.body).not.toHaveProperty('dryRun')
    expect(order!.body!.order).toMatchObject({ total_usd: 330, total_crc: 147000 })
    // One order number throughout.
    expect((order!.body!.order as { order_number: string }).order_number).toBe((net.orders()[0]!.body!.order as { order_number: string }).order_number)
    // Twice in a row: refused, with nothing left half-done.
    const twice = await placePcrOrder(pcr(quote, changed, newRate, changed).fetchFn, request(), TOKEN)
    expect(twice.kind).toBe('refused')
    // Says what was sent against what PCR wanted (names, quantities, prices only).
    expect(twice.kind === 'refused' && twice.reason).toBe(
      'pcr-price_changed (try 2; sent 330/147000 [GLPTZ 10 mgx2@155, BAC Water 3 mlx1@10]; pcr 330/146553 [none]; keys: error,pricing,pricing.totalUsd,pricing.totalCrc; pricing.totalUsd=330,pricing.totalCrc=146553)',
    )
  })

  it("quotes afresh when PCR's 409 says it in a sentence instead of the price_changed code (17 December 2026)", async () => {
    const sentence: Reply = () =>
      Response.json({ error: 'Los precios cambiaron mientras el carrito estaba abierto. Revise el nuevo total.', expectedTotalUsd: 180 }, { status: 409 })
    const net = pcr(quote, sentence, quote, placed())
    expect((await placePcrOrder(net.fetchFn, request(), TOKEN)).kind).toBe('placed')
    expect(net.orders()[2]!.body!.dryRun).toBe(true)
    // Twice: PCR's sentence for the customer, and the figures in the reason.
    const twice = await placePcrOrder(pcr(quote, sentence, quote, sentence).fetchFn, request(), TOKEN)
    expect(twice).toEqual({
      kind: 'refused',
      message: 'Los precios cambiaron mientras el carrito estaba abierto. Revise el nuevo total.',
      reason: 'pcr-price_changed (try 2; sent 330/146553 [GLPTZ 10 mgx2@155, BAC Water 3 mlx1@10]; pcr no totals [none]; keys: error,expectedTotalUsd; expectedTotalUsd=180)',
    })
    // A redeem refusal at the order step is still passed on at once, without quoting again.
    const redeem: Reply = () => Response.json({ error: 'redeem_changed', message: 'Tu saldo cambió.' }, { status: 409 })
    const redeemNet = pcr(quote, redeem)
    expect(await placePcrOrder(redeemNet.fetchFn, request(), TOKEN)).toEqual({ kind: 'refused', message: 'Tu saldo cambió.', reason: 'pcr-order-409-redeem_changed', status: 409 })
    expect(redeemNet.orders()).toHaveLength(2)
    // The same with the code in `errorCode` and a sentence in `error`, as PCR now answers.
    const redeemSentence: Reply = () => Response.json({ error: 'Tu saldo cambió.', errorCode: 'redeem_changed' }, { status: 409 })
    const sentenceNet = pcr(quote, redeemSentence)
    expect(await placePcrOrder(sentenceNet.fetchFn, request(), TOKEN)).toEqual({ kind: 'refused', message: 'Tu saldo cambió.', reason: 'pcr-order-409-redeem_changed', status: 409 })
    expect(sentenceNet.orders()).toHaveLength(2)
  })

  it("passes PCR's refusals on with its message, and a refused token as a sign-in problem", async () => {
    const refused: Reply = () => Response.json({ error: 'redeem_refused', message: 'No tenés suficientes puntos.' }, { status: 409 })
    expect(await placePcrOrder(pcr(refused).fetchFn, request(), TOKEN)).toEqual({ kind: 'refused', message: 'No tenés suficientes puntos.', reason: 'pcr-quote-409-redeem_refused', status: 409 })
    const fields: Reply = () => Response.json({ error: 'bad_request', fields: { items: 'Producto desconocido.' } }, { status: 400 })
    expect(await placePcrOrder(pcr(fields).fetchFn, request(), TOKEN)).toEqual({ kind: 'refused', message: 'Producto desconocido.', field: 'items', reason: 'pcr-quote-400-bad_request (sent [GLPTZ 10 mgx2, BAC Water 3 mlx1])', status: 400 })
    // Refused at the real order (the quote passed): says so, with PCR's names as sent.
    const named: Reply = () => Response.json({ ...QUOTE, pricing: { ...QUOTE.pricing, items: [{ product: 'GLPTZ 10mg', qty: 2, price: 155 }] } })
    const atOrder = await placePcrOrder(pcr(named, named, fields).fetchFn, request(), TOKEN)
    expect(atOrder.kind === 'refused' && atOrder.reason).toBe('pcr-order-400-bad_request (sent [GLPTZ 10mgx2, BAC Water 3 mlx1])')
    const unauthorized: Reply = () => Response.json({ error: 'sign_in_required' }, { status: 401 })
    expect(await placePcrOrder(pcr(quote, unauthorized).fetchFn, request(), TOKEN)).toEqual({ kind: 'unauthorized' })
  })

  it('never sends an order for a product it cannot find on PCR\'s list', async () => {
    const net = pcr()
    expect(await placePcrOrder(net.fetchFn, request({ items: [{ ref: 'not-on-the-list', qty: 1 }] }), TOKEN)).toEqual({ kind: 'refused', field: 'items' })
    expect(net.orders()).toHaveLength(0)
  })

  it('treats a failed quote as no order, and a failed order as unconfirmed', async () => {
    const down: Reply = () => {
      throw new DOMException('timed out', 'TimeoutError')
    }
    expect(await placePcrOrder(pcr(down).fetchFn, request(), TOKEN)).toEqual({ kind: 'refused' })
    expect(await placePcrOrder(pcr(quote, down).fetchFn, request(), TOKEN)).toEqual({ kind: 'unconfirmed', reason: 'pcr-timeout' })
    const broken: Reply = () => new Response('oops', { status: 500 })
    const brokenResult = await placePcrOrder(pcr(quote, broken).fetchFn, request(), TOKEN)
    expect(brokenResult).toMatchObject({ kind: 'unconfirmed' })
    expect(brokenResult.kind === 'unconfirmed' && brokenResult.reason).toMatch(/^pcr-500 \(no JSON body; sent \[.+\]\)$/)
    const crashed: Reply = () => Response.json({ error: 'insert_failed', message: 'product not found: X' }, { status: 500 })
    const crashedResult = await placePcrOrder(pcr(quote, crashed).fetchFn, request(), TOKEN)
    expect(crashedResult.kind === 'unconfirmed' && crashedResult.reason).toMatch(/^pcr-500 \(pcr said: insert_failed \| product not found: X; sent \[/)
    const elsewhere: Reply = () => Response.json({ ok: true, order: { order_number: 'APP-1' } })
    expect(await placePcrOrder(pcr(quote, elsewhere).fetchFn, request(), TOKEN)).toEqual({ kind: 'unconfirmed', reason: 'pcr-no-order-number (keys: ok,order)' })
  })
})

describe('handleOrderRequest for Peptides CR', () => {
  const SITE = 'https://app.example.com'
  const post = (body: unknown) =>
    new Request(`${SITE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    })

  it('answers the app with the order, its totals and the pay page; waits for payment only with a webhook', async () => {
    const res = await handleOrderRequest(post(input()), 'pcr', {}, 'production', pcr(quote, placed()).fetchFn)
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).toMatchObject({ ok: true, totals: { currency: 'USD', total: 300 } })
    expect(String(body.paymentUrl)).toMatch(/^https:\/\/catalog\.peptidescostarica\.net\/pay-card\?order=APP-/)
    expect(body).not.toHaveProperty('paymentTracked')
    const tracked = await handleOrderRequest(post(input()), 'pcr', { CHARGX_WEBHOOK_SECRET: 'whsec-test' }, 'production', pcr(quote, placed()).fetchFn)
    expect(((await tracked.json()) as Record<string, unknown>).paymentTracked).toBe(true)
  })

  it('maps refusals and a lost order for the app', async () => {
    const refused: Reply = () => Response.json({ error: 'redeem_changed', message: 'Tu saldo cambió.' }, { status: 409 })
    const r = await handleOrderRequest(post(input()), 'pcr', {}, 'staging', pcr(refused).fetchFn)
    expect(r.status).toBe(422)
    expect(await r.json()).toEqual({ ok: false, error: 'refused', message: 'Tu saldo cambió.', reason: 'pcr-quote-409-redeem_changed' })
    const unknown = await handleOrderRequest(post(input({ items: [{ ref: 'not-on-the-list', qty: 1 }] })), 'pcr', {}, 'staging', pcr().fetchFn)
    expect(await unknown.json()).toEqual({ ok: false, error: 'invalid', field: 'items' })
    const lost: Reply = () => {
      throw new DOMException('timed out', 'TimeoutError')
    }
    expect(await (await handleOrderRequest(post(input()), 'pcr', {}, 'staging', pcr(quote, lost).fetchFn)).json()).toEqual({ ok: false, error: 'unconfirmed', reason: 'pcr-timeout' })
  })
})

// PCR's quote for 2 × GHK-CU 100mg during the Deal of the Week, as it answered on 17 December 2026 (trimmed).
const DEAL_QUOTE = {
  totalUsd: 180,
  shippingUsd: 0,
  pricing: {
    subtotal: 200,
    volumeDiscountPct: 0,
    volumeDiscountAmount: 0,
    promoDiscount: 20,
    dealOffer: 'spend',
    promoApplied: false,
    businessSavings: 0,
    shipping: 0,
    total: 180,
    totalUsd: 180,
    totalCrc: 79625,
  },
}
const DEAL = { en: 'Deal of the Week', es: 'Oferta de la semana' }

describe('pcrTotals', () => {
  it("names the deal's discount in the order's language, between the products and the total", () => {
    expect(pcrTotals(DEAL_QUOTE, DEAL, 'es')).toEqual({
      currency: 'USD',
      total: 180,
      shipping: 0,
      goods: 200,
      discounts: [{ kind: 'deal', amount: 20, name: 'Oferta de la semana' }],
    })
    expect(pcrTotals(DEAL_QUOTE, DEAL, 'en')?.discounts).toEqual([{ kind: 'deal', amount: 20, name: 'Deal of the Week' }])
    // No deal name in the list: still a deal, named by the app.
    expect(pcrTotals(DEAL_QUOTE, undefined, 'en')?.discounts).toEqual([{ kind: 'deal', amount: 20 }])
  })

  it('shows the volume discount with its percentage, and points and credit as the rest', () => {
    const volume = {
      totalUsd: 395,
      shippingUsd: 0,
      rewards: { creditUsd: 30 },
      pricing: { subtotal: 500, volumeDiscountPct: 15, volumeDiscountAmount: 75, promoDiscount: 0, dealOffer: null, shipping: 0, total: 425, totalUsd: 425 },
    }
    expect(pcrTotals(volume, DEAL, 'en')).toEqual({
      currency: 'USD',
      total: 395,
      shipping: 0,
      discount: 30,
      rewards: { creditUsd: 30 },
      goods: 500,
      discounts: [{ kind: 'volume', amount: 75, percent: 15 }],
    })
  })

  it("leaves the lines out when they don't add up to PCR's total, rather than show them wrong", () => {
    const odd = { ...DEAL_QUOTE, totalUsd: 170, pricing: { ...DEAL_QUOTE.pricing, total: 170, totalUsd: 170 } }
    expect(pcrTotals(odd, DEAL, 'en')).toEqual({ currency: 'USD', total: 170, shipping: 0 })
    expect(pcrTotals({}, DEAL, 'en')).toBeUndefined()
  })
})

describe('quoting a PCR order before it is placed', () => {
  const dealQuote: Reply = () => Response.json(DEAL_QUOTE)

  it('answers with the totals of a dry run and never places the order', async () => {
    const net = pcr(dealQuote)
    expect(await quotePcrOrder(net.fetchFn, request(), TOKEN)).toEqual({
      kind: 'quoted',
      totals: { currency: 'USD', total: 180, shipping: 0, goods: 200, discounts: [{ kind: 'deal', amount: 20 }] },
    })
    expect(net.orders().every((o) => o.body!.dryRun === true)).toBe(true)
  })

  it('has its own endpoint: no research box needed yet, and a sign-in needed', async () => {
    const SITE = 'https://app.example.com'
    const post = (body: unknown, auth = true) =>
      new Request(`${SITE}/api/orders/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: SITE, ...(auth ? { Authorization: `Bearer ${TOKEN}` } : {}) },
        body: JSON.stringify(body),
      })
    const net = pcr(dealQuote)
    const res = await handleQuoteRequest(post(input({ researchUseAck: false })), 'pcr', {}, 'production', net.fetchFn)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, totals: { total: 180, discounts: [{ kind: 'deal', amount: 20 }] } })
    expect(net.orders()).toHaveLength(1)
    expect(net.orders()[0]!.body!.dryRun).toBe(true)
    expect((await handleQuoteRequest(post(input(), false), 'pcr', {}, 'production', pcr().fetchFn)).status).toBe(401)
    // From another site: refused before anything is asked.
    const elsewhere = new Request(`${SITE}/api/orders/quote`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' })
    expect((await handleQuoteRequest(elsewhere, 'pcr', {}, 'production', pcr().fetchFn)).status).toBe(403)
  })

  it("puts the deal's line on the placed order too", async () => {
    const result = await placePcrOrder(pcr(dealQuote, placed({ totalUsd: 180, rewards: undefined })).fetchFn, request(), TOKEN)
    expect(result.kind === 'placed' && result.totals).toEqual({ currency: 'USD', total: 180, shipping: 0, goods: 200, discounts: [{ kind: 'deal', amount: 20 }] })
  })
})

describe('the cart quote and the promo code (18 December 2026)', () => {
  const SITE = 'https://app.example.com'
  const post = (body: unknown) =>
    new Request(`${SITE}/api/orders/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    })
  const cart = { cart: true, items: [{ ref: 'glptz-10-mg', qty: 2 }], language: 'es' }

  it("quotes the cart alone with only what PCR's developer listed: channel, dryRun and the items", async () => {
    const net = pcr(() => Response.json({ ...QUOTE, totalUsd: 310 }))
    const res = await handleQuoteRequest(post(cart), 'pcr', {}, 'production', net.fetchFn)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, totals: { total: 310 } })
    expect(net.orders()).toHaveLength(1)
    expect(net.orders()[0]!.body).toEqual({ channel: 'app', dryRun: true, order: { items: [{ product: 'GLPTZ 10 mg', qty: 2, price: 155 }] } })
  })

  it('adds the payment method, promo code and redeem to a cart quote when chosen, and refuses a cart quote on UPD', async () => {
    const net = pcr(() => Response.json(QUOTE))
    await handleQuoteRequest(post({ ...cart, paymentMethod: 'sinpe', promoCode: 'SAVE10', redeem: { creditUsd: 10 } }), 'pcr', {}, 'production', net.fetchFn)
    expect(net.orders()[0]!.body).toMatchObject({ redeem: { points: 0, creditUsd: 10, rewards: [] }, order: { payment_method: 'sinpe', promo_code: 'SAVE10' } })
    const upd = await handleQuoteRequest(post(cart), 'upd', {}, 'staging', pcr().fetchFn)
    expect(upd.status).toBe(400)
  })

  it('sends the promo code with the order as promo_code, and names it when PCR applied it', () => {
    const body = buildPcrOrderBody(request({ promoCode: 'SAVE10' }), [{ product: 'GLPTZ 10 mg', qty: 2, price: 155 }], 'APP-TEST123', null)
    expect((body.order as Record<string, unknown>).promo_code).toBe('SAVE10')
    const promoQuote = { ...DEAL_QUOTE, pricing: { ...DEAL_QUOTE.pricing, dealOffer: null, promoApplied: true } }
    expect(pcrTotals(promoQuote, DEAL, 'es', undefined, 'SAVE10')?.discounts).toEqual([{ kind: 'promo', amount: 20, name: 'SAVE10' }])
    // A deal running too: the bigger saving wins, never both. The code won (promoApplied), or the deal did.
    const codeWon = { ...DEAL_QUOTE, pricing: { ...DEAL_QUOTE.pricing, promoApplied: true } }
    expect(pcrTotals(codeWon, DEAL, 'es', undefined, 'SAVE10')?.discounts).toEqual([{ kind: 'promo', amount: 20, name: 'SAVE10' }])
    expect(pcrTotals(DEAL_QUOTE, DEAL, 'es', undefined, 'SAVE10')?.discounts).toEqual([{ kind: 'deal', amount: 20, name: 'Oferta de la semana' }])
    // Without a code, the deal is the deal.
    expect(pcrTotals(DEAL_QUOTE, DEAL, 'en')?.discounts).toEqual([{ kind: 'deal', amount: 20, name: 'Deal of the Week' }])
  })
})

describe("PCR's card fee (21 December 2026)", () => {
  // PCR's developer: "the quote now has cardFee: { pct, feeUsd, feeCrc, totalUsd, totalCrc, applies }. applies is true
  // when payment_method is card. Card is charged in USD, so cardFee.totalUsd is the exact one."
  const CARD_FEE = { pct: 10, feeUsd: 18, feeCrc: 7962.5, totalUsd: 198, totalCrc: 87587.5, applies: true }

  it('shows the fee as its own line, and the card total as the total', () => {
    expect(pcrTotals({ ...DEAL_QUOTE, cardFee: CARD_FEE }, DEAL, 'en')).toEqual({
      currency: 'USD',
      total: 198,
      shipping: 0,
      cardFee: 18,
      goods: 200,
      discounts: [{ kind: 'deal', amount: 20, name: 'Deal of the Week' }],
    })
    // The same, if PCR puts it in `pricing`.
    expect(pcrTotals({ ...DEAL_QUOTE, pricing: { ...DEAL_QUOTE.pricing, cardFee: CARD_FEE } }, DEAL, 'en')?.total).toBe(198)
  })

  it("leaves it out when it doesn't apply, or doesn't agree with the total", () => {
    expect(pcrTotals({ ...DEAL_QUOTE, cardFee: { ...CARD_FEE, applies: false } }, DEAL, 'en')).toMatchObject({ total: 180 })
    expect(pcrTotals({ ...DEAL_QUOTE, cardFee: { ...CARD_FEE, applies: false } }, DEAL, 'en')?.cardFee).toBeUndefined()
    const stale = pcrTotals({ ...DEAL_QUOTE, cardFee: CARD_FEE }, DEAL, 'en', 170)
    expect(stale?.total).toBe(170)
    expect(stale?.cardFee).toBeUndefined()
  })

  it("is on the placed card order too, and never in the total sent to PCR", async () => {
    const net = pcr(
      () => Response.json({ ...DEAL_QUOTE, cardFee: CARD_FEE }),
      placed({ paymentToken: 'pay-tok-123', totalUsd: 180, rewards: undefined }),
    )
    const result = await placePcrOrder(net.fetchFn, request(), TOKEN)
    expect(result.kind === 'placed' && result.totals).toMatchObject({ total: 198, cardFee: 18 })
    const order = net.orders()[1]!.body!.order as Record<string, unknown>
    expect(order.total_usd).toBe(180)
  })
})

describe('what PCR said about the promo code, for the line under the code box (21 December 2026)', () => {
  const SITE = 'https://app.example.com'
  const post = (body: unknown) =>
    new Request(`${SITE}/api/orders/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    })
  // PCR's developer: "A bad code gives a 400." Its body wasn't shown; this one is shaped like its other refusals.
  const badCode: Reply = () => Response.json({ error: 'Código promocional inválido.', errorCode: 'promo_invalid' }, { status: 400 })
  const dealQuote: Reply = () => Response.json(DEAL_QUOTE)
  const code = (body: Record<string, unknown> | undefined) => (body?.order as Record<string, unknown>).promo_code

  it("asks again without a code PCR refused, and answers with that total and PCR's message", async () => {
    const net = pcr(badCode, dealQuote)
    const res = await handleQuoteRequest(post(input({ promoCode: 'NOPE10' })), 'pcr', {}, 'production', net.fetchFn)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, totals: { total: 180 }, promo: { status: 'refused', message: 'Código promocional inválido.' } })
    expect(net.orders().map((o) => code(o.body))).toEqual(['NOPE10', undefined])
    expect(net.orders().every((o) => o.body!.dryRun === true)).toBe(true)
  })

  it("doesn't blame the code for other refusals", async () => {
    // A 400 without a code: one ask, refused as before.
    const noCode = pcr(badCode)
    expect((await handleQuoteRequest(post(input()), 'pcr', {}, 'production', noCode.fetchFn)).status).toBe(422)
    expect(noCode.orders()).toHaveLength(1)
    // Too many tries (429) is no verdict on the code.
    const busy = pcr(() => Response.json({ error: 'rate_limited' }, { status: 429 }))
    expect((await handleQuoteRequest(post(input({ promoCode: 'NOPE10' })), 'pcr', {}, 'production', busy.fetchFn)).status).toBe(422)
    expect(busy.orders()).toHaveLength(1)
    // Still refused without the code: something else is wrong, so no word about the code.
    const both = pcr(badCode, badCode)
    const res = await handleQuoteRequest(post(input({ promoCode: 'NOPE10' })), 'pcr', {}, 'production', both.fetchFn)
    expect(res.status).toBe(422)
    expect(await res.json()).not.toHaveProperty('promo')
  })

  it('says when the deal saved more than the code, and nothing when the code won', async () => {
    const dealWon = await quotePcrOrder(pcr(dealQuote).fetchFn, request({ promoCode: 'SAVE10' }), TOKEN)
    expect(dealWon).toMatchObject({ kind: 'quoted', promo: { status: 'deal-better' } })
    const codeWon: Reply = () => Response.json({ ...DEAL_QUOTE, pricing: { ...DEAL_QUOTE.pricing, promoApplied: true } })
    expect(await quotePcrOrder(pcr(codeWon).fetchFn, request({ promoCode: 'SAVE10' }), TOKEN)).not.toHaveProperty('promo')
    // No code typed: nothing to say about one.
    expect(await quotePcrOrder(pcr(dealQuote).fetchFn, request(), TOKEN)).not.toHaveProperty('promo')
  })
})

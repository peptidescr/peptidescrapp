import { describe, expect, it } from 'vitest'
import type { FetchLike } from './catalogue.ts'
import {
  buildStoreRequest,
  checkoutSettings,
  customerToken,
  findChargxForward,
  handleOrderRequest,
  handleQuoteRequest,
  isAllowedPaymentUrl,
  parseCartQuote,
  parseCheckoutRequest,
  readStoreAnswer,
  readUpdQuote,
  startChargxPayment,
  refusedLinkReason,
  startUpdCardPayment,
} from './checkout.ts'

// Made-up values; no real key appears anywhere in the repo. Neither store's order needs a key of ours.
const PCR_ENV = {}
const UPD_ENV = {}
const PCR_ID = 'glptz-10-mg'

const pcrInput = (over: Record<string, unknown> = {}) => ({
  items: [{ ref: PCR_ID, qty: 2 }],
  customer: {
    name: 'María Rodríguez',
    phone: '+506 8888 7777',
    email: 'maria@example.com',
    address: { line1: 'Barrio Escalante, Casa 14', city: 'San José', region: 'San José' },
  },
  idNumber: '1-2345-6789',
  paymentMethod: 'card',
  language: 'es',
  researchUseAck: true,
  ...over,
})

const updInput = (over: Record<string, unknown> = {}) => ({
  items: [{ ref: 'bpc-157-5mg', qty: 2 }],
  customer: {
    name: 'Jane Doe',
    phone: '(405) 555-0134',
    email: 'jane@example.com',
    address: { line1: '12 Main St', city: 'Austin', region: 'tx', postalCode: '78701' },
  },
  paymentMethod: 'card',
  language: 'en',
  researchUseAck: true,
  ...over,
})

/** A fake network that answers by address; records every call. Nothing reaches a real one. */
function routes(map: Record<string, (init?: Parameters<FetchLike>[1]) => Response>) {
  const calls: { url: string; method?: string; body?: string; headers?: Record<string, string> }[] = []
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, method: init?.method, body: init?.body, headers: init?.headers })
    const key = Object.keys(map).find((prefix) => url.startsWith(prefix))
    if (!key) throw new Error(`unexpected request to ${url}`)
    return map[key]!(init)
  }
  return { fetchFn, calls }
}

const CHARGX = 'https://api.chargx.io/v1/payment-request'
const FORM = 'https://dashboard.chargx.io/payment-form/01TEST'

describe('UPD orders and their card payment', () => {
  it('reads the reply UPD\'s own website reads, and the spec\'s, keeping the payment token on the server', () => {
    const real = readStoreAnswer(201, { data: { order: { orderNumber: 'USP-77', status: 'pending', grandTotal: 92.5, subtotal: 90, shippingTotal: 2.5 }, payment: { token: 'tok-1' } } })
    expect(real).toEqual({ kind: 'placed', orderNumber: 'USP-77', status: 'pending', totals: { currency: 'USD', total: 92.5, goods: 90, shipping: 2.5 }, paymentToken: 'tok-1' })
    expect(readStoreAnswer(200, { order: { orderNumber: 'USP-78', grandTotal: 10 } })).toMatchObject({ kind: 'placed', orderNumber: 'USP-78' })
  })

  it('shows the first per-field message of a refusal', () => {
    expect(readStoreAnswer(422, { fields: { email: 'Enter a valid email.' }, message: 'Check the form.' })).toEqual({ kind: 'refused', message: 'Enter a valid email.' })
    expect(readStoreAnswer(400, { message: 'Out of stock.' })).toEqual({ kind: 'refused', message: 'Out of stock.' })
  })

  const customer = { name: 'Jane Doe', phone: '(405) 555-0134', email: 'jane@example.com', address: { line1: '12 Main St', city: 'Austin', region: 'TX', postalCode: '78701' } }

  it('starts a ChargX payment for the total, with the order as external_order_id and the customer prefilled', async () => {
    const net = routes({ [CHARGX]: () => Response.json({ payment_request: { id: 'pr_1', checkout_url: FORM, isProduction: false } }) })
    const url = await startChargxPayment(net.fetchFn, { publishableKey: 'pk-test-not-real', orderNumber: 'USP-77', amount: 92.5, customer, origin: 'https://app.example.com' })
    const form = new URL(url!)
    expect(form.origin + form.pathname).toBe(FORM)
    expect(Object.fromEntries(form.searchParams)).toEqual({
      external_order_id: 'USP-77',
      email: 'jane@example.com',
      'phone-number': '(405) 555-0134',
      'street-address': '12 Main St',
      city: 'Austin',
      state: 'TX',
      'zip-code': '78701',
      country: 'US',
    })
    const sent = JSON.parse(net.calls[0]!.body!)
    expect(sent).toEqual({
      amount: 92.5,
      currency: 'usd',
      type: 'card',
      success_url: 'https://app.example.com/pay-return.html?order=USP-77&result=success',
      cancel_url: 'https://app.example.com/pay-return.html?order=USP-77&result=cancel',
    })
    expect(net.calls[0]!.headers?.['x-publishable-api-key']).toBe('pk-test-not-real')
  })

  it('refuses a production payment while in sandbox, a form off chargx.io, and a failed request', async () => {
    const start = (reply: () => Response) =>
      startChargxPayment(routes({ [CHARGX]: reply }).fetchFn, { publishableKey: 'k', orderNumber: 'USP-1', amount: 5, customer, origin: 'https://app.example.com' })
    expect(await start(() => Response.json({ payment_request: { checkout_url: FORM, isProduction: true } }))).toBeUndefined()
    expect(await start(() => Response.json({ payment_request: { checkout_url: 'https://evil.example/pay' } }))).toBeUndefined()
    expect(await start(() => new Response('nope', { status: 500 }))).toBeUndefined()
    expect(await startChargxPayment(async () => { throw new Error('offline') }, { publishableKey: 'k', orderNumber: 'USP-1', amount: 5, customer, origin: 'https://app.example.com' })).toBeUndefined()
  })

  const SITE = 'https://app.example.com'
  // UPD orders come from signed-in customers only, so these carry a (made-up) token unless a test says otherwise.
  const post = (body: unknown, auth: string | null = 'Bearer aaa.bbb.ccc') =>
    new Request(`${SITE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, ...(auth ? { Authorization: auth } : {}) },
      body: JSON.stringify(body),
    })
  const UPD_PAY_ENV = { ...UPD_ENV, CHARGX_PUBLISHABLE_KEY: 'pk-test-not-real' }

  it('places the order, then the payment, and hands the app ChargX\'s form to show inside it', async () => {
    const net = routes({
      'https://www.usapeptidedepot.com/api/orders': () => Response.json({ data: { order: { orderNumber: 'USP-9', grandTotal: 50 }, payment: { token: 't' } } }, { status: 201 }),
      [CHARGX]: () => Response.json({ payment_request: { checkout_url: FORM, isProduction: false } }),
    })
    const res = await handleOrderRequest(post(updInput()), 'upd', UPD_PAY_ENV, 'staging', net.fetchFn)
    const body = (await res.json()) as { orderNumber: string; paymentUrl: string; embedUrl: string }
    expect(res.status).toBe(200)
    expect(body.orderNumber).toBe('USP-9')
    expect(body.embedUrl).toBe(body.paymentUrl)
    expect(new URL(body.paymentUrl).searchParams.get('external_order_id')).toBe('USP-9')
    expect(JSON.stringify(body)).not.toContain('"t"')
    expect(net.calls.map((c) => c.url)).toEqual(['https://www.usapeptidedepot.com/api/orders', CHARGX])
  })

  it('forwards the app\'s Bearer token to UPD\'s order API only, and never to ChargX', async () => {
    const net = routes({
      'https://www.usapeptidedepot.com/api/orders': () => Response.json({ data: { order: { orderNumber: 'USP-13', grandTotal: 50 } } }),
      [CHARGX]: () => Response.json({ payment_request: { checkout_url: FORM, isProduction: false } }),
    })
    const req = new Request(`${SITE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: 'Bearer aaa.bbb.ccc' },
      body: JSON.stringify(updInput()),
    })
    await handleOrderRequest(req, 'upd', UPD_PAY_ENV, 'staging', net.fetchFn)
    expect(net.calls[0]!.headers?.Authorization).toBe('Bearer aaa.bbb.ccc')
    expect(JSON.stringify(net.calls[1]!.headers ?? {})).not.toContain('aaa.bbb.ccc')
  })

  it('tells the app when UPD refuses the token (no order), and sends no UPD order without a sign-in', async () => {
    const net = routes({ 'https://www.usapeptidedepot.com/api/orders': () => Response.json({ error: 'Session expired' }, { status: 401 }) })
    const signedIn = new Request(`${SITE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: 'Bearer aaa.bbb.ccc' },
      body: JSON.stringify(updInput()),
    })
    const res = await handleOrderRequest(signedIn, 'upd', UPD_PAY_ENV, 'staging', net.fetchFn)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' })
    const none = routes({})
    const noToken = await handleOrderRequest(post(updInput({ redeem: { points: 300 } }), null), 'upd', UPD_PAY_ENV, 'staging', none.fetchFn)
    expect((await handleOrderRequest(post(updInput(), null), 'upd', UPD_PAY_ENV, 'staging', none.fetchFn)).status).toBe(401)
    expect(noToken.status).toBe(401)
    expect(none.calls).toHaveLength(0)
  })

  // UPD's sample reply (20 November 2026): a Lab customer, $160 of goods, $12 shipping made free by the tier.
  const SAMPLE_ORDER = {
    data: {
      payment: { token: '1795200000.k3J9', expiresInSeconds: 1800 },
      order: {
        orderNumber: 'USP-MWQ1ABCD-EF12',
        status: 'pending',
        subtotal: 160,
        discountTotal: 22,
        shippingTotal: 0,
        grandTotal: 138,
        currency: 'USD',
        promoCode: null,
        businessDiscount: null,
        protectionTotal: 0,
        rewards: { tierDiscount: 8, freeDeliveryBy: 'tier', rewards: ['reconstitution_solution'], rewardPoints: 400, points: 300, pointsValue: 9, creditUsd: 5 },
      },
      items: [],
    },
  }

  it("reads what UPD applied from the rewards into the totals (its sample reply)", async () => {
    const net = routes({ 'https://www.usapeptidedepot.com/api/orders': () => Response.json(SAMPLE_ORDER, { status: 201 }) })
    const body = (await (await handleOrderRequest(post(updInput()), 'upd', UPD_ENV, 'staging', net.fetchFn)).json()) as { totals: unknown; status: string }
    expect(body.status).toBe('pending')
    expect(body.totals).toEqual({
      currency: 'USD',
      total: 138,
      goods: 160,
      discount: 22,
      shipping: 0,
      rewards: { tierDiscountUsd: 8, freeDeliveryBy: 'tier', rewards: ['reconstitution_solution'], rewardPoints: 400, pointsUsed: 300, pointsValueUsd: 9, creditUsd: 5 },
    })
  })

  it('shows a 0 total as nothing to pay only when UPD leaves the payment out', async () => {
    const covered = structuredClone(SAMPLE_ORDER) as { data: Record<string, unknown> & { order: Record<string, unknown> } }
    delete covered.data.payment
    covered.data.order.grandTotal = 0
    const net = routes({ 'https://www.usapeptidedepot.com/api/orders': () => Response.json(covered, { status: 201 }) })
    const body = (await (await handleOrderRequest(post(updInput()), 'upd', UPD_PAY_ENV, 'staging', net.fetchFn)).json()) as { totals: { total: number }; paymentUrl?: string }
    expect(body.totals.total).toBe(0)
    expect(body.paymentUrl).toBeUndefined()
    expect(net.calls).toHaveLength(1)
  })

  it("shows UPD's per-field message, not its error code", async () => {
    const refuse = (reply: unknown, status: number) =>
      routes({ 'https://www.usapeptidedepot.com/api/orders': () => Response.json(reply, { status }) }).fetchFn
    const message = async (fetchFn: ReturnType<typeof refuse>) =>
      ((await (await handleOrderRequest(post(updInput()), 'upd', UPD_ENV, 'staging', fetchFn)).json()) as { message?: string }).message
    expect(await message(refuse({ error: 'bad_request', message: 'Order rejected.', fields: { redeem: 'Not enough points for that.' } }, 400))).toBe('Not enough points for that.')
    expect(await message(refuse({ error: 'rate_limited', message: 'Too many orders. Try again in a minute.' }, 429))).toBe('Too many orders. Try again in a minute.')
    expect(await message(refuse({ error: 'bot_check' }, 403))).toBeUndefined()
  })

  it("never uses UPD's own card route (real cards) outside production: staging starts the ChargX sandbox", async () => {
    const order = () => Response.json({ data: { order: { orderNumber: 'USP-21', grandTotal: 50 }, payment: { token: 'pay-token' } } })
    const net = routes({
      'https://www.usapeptidedepot.com/api/orders': order,
      'https://www.usapeptidedepot.com/api/checkout/card': () => Response.json({ data: { paymentUrl: FORM, orderNumber: 'USP-21', mode: 'live' } }),
      [CHARGX]: () => Response.json({ payment_request: { checkout_url: FORM, isProduction: false } }),
    })
    await handleOrderRequest(post(updInput()), 'upd', UPD_PAY_ENV, 'staging', net.fetchFn)
    expect(net.calls.map((c) => c.url)).toEqual(['https://www.usapeptidedepot.com/api/orders', CHARGX])
    expect(checkoutSettings('upd', UPD_PAY_ENV, 'staging')).toMatchObject({ ok: true, cardRoute: 'chargx' })
  })

  it("in production places the live order and starts the payment on UPD's own card route, never the ChargX sandbox", async () => {
    const net = routes({
      'https://www.usapeptidedepot.com/api/orders': () =>
        Response.json({ data: { order: { orderNumber: 'USP-31', grandTotal: 50 }, payment: { token: 'pay-token' } } }, { status: 201 }),
      'https://www.usapeptidedepot.com/api/checkout/card': () => Response.json({ data: { paymentUrl: FORM, orderNumber: 'USP-31', mode: 'live' } }),
      [CHARGX]: () => Response.json({ payment_request: { checkout_url: FORM, isProduction: false } }),
    })
    const res = await handleOrderRequest(post(updInput()), 'upd', UPD_PAY_ENV, 'production', net.fetchFn)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, orderNumber: 'USP-31', paymentUrl: FORM, embedUrl: FORM })
    expect(net.calls.map((c) => c.url)).toEqual(['https://www.usapeptidedepot.com/api/orders', 'https://www.usapeptidedepot.com/api/checkout/card'])
    expect(JSON.parse(net.calls[1]!.body!)).toEqual({ orderNumber: 'USP-31', token: 'pay-token', method: 'card' })

    // A sandbox link from UPD's route in production is never handed on; the order still stands.
    const sandbox = routes({
      'https://www.usapeptidedepot.com/api/orders': () => Response.json({ data: { order: { orderNumber: 'USP-32', grandTotal: 50 }, payment: { token: 't' } } }),
      'https://www.usapeptidedepot.com/api/checkout/card': () => Response.json({ data: { paymentUrl: FORM, mode: 'sandbox' } }),
    })
    const body = (await (await handleOrderRequest(post(updInput()), 'upd', UPD_PAY_ENV, 'production', sandbox.fetchFn)).json()) as Record<string, unknown>
    expect(body).toMatchObject({ ok: true, orderNumber: 'USP-32' })
    expect(body.paymentUrl).toBeUndefined()
  })

  it("hands on UPD's live card page (dashboard.givver.cards), opened full-screen, waiting for it only once Givver's webhook secret is set", async () => {
    const page = 'https://dashboard.givver.cards/payment-form/abc'
    const net = routes({
      'https://www.usapeptidedepot.com/api/orders': () =>
        Response.json({ data: { order: { orderNumber: 'USP-33', grandTotal: 50 }, payment: { token: 'pay-token' } } }, { status: 201 }),
      'https://www.usapeptidedepot.com/api/checkout/card': () => Response.json({ data: { paymentUrl: page, orderNumber: 'USP-33', mode: 'live' } }),
      [page]: () => new Response('<html></html>'),
    })
    const env = { ...UPD_PAY_ENV, CHARGX_WEBHOOK_SECRET: 'whsec-test' }
    const place = async (vars: Record<string, string>) =>
      (await (await handleOrderRequest(post(updInput()), 'upd', vars, 'production', net.fetchFn)).json()) as Record<string, unknown>
    const body = await place(env)
    expect(body).toMatchObject({ ok: true, orderNumber: 'USP-33', paymentUrl: page })
    expect(body).not.toHaveProperty('embedUrl')
    expect(body).not.toHaveProperty('paymentTracked')
    expect((await place({ ...env, GIVVER_WEBHOOK_SECRET: 'whsec-test-2' })).paymentTracked).toBe(true)
  })

  it("hands on a link from UPD's card route only when its mode matches the environment, and only on the store or ChargX", async () => {
    const card = (data: Record<string, unknown>) =>
      routes({ 'https://www.usapeptidedepot.com/api/checkout/card': () => Response.json({ data: { orderNumber: 'USP-21', ...data } }) })
    const start = (data: Record<string, unknown>, environment: 'production' | 'staging') =>
      startUpdCardPayment(card(data).fetchFn, { orderNumber: 'USP-21', paymentToken: 'pay-token', environment })
    expect(await start({ paymentUrl: FORM, mode: 'live' }, 'production')).toBe(FORM)
    expect(await start({ paymentUrl: FORM, mode: 'live' }, 'staging')).toBeUndefined()
    expect(await start({ paymentUrl: FORM, mode: 'sandbox' }, 'production')).toBeUndefined()
    expect(await start({ paymentUrl: FORM, mode: 'sandbox' }, 'staging')).toBe(FORM)
    expect(await start({ paymentUrl: 'https://evil.example/pay', mode: 'sandbox' }, 'staging')).toBeUndefined()
    const net = card({ paymentUrl: FORM, mode: 'sandbox' })
    await startUpdCardPayment(net.fetchFn, { orderNumber: 'USP-21', paymentToken: 'pay-token', environment: 'staging' })
    expect(JSON.parse(net.calls[0]!.body!)).toEqual({ orderNumber: 'USP-21', token: 'pay-token', method: 'card' })
  })

  it('keeps the order when the payment can\'t start, and never places it again', async () => {
    const net = routes({
      'https://www.usapeptidedepot.com/api/orders': () => Response.json({ data: { order: { orderNumber: 'USP-10', grandTotal: 50 } } }),
      [CHARGX]: () => new Response('down', { status: 503 }),
    })
    const res = await handleOrderRequest(post(updInput()), 'upd', UPD_PAY_ENV, 'staging', net.fetchFn)
    expect(await res.json()).toEqual({ ok: true, orderNumber: 'USP-10', totals: { currency: 'USD', total: 50 } })
    expect(net.calls.filter((c) => c.url.includes('/api/orders'))).toHaveLength(1)
  })

  it('starts no payment without the ChargX key or a known total', async () => {
    const link = async (res: Response) => ((await res.json()) as { paymentUrl?: string }).paymentUrl
    const noKey = routes({ 'https://www.usapeptidedepot.com/api/orders': () => Response.json({ data: { order: { orderNumber: 'USP-11', grandTotal: 50 } } }) })
    expect(await link(await handleOrderRequest(post(updInput()), 'upd', UPD_ENV, 'staging', noKey.fetchFn))).toBeUndefined()
    const zero = routes({ 'https://www.usapeptidedepot.com/api/orders': () => Response.json({ order: { orderNumber: 'USP-12', grandTotal: 0 } }) })
    expect(await link(await handleOrderRequest(post(updInput()), 'upd', UPD_PAY_ENV, 'staging', zero.fetchFn))).toBeUndefined()
    expect(zero.calls).toHaveLength(1)
  })
})

describe('the payment page forward', () => {
  it("finds where a store's payment page forwards, only when it is ChargX's form", async () => {
    const to = (location: string) => routes({ 'https://www.usapeptidedepot.com/': () => new Response(null, { status: 302, headers: { location } }) }).fetchFn
    expect(await findChargxForward(to(FORM), 'https://www.usapeptidedepot.com/pay/1')).toBe(FORM)
    expect(await findChargxForward(to('https://elsewhere.example/x'), 'https://www.usapeptidedepot.com/pay/1')).toBeUndefined()
    const page = routes({ 'https://www.usapeptidedepot.com/': () => new Response('<html>', { status: 200 }) })
    expect(await findChargxForward(page.fetchFn, 'https://www.usapeptidedepot.com/pay/1')).toBeUndefined()
    expect(page.calls[0]?.method).toBe('GET')
  })
})

describe('checkoutSettings', () => {
  it('takes orders everywhere but a PR preview, needing no key of ours', () => {
    for (const brand of ['pcr', 'upd'] as const) {
      for (const environment of ['production', 'staging', 'development'] as const) expect(checkoutSettings(brand, {}, environment).ok).toBe(true)
      expect(checkoutSettings(brand, {}, 'preview')).toEqual({ ok: false, reason: 'no orders in preview' })
    }
    expect(checkoutSettings('pcr', {}, 'production')).toEqual({ ok: true, brand: 'pcr', environment: 'production' })
  })

  it("in production takes UPD's card payments through UPD's own card route, never the sandbox key", () => {
    // A sandbox ChargX key left under Production is never used there.
    expect(checkoutSettings('upd', { ...UPD_ENV, CHARGX_PUBLISHABLE_KEY: 'pk-test-not-real' }, 'production')).toEqual({
      ok: true,
      brand: 'upd',
      environment: 'production',
      cardRoute: 'store',
    })
    expect(checkoutSettings('upd', { CHARGX_PUBLISHABLE_KEY: 'pk-test-not-real' }, 'staging')).toMatchObject({ ok: true, cardRoute: 'chargx', chargxKey: 'pk-test-not-real' })
  })

  it('ignores the old switches and keys: only the environment decides', () => {
    const old = { STORE_CHECKOUT: 'sandbox', UPD_LIVE_ORDERS_OK: 'true', UPD_CARD_PAYMENT: 'store', PCR_PARTNER_KEY: 'pk_live_x' }
    expect(checkoutSettings('upd', old, 'production')).toMatchObject({ ok: true, cardRoute: 'store' })
    expect(checkoutSettings('upd', old, 'staging')).toMatchObject({ ok: true, cardRoute: 'chargx' })
    expect(checkoutSettings('pcr', old, 'staging')).toEqual({ ok: true, brand: 'pcr', environment: 'staging' })
  })
})

describe('parseCheckoutRequest', () => {
  it('accepts a good order and merges repeated lines', () => {
    const parsed = parseCheckoutRequest(pcrInput({ items: [{ ref: PCR_ID, qty: 2 }, { ref: PCR_ID, qty: 3 }] }), 'pcr')
    expect(parsed.ok && parsed.request.items).toEqual([{ ref: PCR_ID, qty: 5 }])
    expect(parsed.ok && parsed.request.idNumber).toBe('123456789')
  })

  it('names the field that is wrong', () => {
    const fieldOf = (input: unknown, brand: 'pcr' | 'upd' = 'pcr') => {
      const parsed = parseCheckoutRequest(input, brand)
      return parsed.ok ? null : parsed.field
    }
    expect(fieldOf(pcrInput({ items: [] }))).toBe('items')
    expect(fieldOf(pcrInput({ items: [{ ref: PCR_ID, qty: 101 }] }))).toBe('items')
    expect(fieldOf(pcrInput({ items: [{ ref: PCR_ID, qty: 1.5 }] }))).toBe('items')
    expect(fieldOf(pcrInput({ items: [{ ref: '../admin', qty: 1 }] }))).toBe('items')
    expect(fieldOf(pcrInput({ researchUseAck: false }))).toBe('researchUseAck')
    expect(fieldOf(updInput({ paymentMethod: 'whatsapp' }), 'upd')).toBe('paymentMethod')
    expect(fieldOf(updInput({ paymentMethod: 'sinpe' }), 'upd')).toBe('paymentMethod')
    expect(fieldOf(pcrInput({ paymentMethod: 'cash' }))).toBe('paymentMethod')
    expect(fieldOf(pcrInput({ idNumber: '12' }))).toBe('idNumber')
    expect(fieldOf(pcrInput({ idNumber: undefined }))).toBe('idNumber')
    const customer = pcrInput().customer
    expect(fieldOf(pcrInput({ customer: { ...customer, phone: '8888 7777' } }))).toBe('phone')
    expect(fieldOf(pcrInput({ customer: { ...customer, email: 'not-an-email' } }))).toBe('email')
    expect(fieldOf(pcrInput({ customer: { ...customer, address: { city: 'X' } } }))).toBe('line1')
    const upd = updInput().customer
    expect(fieldOf(updInput({ customer: { ...upd, address: { ...upd.address, postalCode: '7870' } } }), 'upd')).toBe('postalCode')
  })

  it("takes every way PCR is paid, and UPD's card only; UPD needs no ID number", () => {
    for (const method of ['card', 'sinpe', 'bank_transfer', 'whatsapp']) expect(parseCheckoutRequest(pcrInput({ paymentMethod: method }), 'pcr').ok).toBe(true)
    const upd = parseCheckoutRequest(updInput(), 'upd')
    expect(upd.ok && upd.request.idNumber).toBeUndefined()
  })

  it('caps a line at 100 even when it arrives split', () => {
    const parsed = parseCheckoutRequest(pcrInput({ items: [{ ref: PCR_ID, qty: 60 }, { ref: PCR_ID, qty: 60 }] }), 'pcr')
    expect(parsed.ok).toBe(false)
  })

  it('takes control characters and markup out of text', () => {
    const customer = { ...pcrInput().customer, name: 'Ana\u0000 <b>Mora</b>' }
    const parsed = parseCheckoutRequest(pcrInput({ customer }), 'pcr')
    expect(parsed.ok && parsed.request.customer.name).toBe('Ana b Mora /b')
  })
})

describe('buildStoreRequest (UPD)', () => {
  it("builds UPD's order with the research-use confirmation and no key", () => {
    const parsed = parseCheckoutRequest(updInput(), 'upd')
    if (!parsed.ok) throw new Error('setup')
    const req = buildStoreRequest(parsed.request, undefined, new Date('2026-11-18T15:00:00Z'))
    const touch = { source: 'app', medium: 'app', landing: '/app', at: '2026-11-18T15:00:00.000Z' }
    expect(req.url).toBe('https://www.usapeptidedepot.com/api/orders')
    expect(JSON.parse(req.body)).toEqual({
      fullName: 'Jane Doe',
      email: 'jane@example.com',
      phone: '(405) 555-0134',
      items: [{ slug: 'bpc-157-5mg', quantity: 2 }],
      // The spec's spelling and UPD's website's, both, until a sandbox order shows which their API reads.
      shippingAddress: { line1: '12 Main St', city: 'Austin', state: 'TX', postalCode: '78701', postal_code: '78701', country: 'US' },
      complianceAck: true,
      paymentMethod: 'card',
      smsConsent: false,
      callConsent: false,
      // UPD's developer: every app order says so.
      channel: 'app',
      // What UPD's website sends too: shipping protection (not offered in the app) and where the order came from.
      shippingProtection: false,
      firstTouch: touch,
      lastTouch: touch,
    })
    expect(Object.keys(req.headers)).toEqual(['Content-Type', 'Accept'])
  })

  it("sends UPD the referral code, and redeem only with the customer's token", () => {
    const parsed = parseCheckoutRequest(updInput({ ref: 'JANE20', redeem: { points: 300, creditUsd: 5.005, rewards: ['free_delivery', 'free_delivery'] } }), 'upd')
    if (!parsed.ok) throw new Error('setup')
    expect(JSON.parse(buildStoreRequest(parsed.request, 'aaa.bbb.ccc').body)).toMatchObject({
      ref: 'JANE20',
      redeem: { points: 300, creditUsd: 5.01, rewards: ['free_delivery'] },
    })
    expect(JSON.parse(buildStoreRequest(parsed.request).body)).not.toHaveProperty('redeem')
  })

  it('refuses a malformed redeem or ref; takes both for PCR too', () => {
    expect(parseCheckoutRequest(updInput({ redeem: { points: 1.5 } }), 'upd')).toEqual({ ok: false, field: 'redeem' })
    expect(parseCheckoutRequest(updInput({ redeem: { creditUsd: -1 } }), 'upd')).toEqual({ ok: false, field: 'redeem' })
    expect(parseCheckoutRequest(updInput({ redeem: { rewards: ['Free Delivery!'] } }), 'upd')).toEqual({ ok: false, field: 'redeem' })
    expect(parseCheckoutRequest(updInput({ redeem: 'all' }), 'upd')).toEqual({ ok: false, field: 'redeem' })
    expect(parseCheckoutRequest(updInput({ ref: 'x' }), 'upd')).toEqual({ ok: false, field: 'ref' })
    const pcr = parseCheckoutRequest(pcrInput({ redeem: { creditUsd: 10, rewards: ['free_delivery'] }, ref: 'ABCD2345' }), 'pcr')
    expect(pcr.ok && pcr.request).toMatchObject({ redeem: { creditUsd: 10, rewards: ['free_delivery'] }, ref: 'ABCD2345' })
    const empty = parseCheckoutRequest(updInput({ redeem: { points: 0, rewards: [] } }), 'upd')
    expect(empty.ok && empty.request.redeem).toBeUndefined()
  })

  it("passes a UPD promo code and the signed-in customer's token on to UPD", () => {
    const parsed = parseCheckoutRequest(updInput({ promoCode: 'SAVE10' }), 'upd')
    if (!parsed.ok) throw new Error('setup')
    const req = buildStoreRequest(parsed.request, 'aaa.bbb.ccc')
    expect(JSON.parse(req.body)).toMatchObject({ promoCode: 'SAVE10' })
    expect(req.headers.Authorization).toBe('Bearer aaa.bbb.ccc')
  })

  it("refuses a promo code that isn't one, and takes one for both stores", () => {
    expect(parseCheckoutRequest(updInput({ promoCode: 'two words' }), 'upd')).toEqual({ ok: false, field: 'promoCode' })
    expect(parseCheckoutRequest(updInput({ promoCode: 42 }), 'upd')).toEqual({ ok: false, field: 'promoCode' })
    const pcrPromo = parseCheckoutRequest(pcrInput({ promoCode: 'SAVE10' }), 'pcr')
    expect(pcrPromo.ok && pcrPromo.request.promoCode).toBe('SAVE10')
    const empty = parseCheckoutRequest(updInput({ promoCode: '' }), 'upd')
    expect(empty.ok && empty.request.promoCode).toBeUndefined()
  })

  it('reads only a token-shaped Bearer header', () => {
    expect(customerToken('Bearer aaa.bbb.ccc')).toBe('aaa.bbb.ccc')
    expect(customerToken('Bearer aaa.bbb')).toBeUndefined()
    expect(customerToken('Basic dXNlcjpwYXNz')).toBeUndefined()
    expect(customerToken('Bearer a.b.c\r\nX-Evil: 1')).toBeUndefined()
    expect(customerToken(`Bearer ${'a'.repeat(5000)}.b.c`)).toBeUndefined()
    expect(customerToken(null)).toBeUndefined()
  })

  it('sends consent only when ticked, and never a discount of the app\'s own', () => {
    const u = parseCheckoutRequest(updInput({ discountUsd: 12.345, consent: { sms: true, call: 'yes' } }), 'upd')
    if (!u.ok) throw new Error('setup')
    const body = JSON.parse(buildStoreRequest(u.request).body)
    expect(body).toMatchObject({ smsConsent: true, callConsent: false })
    expect(body).not.toHaveProperty('discountUsd')
  })
})

describe('readStoreAnswer (UPD)', () => {
  it("reads UPD's order, takes a payment link on it (assumed), and drops a $0 total", () => {
    const answer = readStoreAnswer(201, {
      order: { orderNumber: 'USP-77', status: 'pending', subtotal: 0, shippingTotal: 0, grandTotal: 0, paymentUrl: 'https://pay.chargx.io/c/1' },
    })
    expect(answer).toEqual({ kind: 'placed', orderNumber: 'USP-77', status: 'pending', paymentUrl: 'https://pay.chargx.io/c/1' })
  })

  it('treats anything unclear as unconfirmed, never as failed', () => {
    expect(readStoreAnswer(500, { error: 'boom' })).toEqual({ kind: 'unconfirmed' })
    expect(readStoreAnswer(200, { ok: true })).toEqual({ kind: 'unconfirmed' })
    expect(readStoreAnswer(200, null)).toEqual({ kind: 'unconfirmed' })
  })
})

describe('refusedLinkReason', () => {
  it('names the host or what is wrong, never the path, query or sign-in part', () => {
    expect(refusedLinkReason('https://user:secret@pay.example.com/form/tok?token=abc')).toBe('https://pay.example.com')
    expect(refusedLinkReason('/pay/tok')).toBe('not a full address')
    expect(refusedLinkReason(undefined)).toBe('missing')
    expect(refusedLinkReason({ url: 'x' })).toBe('not text (object)')
    expect(refusedLinkReason('https://chargx.io/' + 'a'.repeat(1000))).toBe('too long (1018 characters)')
  })
})

describe('isAllowedPaymentUrl', () => {
  it("allows only https links on the store's own hosts or ChargX", () => {
    expect(isAllowedPaymentUrl('https://catalog.peptidescostarica.net/pay-card/x', 'pcr')).toBe(true)
    expect(isAllowedPaymentUrl('https://checkout.chargx.io/x', 'upd')).toBe(true)
    expect(isAllowedPaymentUrl('https://catalog.peptidescostarica.net/x', 'upd')).toBe(false)
    expect(isAllowedPaymentUrl('https://dashboard.givver.cards/x', 'upd')).toBe(true)
    expect(isAllowedPaymentUrl('https://dashboard.givver.cards/x', 'pcr')).toBe(false)
    expect(isAllowedPaymentUrl('https://givver.cards/x', 'upd')).toBe(true)
    expect(isAllowedPaymentUrl('https://evilgivver.cards/x', 'upd')).toBe(false)
    expect(isAllowedPaymentUrl('http://dashboard.givver.cards/x', 'upd')).toBe(false)
    expect(isAllowedPaymentUrl('https://dashboard.givver.cards.evil.example/x', 'upd')).toBe(false)
    expect(isAllowedPaymentUrl('http://catalog.peptidescostarica.net/x', 'pcr')).toBe(false)
    expect(isAllowedPaymentUrl('https://evilchargx.io/x', 'pcr')).toBe(false)
    expect(isAllowedPaymentUrl('https://user@checkout.chargx.io/x', 'pcr')).toBe(false)
    expect(isAllowedPaymentUrl('javascript:alert(1)', 'pcr')).toBe(false)
  })
})

describe('handleOrderRequest', () => {
  const SITE = 'https://app.example.com'
  const post = (body: unknown, headers: Record<string, string> = { Authorization: 'Bearer aaa.bbb.ccc' }) =>
    new Request(`${SITE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })

  /** A fake store: records what it was sent, answers with `reply`. Nothing reaches a network. */
  const fakeStore = (reply: () => Response) => {
    const calls: { url: string; body?: string; headers?: Record<string, string> }[] = []
    const fetchFn: FetchLike = async (url, init) => {
      calls.push({ url, body: init?.body, headers: init?.headers })
      return reply()
    }
    return { calls, fetchFn }
  }

  it('sends nothing to the store from a PR preview, without a sign-in, or with a bad request', async () => {
    const store = fakeStore(() => Response.json({}))
    for (const brand of ['pcr', 'upd'] as const) {
      const input = brand === 'pcr' ? pcrInput() : updInput()
      expect((await handleOrderRequest(post(input), brand, {}, 'preview', store.fetchFn)).status).toBe(503)
      expect((await handleOrderRequest(post(input, {}), brand, {}, 'staging', store.fetchFn)).status).toBe(401)
    }
    expect((await handleOrderRequest(post(pcrInput({ researchUseAck: false })), 'pcr', PCR_ENV, 'staging', store.fetchFn)).status).toBe(400)
    expect((await handleOrderRequest(post('{not json'), 'pcr', PCR_ENV, 'staging', store.fetchFn)).status).toBe(400)
    expect(store.calls).toHaveLength(0)
  })

  it('refuses requests from other sites, or with no Origin', async () => {
    const store = fakeStore(() => Response.json({}))
    expect((await handleOrderRequest(post(pcrInput(), { Origin: 'https://evil.example' }), 'pcr', PCR_ENV, 'staging', store.fetchFn)).status).toBe(403)
    const noOrigin = new Request(`${SITE}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    expect((await handleOrderRequest(noOrigin, 'pcr', PCR_ENV, 'staging', store.fetchFn)).status).toBe(403)
    expect(store.calls).toHaveLength(0)
  })

  it('says "unconfirmed", not "failed", when the store times out or answers oddly', async () => {
    const timeout = fakeStore(() => {
      throw new DOMException('timed out', 'TimeoutError')
    })
    const res = await handleOrderRequest(post(updInput()), 'upd', UPD_ENV, 'staging', timeout.fetchFn)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ ok: false, error: 'unconfirmed' })
  })

  it("returns the store's refusal message", async () => {
    const store = fakeStore(() => Response.json({ error: 'bad_request', message: 'Out of stock.' }, { status: 400 }))
    const res = await handleOrderRequest(post(updInput()), 'upd', UPD_ENV, 'staging', store.fetchFn)
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ ok: false, error: 'refused', message: 'Out of stock.' })
  })

  it('says the payment is tracked only for a card payment on a site with its webhook set up', async () => {
    const order = () => fakeStore(() => Response.json({ data: { order: { orderNumber: 'USP-40', grandTotal: 50, paymentUrl: 'https://pay.chargx.io/c/1' } } }))
    const tracked = (await (await handleOrderRequest(post(updInput()), 'upd', { CHARGX_WEBHOOK_SECRET: 'whsec-test' }, 'staging', order().fetchFn)).json()) as Record<string, unknown>
    expect(tracked.paymentTracked).toBe(true)
    const untracked = (await (await handleOrderRequest(post(updInput()), 'upd', {}, 'staging', order().fetchFn)).json()) as Record<string, unknown>
    expect(untracked).not.toHaveProperty('paymentTracked')
  })
})

describe("UPD's price check (dryRun, 18 December 2026)", () => {
  // The reply's shape as UPD's developer gave it; the values are made up.
  const quote = (pricing: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
    ok: true,
    dryRun: true,
    totalUsd: 248.5,
    shippingUsd: 0,
    pricing: {
      subtotal: 300,
      volumeDiscount: 30,
      dealSaving: 10,
      deal: 'Holiday Deal',
      promoDiscount: 5,
      promoCode: 'SAVE5',
      businessDiscount: 0,
      shipping: 0,
      protection: 0,
      rewardsDiscount: 9,
      giftCard: 0,
      cardFee: 2.5,
      total: 248.5,
      ...pricing,
    },
    rewards: { points: 300, pointsValue: 9, creditUsd: 0 },
    giftCard: null,
    items: [],
    ...over,
  })

  it('shows each line when they add up to totalUsd: the deal by name, the promo code, points, card fee', () => {
    expect(readUpdQuote(200, quote())).toEqual({
      kind: 'quoted',
      totals: {
        currency: 'USD',
        total: 248.5,
        goods: 300,
        discounts: [
          { kind: 'deal', amount: 40, name: 'Holiday Deal' },
          { kind: 'promo', amount: 5, name: 'SAVE5' },
        ],
        discount: 9,
        shipping: 0,
        cardFee: 2.5,
        rewards: { pointsUsed: 300, pointsValueUsd: 9 },
      },
    })
  })

  it('shows one line for the discount that won: the deal in full, or the volume discount', () => {
    // 10 vials at $79 on staging, 24 December 2026: 20% volume is $158, the deal's $200 is $42 more.
    const base = { subtotal: 790, volumeDiscount: 158, promoDiscount: 0, rewardsDiscount: 0, cardFee: 0 }
    const deal = readUpdQuote(200, quote({ ...base, dealSaving: 42, deal: 'Christmas' }, { totalUsd: 590 }))
    expect(deal.kind === 'quoted' && deal.totals.discounts).toEqual([{ kind: 'deal', amount: 200, name: 'Christmas' }])
    const volume = readUpdQuote(200, quote({ ...base, dealSaving: 0, deal: null }, { totalUsd: 632 }))
    expect(volume.kind === 'quoted' && volume.totals.discounts).toEqual([{ kind: 'volume', amount: 158 }])
  })

  it('always shows totalUsd as the total, leaving out lines that don’t add up to it (a big cart’s dealSaving)', () => {
    const odd = readUpdQuote(200, quote({ dealSaving: 60 }))
    expect(odd.kind === 'quoted' && odd.totals).toEqual({ currency: 'USD', total: 248.5, shipping: 0, discount: 9, cardFee: 2.5, rewards: { pointsUsed: 300, pointsValueUsd: 9 } })
  })

  it('takes no quote from a reply not marked dryRun, and passes refusals on', () => {
    expect(readUpdQuote(201, { data: { order: { orderNumber: 'USP-1', grandTotal: 10 } } })).toEqual({ kind: 'refused', reason: 'upd-quote-not-dry-run' })
    expect(readUpdQuote(400, { error: 'bad_request', fields: { promoCode: 'That promo code is not valid.' } })).toEqual({ kind: 'refused', message: 'That promo code is not valid.', status: 400 })
    expect(readUpdQuote(401, { error: 'Sign in again.' })).toEqual({ kind: 'unauthorized' })
    expect(readUpdQuote(200, quote({}, { totalUsd: undefined }))).toEqual({ kind: 'refused', reason: 'upd-quote-no-total' })
  })

  it('/api/orders/quote sends UPD the order with dryRun, signed in, without the research box yet', async () => {
    const SITE = 'https://app.example.com'
    const net = routes({ 'https://www.usapeptidedepot.com/api/orders': () => Response.json(quote()) })
    const req = new Request(`${SITE}/api/orders/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: 'Bearer aaa.bbb.ccc' },
      body: JSON.stringify(updInput({ researchUseAck: false, promoCode: 'SAVE5' })),
    })
    const res = await handleQuoteRequest(req, 'upd', UPD_ENV, 'staging', net.fetchFn)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, totals: { total: 248.5 } })
    expect(net.calls).toHaveLength(1)
    expect(net.calls[0]!.headers?.Authorization).toBe('Bearer aaa.bbb.ccc')
    expect(JSON.parse(net.calls[0]!.body!)).toMatchObject({ dryRun: true, channel: 'app', promoCode: 'SAVE5', items: [{ slug: 'bpc-157-5mg', quantity: 2 }] })
  })

  it("asks again without a code UPD refused (400), and answers with that total and UPD's message", async () => {
    const SITE = 'https://app.example.com'
    const net = routes({
      'https://www.usapeptidedepot.com/api/orders': (init) =>
        JSON.parse(String(init?.body)).promoCode
          ? Response.json({ error: 'bad_request', fields: { promoCode: 'That promo code is not valid.' } }, { status: 400 })
          : Response.json(quote()),
    })
    const req = new Request(`${SITE}/api/orders/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: 'Bearer aaa.bbb.ccc' },
      body: JSON.stringify(updInput({ promoCode: 'NOPE5' })),
    })
    const res = await handleQuoteRequest(req, 'upd', UPD_ENV, 'staging', net.fetchFn)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, totals: { total: 248.5 }, promo: { status: 'refused', message: 'That promo code is not valid.' } })
    expect(net.calls.map((c) => JSON.parse(c.body!).promoCode)).toEqual(['NOPE5', undefined])
  })

  it("passes on UPD's reason for refusing the order, but not a \"too many requests\"", async () => {
    const SITE = 'https://app.example.com'
    const ask = async (reply: Response) => {
      const req = new Request(`${SITE}/api/orders/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: SITE, Authorization: 'Bearer aaa.bbb.ccc' },
        body: JSON.stringify(updInput()),
      })
      const res = await handleQuoteRequest(req, 'upd', UPD_ENV, 'staging', routes({ 'https://www.usapeptidedepot.com/api/orders': () => reply }).fetchFn)
      return { status: res.status, body: await res.json() }
    }
    // UPD's own answer to one bac water (25 December 2026).
    const minimum = 'Reconstitution solution on its own has a 3-vial minimum. Add 2 more vials or another product.'
    expect(await ask(Response.json({ error: 'bad_request', message: 'Order rejected.', fields: { items: minimum } }, { status: 400 }))).toEqual({
      status: 422,
      body: { ok: false, error: 'refused', message: minimum },
    })
    expect(await ask(Response.json({ error: 'rate_limited', message: 'Too many requests.' }, { status: 429 }))).toEqual({ status: 422, body: { ok: false, error: 'refused' } })
  })

  it('places the real order without dryRun', () => {
    const parsed = parseCheckoutRequest(updInput(), 'upd')
    if (!parsed.ok) throw new Error('bad input')
    expect(JSON.parse(buildStoreRequest(parsed.request, 'aaa.bbb.ccc').body)).not.toHaveProperty('dryRun')
    expect(JSON.parse(buildStoreRequest(parsed.request, 'aaa.bbb.ccc', new Date(), { dryRun: true }).body)).toMatchObject({ dryRun: true })
  })
})

describe('parseCartQuote (the cart alone, PCR)', () => {
  it('takes the items with the language, and the payment method, promo code and redeem when chosen', () => {
    expect(parseCartQuote({ cart: true, items: [{ ref: PCR_ID, qty: 2 }], language: 'es' })).toEqual({ ok: true, request: { cart: true, items: [{ ref: PCR_ID, qty: 2 }], language: 'es' } })
    const full = parseCartQuote({ cart: true, items: [{ ref: PCR_ID, qty: 1 }], paymentMethod: 'sinpe', promoCode: 'SAVE10', redeem: { creditUsd: 5 } })
    expect(full.ok && full.request).toMatchObject({ language: 'en', paymentMethod: 'sinpe', promoCode: 'SAVE10', redeem: { creditUsd: 5 } })
  })

  it('refuses an empty cart, an unknown payment method and a promo code that is not one', () => {
    expect(parseCartQuote({ cart: true, items: [] })).toEqual({ ok: false, field: 'items' })
    expect(parseCartQuote({ cart: true, items: [{ ref: PCR_ID, qty: 1 }], paymentMethod: 'cash' })).toEqual({ ok: false, field: 'paymentMethod' })
    expect(parseCartQuote({ cart: true, items: [{ ref: PCR_ID, qty: 1 }], promoCode: 'two words' })).toEqual({ ok: false, field: 'promoCode' })
    expect(parseCartQuote('nope')).toEqual({ ok: false, field: 'body' })
  })
})

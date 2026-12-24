/**
 * A pretend store for clicking through checkout on a local dev server
 * (vite.config.ts serves it only when STORE_CHECKOUT_MOCK is set). It answers the
 * order request the way the stores do (UPD in the shape its own website reads;
 * PCR's quote and order as its developer documented them), the rewards, and
 * ChargX's payment request with a pretend form on the same local server. No
 * order, payment or account call leaves this machine; the one thing read for
 * real is Peptides CR's public product list (read-only), which its order needs
 * to name and price the items (given `products`, those are used and nothing at all is
 * read). Never imported by a Netlify function.
 *
 * Orders it "places" count as paid a few seconds later, so the app's
 * waiting-for-payment state can be seen to finish.
 */
import type { FetchLike, StoreProduct } from './catalogue.ts'
import type { PaymentStore } from './payments.ts'
import { SAMPLE_REWARDS } from '../../src/lib/store/rewardsSample.ts'

/** Fake values for the 'development' environment; not keys for anything. The webhook one lets the app wait for "paid". */
export const MOCK_CHECKOUT_ENV = {
  CHARGX_PUBLISHABLE_KEY: 'local-mock-not-a-key',
  CHARGX_WEBHOOK_SECRET: 'local-mock-not-a-secret',
}

const PCR_PRODUCTS = 'https://peptidescostarica.net/api/products/'

/** A pretend ChargX payment form (served by vite.config.ts in mock mode): Pay or Cancel, then the return page. */
export function mockPaymentFormHtml(search: URLSearchParams): string {
  const safe = (value: string | null) => (value && /^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(value) ? value : '/')
  const success = safe(search.get('success'))
  const cancel = safe(search.get('cancel'))
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pretend payment</title>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:24px;background:#f6f6f6;color:#222}a{display:block;margin-top:12px;padding:14px;border-radius:12px;text-align:center;text-decoration:none;font-weight:700}
.pay{background:#1f4233;color:#fff}.cancel{background:#fff;color:#1f4233;border:1px solid #1f4233}</style></head>
<body><h1>Pretend payment form</h1><p>Local testing only: no card, no money. Order ${(search.get('external_order_id') ?? '').replace(/[^A-Za-z0-9-]/g, '')}</p>
<a class="pay" href="${success}">Pay (test)</a><a class="cancel" href="${cancel}">Cancel</a></body></html>`
}

const PAID_AFTER_MS = 8000

export function mockStore(products?: readonly StoreProduct[]): { fetchFn: FetchLike; payments: PaymentStore } {
  const placedAt = new Map<string, number>()
  let next = 1000

  const fetchFn: FetchLike = async (url, init) => {
    // PCR's public product list: read for real (read-only), so the cart's products can be named and priced.
    if (url === PCR_PRODUCTS && products) {
      const listed = products.map((p) => ({ name: p.name, slug: p.slug, in_stock: true, price: p.price?.amount }))
      return Response.json({ data: { products: listed } })
    }
    if (url === PCR_PRODUCTS) return fetch(PCR_PRODUCTS, { headers: { Accept: 'application/json' } })
    // A token whose first part is "expired" is refused, to try the app's refresh-and-retry.
    const token = init?.headers?.Authorization?.replace(/^Bearer /, '')
    if (token?.startsWith('expired.')) {
      return Response.json({ error: 'Your session has expired. Sign in again.' }, { status: 401 })
    }
    // The rewards: UPD's developer's sample reply (20 November 2026); PCR's has the same shape.
    if (url === 'https://www.usapeptidedepot.com/api/customer/rewards' || url === 'https://catalog.peptidescostarica.net/api/customer/rewards') {
      if (!token) return Response.json({ error: 'That session is not valid. Sign in again.' }, { status: 401 })
      return Response.json(SAMPLE_REWARDS)
    }
    if (url === 'https://catalog.peptidescostarica.net/api/orders/create') return pcrOrder(init?.body ?? '{}')
    // ChargX's payment request: a pretend form on the same local server, which returns to the app's return page.
    if (url.startsWith('https://api.chargx.io/')) {
      const request = JSON.parse(init?.body ?? '{}') as { success_url?: string; cancel_url?: string }
      const origin = new URL(request.success_url ?? 'http://127.0.0.1/').origin
      const form = new URL('/mock-pay.html', origin)
      form.searchParams.set('success', request.success_url ?? '')
      form.searchParams.set('cancel', request.cancel_url ?? '')
      return Response.json({ payment_request: { id: 'mock', checkout_url: form.toString(), isProduction: false } })
    }
    // A store's payment page, asked where it forwards: it doesn't, so it opens full-screen.
    if (init?.method === 'GET') return new Response('', { status: 200 })
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>
    const orderNumber = `USP-MOCK${++next}`
    // A customer named "Refuse" is refused, to see the store's message shown.
    if (body.fullName === 'Refuse') {
      return Response.json({ error: 'bad_request', message: 'Order rejected.', fields: { items: 'One of the products is no longer available.' } }, { status: 400 })
    }
    placedAt.set(orderNumber, Date.now())
    // The shape UPD's own website reads; no payment link (the app starts the ChargX payment itself).
    // A promo code: "BAD" is refused with the store's message (as UPD's website shows it); any other takes 10% off.
    if (body.promoCode === 'BAD') {
      return Response.json({ error: 'bad_request', message: 'Order rejected.', fields: { promoCode: 'That promo code is not valid.' } }, { status: 400 })
    }
    const promo = typeof body.promoCode === 'string' ? 9 : 0
    // Spending rewards (signed in), in the shape of UPD's sample reply: credit first, then points at 3¢, only up
    // to what the order needs; more than the balance is refused as UPD does (no order is created).
    const redeem = token && typeof body.redeem === 'object' && body.redeem !== null ? (body.redeem as { points?: number; creditUsd?: number; rewards?: string[] }) : undefined
    const sample = SAMPLE_REWARDS.data
    const rewardIds = (redeem?.rewards ?? []).filter((id) => sample.rewards.some((r) => r.id === id))
    const rewardPoints = rewardIds.reduce((sum, id) => sum + (sample.rewards.find((r) => r.id === id)?.points ?? 0), 0)
    if ((redeem?.points ?? 0) + rewardPoints > sample.points.balance || (redeem?.creditUsd ?? 0) > sample.storeCreditUsd) {
      return Response.json({ error: 'bad_request', message: 'Order rejected.', fields: { redeem: 'Not enough points for that.' } }, { status: 400 })
    }
    let left = 90 - promo
    const creditUsd = Math.min(redeem?.creditUsd ?? 0, left)
    left -= creditUsd
    const points = Math.min(redeem?.points ?? 0, Math.ceil(left / 0.03))
    const pointsValue = Math.min(left, Math.round(points * 0.03 * 100) / 100)
    left = Math.round((left - pointsValue) * 100) / 100
    const rewards = redeem ? { tierDiscount: 0, freeDeliveryBy: null, rewards: rewardIds, rewardPoints, points, pointsValue, creditUsd } : null
    const discount = Math.round((90 - left) * 100) / 100
    const grandTotal = Math.round((90 - discount) * 100) / 100
    // UPD's price check (18 December 2026): the same numbers in its quote's shape, at the top level; nothing is kept.
    if (body.dryRun === true) {
      placedAt.delete(orderNumber)
      const promoCode = typeof body.promoCode === 'string' ? body.promoCode : null
      return Response.json({
        ok: true,
        dryRun: true,
        totalUsd: grandTotal,
        shippingUsd: 0,
        pricing: {
          subtotal: 90,
          volumeDiscount: 0,
          dealSaving: 0,
          deal: null,
          promoDiscount: promo,
          promoCode,
          businessDiscount: 0,
          shipping: 0,
          protection: 0,
          rewardsDiscount: Math.round((discount - promo) * 100) / 100,
          giftCard: 0,
          cardFee: 0,
          total: grandTotal,
        },
        rewards,
        giftCard: null,
        items: [],
      })
    }
    return Response.json(
      {
        data: {
          // UPD leaves `payment` out when nothing is left to pay.
          ...(grandTotal > 0 ? { payment: { token: 'mock', expiresInSeconds: 1800 } } : {}),
          order: {
            orderNumber,
            status: 'pending',
            subtotal: 90,
            discountTotal: discount,
            shippingTotal: 0,
            grandTotal,
            currency: 'USD',
            promoCode: typeof body.promoCode === 'string' ? body.promoCode : null,
            rewards,
          },
        },
      },
      { status: 201 },
    )
  }

  /**
   * PCR's quote and order, in the shapes its developer documented (27 November 2026): a quote with $5 shipping and
   * the credit, then the points, taken off; then the order with pay-page tokens. A customer named "Refuse" gets a
   * 409 redeem_refused.
   */
  function pcrOrder(raw: string): Response {
    const body = JSON.parse(raw) as { dryRun?: boolean; redeem?: { creditUsd?: number; points?: number }; order?: Record<string, unknown> }
    const order = body.order ?? {}
    if (order.customer_name === 'Refuse') {
      return Response.json({ error: 'redeem_refused', message: 'No tenés suficientes puntos para eso.' }, { status: 409 })
    }
    const items = Array.isArray(order.items) ? (order.items as { qty?: number; price?: number }[]) : []
    const shelf = Math.round(items.reduce((sum, i) => sum + (i.qty ?? 0) * (i.price ?? 0), 0) * 100) / 100
    const shipping = 5
    const before = shelf + shipping
    const credit = Math.min(body.redeem?.creditUsd ?? 0, before)
    const pointsValue = Math.min(Math.round((body.redeem?.points ?? 0) * 0.03 * 100) / 100, before - credit)
    const total = Math.round((before - credit - pointsValue) * 100) / 100
    const rate = 444.1
    const pricing = { totalUsd: before, totalCrc: Math.round(before * rate) }
    const rewards = credit || pointsValue ? { creditUsd: credit, points: body.redeem?.points ?? 0, pointsValue } : null
    if (body.dryRun) {
      return Response.json({ totalUsd: total, totalCrc: Math.round(total * rate), shippingUsd: shipping, shippingCrc: Math.round(shipping * rate), exchangeRate: rate, pricing, rewards })
    }
    if (order.total_usd !== pricing.totalUsd) return Response.json({ error: 'price_changed', pricing }, { status: 409 })
    const number = typeof order.order_number === 'string' ? order.order_number : `APP-MOCK${++next}`
    placedAt.set(number, Date.now())
    const method = order.payment_method
    return Response.json({
      ok: true,
      orderNumber: number,
      totalUsd: total,
      totalCrc: Math.round(total * rate),
      rewards,
      ...(method === 'card' ? { paymentToken: 'mock-pay-token' } : method === 'sinpe' || method === 'bank_transfer' ? { bankPaymentToken: 'mock-bank-token' } : {}),
    })
  }

  const payments: PaymentStore = {
    get: async (orderNumber) => {
      const at = placedAt.get(orderNumber)
      return at !== undefined && Date.now() - at > PAID_AFTER_MS ? { paidAt: new Date().toISOString(), eventId: 'mock' } : null
    },
    set: async () => {},
  }
  return { fetchFn, payments }
}

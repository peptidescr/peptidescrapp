/**
 * Peptides CR app orders, as its developer documented them (27 November 2026): POST
 * https://catalog.peptidescostarica.net/api/orders/create with the signed-in customer's Supabase token
 * (`channel: "app"` without one is refused, 401 sign_in_required).
 *
 *   1. A quote: the order with `dryRun: true`. Nothing is saved. It answers `{ totalUsd, totalCrc, shippingUsd,
 *      shippingCrc, exchangeRate, pricing, rewards }`: totalUsd/totalCrc are what the customer pays after the tier
 *      discount, free delivery, credit and points; `pricing.totalUsd/totalCrc` is the price before rewards.
 *   2. The order: the same body without dryRun, with `order.total_usd/total_crc` set to the quote's `pricing`
 *      totals. PCR checks them against the shelf price and applies the rewards itself. 409 price_changed means PCR's
 *      exchange rate refreshed in between (about hourly): a fresh quote, then the order with its totals (done once).
 *      Since 17 December 2026 PCR's 409 can carry a sentence in `error` instead of the code; see isPriceChanged.
 *
 * The reply has `orderNumber`, `totalUsd`, `totalCrc`, `rewards`, and `paymentToken` (card: PCR's pay-card page)
 * or `bankPaymentToken` (SINPE or bank transfer: its pay-bank page). Errors: 400 with `fields`, 401, 403
 * bot_check, 429 rate_limited, 400 redeem_wrong_email, 409 redeem_refused (a message to show), 409
 * redeem_changed (the balance moved between quote and order).
 *
 * PCR has no test mode for orders: one placed from staging is a real order its staff see, and its pay pages take
 * real money. The quote is the safe test.
 *
 * Items name the product as PCR's `products.product` column, "exactly". The public product list has no such
 * field, so the quote is sent with our catalogue's name ("GLPTZ 10 mg"), which PCR's quote matches loosely, and it
 * answers with its exact name in `pricing.items` ("GLPTZ 10mg", seen 28 November 2026). PCR's deals apply only to
 * exact names, so when a name differs the app quotes again with PCR's names; the real order sends only the
 * customer's products, with PCR's exact names (pcrExactNames). The quote also lists a free BAC water gift
 * line; PCR's server adds that to the order itself and ignores one sent (its developer, 1 December 2026).
 */
import { randomUUID } from 'node:crypto'
import { fetchPcrList, type DealName, type FetchLike, type StoreProduct } from './catalogue.ts'
import type { CartQuoteRequest, CheckoutRequest, OrderDiscount, OrderTotals, PromoAnswer, Redeem } from './checkout.ts'
import { readRewardsApplied } from './checkout.ts'

export const PCR_API = 'https://catalog.peptidescostarica.net'
const ORDERS_URL = `${PCR_API}/api/orders/create`
/** The research-use statement the customer ticks, as PCR names its version. */
export const RESEARCH_ACK_VERSION = '2026-09-research-only'
const QUOTE_TIMEOUT_MS = 8_000
const ORDER_TIMEOUT_MS = 12_000
const PAY_TOKEN = /^[A-Za-z0-9._~-]{8,500}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function money(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100_000_000 ? value : undefined
}

/** PCR's answers may come bare or as `{ data: {...} }`. */
function payload(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) return {}
  return isRecord(body.data) ? body.data : body
}

/** Spaces and case don't count: "GLPTZ 10 mg" and "GLPTZ 10mg" are the same product. */
function squash(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '')
}

/**
 * Our items with PCR's exact product names, from the quote's `pricing.items` (PCR matches names loosely when quoting
 * but saves an order by its exact name). An item PCR didn't name back keeps ours; items PCR added itself (a free
 * gift) aren't copied, since PCR adds them to the order again.
 */
export function pcrExactNames<T extends { product: string }>(items: T[], pricing: unknown): T[] {
  const named = isRecord(pricing) && Array.isArray(pricing.items) ? pricing.items : []
  const exact = new Map<string, string>()
  for (const item of named) {
    if (isRecord(item) && typeof item.product === 'string' && item.product.trim() && item.product.length <= 200) {
      if (!exact.has(squash(item.product))) exact.set(squash(item.product), item.product)
    }
  }
  return items.map((item) => ({ ...item, product: exact.get(squash(item.product)) ?? item.product }))
}

/** The name the quote takes for one of our products (PCR answers with its exact one). */
export function pcrItemName(product: StoreProduct): string {
  return product.name
}

/** A fresh order number in PCR's app format: "APP-" and 6–64 letters, digits or dashes. */
export function newPcrOrderNumber(): string {
  return `APP-${randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`
}

export type PcrOrderResult =
  | { kind: 'placed'; orderNumber: string; totals?: OrderTotals; paymentUrl?: string }
  /**
   * No order exists: invalid items, a refusal with PCR's message, or the quote couldn't be had. `status`: PCR's own
   * 4xx, when it refused (a bad promo code is a 400).
   */
  | { kind: 'refused'; message?: string; field?: string; reason?: string; status?: number }
  | { kind: 'unauthorized' }
  /**
   * The order request got no clear answer: it may exist, so the app must not simply retry. `reason`: which way, short
   * and with no customer data (e.g. "pcr-timeout", "pcr-500", "pcr-no-order-number (keys: ok,order)"), sent back in
   * the reply so a failed try can be diagnosed from the browser.
   */
  | { kind: 'unconfirmed'; reason: string }

/** PCR's message for a refusal: a field's message says most, then `message`, then an `error` that is a sentence. */
function refusalMessage(body: unknown): string | undefined {
  const b = payload(body)
  // eslint-disable-next-line no-control-regex
  const clean = (v: unknown) => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, 300) : undefined)
  const fieldMessage = isRecord(b.fields) ? Object.values(b.fields).find((v) => typeof v === 'string' && v.trim()) : undefined
  const error = typeof b.error === 'string' && /\s/.test(b.error.trim()) ? b.error : undefined
  return clean(fieldMessage) ?? clean(b.message) ?? clean(error)
}

/** PCR's code: `errorCode` when it sends one (17 December 2026, with a sentence in `error`), else `error`. */
function errorCode(body: unknown): string | undefined {
  const b = payload(body)
  if (typeof b.errorCode === 'string' && b.errorCode.trim()) return b.errorCode
  return typeof b.error === 'string' ? b.error : undefined
}

interface Pricing {
  totalUsd: number
  totalCrc: number
}

function readPricing(value: unknown): Pricing | undefined {
  if (!isRecord(value)) return undefined
  const totalUsd = money(value.totalUsd)
  const totalCrc = money(value.totalCrc)
  return totalUsd !== undefined && totalCrc !== undefined ? { totalUsd, totalCrc } : undefined
}

export function payCardUrl(orderNumber: string, token: string, lang: 'es' | 'en'): string {
  return `${PCR_API}/pay-card?order=${encodeURIComponent(orderNumber)}&token=${encodeURIComponent(token)}&lang=${lang}`
}

export function payBankUrl(token: string, lang: 'es' | 'en'): string {
  return `${PCR_API}/pay-bank?lang=${lang}#${encodeURIComponent(token)}`
}

/**
 * The order body PCR documents, with `dryRun` for a quote and the quote's pricing for the real thing. A cart quote
 * (no details yet) sends only what PCR's developer listed (18 December 2026): `channel`, `dryRun`, the items, and the
 * payment method, promo code and redeem when chosen. The promo code goes in `order` as `promo_code`, next to
 * `payment_method` (where PCR wants it isn't confirmed; the quote shows whether it applied).
 */
export function buildPcrOrderBody(
  request: CheckoutRequest | CartQuoteRequest,
  items: { product: string; qty: number; price: number }[],
  orderNumber: string,
  pricing: Pricing | null,
): Record<string, unknown> {
  const redeem: Redeem | undefined = request.redeem
  const redeemBody = redeem ? { redeem: { points: redeem.points ?? 0, creditUsd: redeem.creditUsd ?? 0, rewards: redeem.rewards ?? [] } } : {}
  const promo = request.promoCode ? { promo_code: request.promoCode } : {}
  if ('cart' in request) {
    return {
      channel: 'app',
      dryRun: true,
      ...redeemBody,
      order: { items, ...(request.paymentMethod ? { payment_method: request.paymentMethod } : {}), ...promo },
    }
  }
  const { customer } = request
  const { line1, line2, city, region, postalCode } = customer.address
  return {
    channel: 'app',
    ...(pricing ? {} : { dryRun: true }),
    ...(request.ref ? { referralCode: request.ref } : {}),
    ...redeemBody,
    order: {
      order_number: orderNumber,
      customer_name: customer.name,
      customer_email: customer.email,
      customer_phone: customer.phone,
      customer_id_number: request.idNumber ?? '',
      shipping_address: [line1, line2, city, region, postalCode].filter(Boolean).join(', '),
      payment_method: request.paymentMethod,
      currency: 'USD',
      items,
      total_usd: pricing?.totalUsd ?? 0,
      total_crc: pricing?.totalCrc ?? 0,
      research_ack: { accepted: true, version: RESEARCH_ACK_VERSION },
      lang: request.language,
      ...promo,
    },
  }
}

async function post(fetchFn: FetchLike, token: string, body: Record<string, unknown>, timeoutMs: number) {
  const response = await fetchFn(ORDERS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const json: unknown = await response.json().catch(() => null)
  return { status: response.status, json }
}

/** PCR's 409 codes that aren't about the price; at the order step they stay refusals. */
const REDEEM_CODES = new Set(['redeem_refused', 'redeem_changed'])

/**
 * Whether the order step's answer says the price moved. PCR documented `409 { error: "price_changed" }`; on 17
 * December 2026 its `error` was a sentence instead ("Los precios cambiaron mientras el carrito estaba abierto. Revise
 * el nuevo total."), so the app stopped quoting again. Any 409 that isn't a redeem code now counts.
 */
function isPriceChanged(status: number, json: unknown): boolean {
  if (status !== 409) return false
  const b = payload(json)
  return ![b.error, b.errorCode, b.code, b.error_code].some((c) => typeof c === 'string' && REDEEM_CODES.has(c))
}

/**
 * Why PCR refused with price_changed, for diagnosis: the totals and items we sent against PCR's, the reply's field
 * names, and its money figures (product names, quantities and prices only; no customer data).
 */
function priceChangedReason(attempt: number, items: { product: string; qty: number; price: number }[], sent: Pricing, body: Record<string, unknown>): string {
  const list = (raw: unknown) =>
    Array.isArray(raw)
      ? raw
          .filter(isRecord)
          .slice(0, 8)
          .map((i) => `${String(i.product ?? '?').slice(0, 40)}x${String(i.qty ?? '?')}@${String(i.price ?? '?')}`)
          .join(', ')
      : 'none'
  const theirs = isRecord(body.pricing) ? body.pricing : {}
  const fresh = readPricing(theirs) ?? readPricing(body)
  const figures = (record: Record<string, unknown>, prefix: string) =>
    Object.entries(record)
      .filter(([k, v]) => typeof v === 'number' && /total|price|amount|usd|crc|rate|discount|deal|promo|shipping|saving/i.test(k))
      .slice(0, 8)
      .map(([k, v]) => `${prefix}${k.slice(0, 30)}=${String(v)}`)
  const money = [...figures(body, ''), ...figures(theirs, 'pricing.')].join(',')
  const keys = [...Object.keys(body), ...Object.keys(theirs).map((k) => `pricing.${k}`)].slice(0, 16).join(',')
  return `pcr-price_changed (try ${attempt + 1}; sent ${sent.totalUsd}/${sent.totalCrc} [${list(items)}]; pcr ${fresh ? `${fresh.totalUsd}/${fresh.totalCrc}` : 'no totals'} [${list(theirs.items)}]; keys: ${keys}${money ? `; ${money}` : ''})`
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>]/g, ' ')
    .slice(0, 600)
}

/**
 * An order answer outside 2xx/4xx (a PCR server error), for diagnosis: PCR's own error code and message if it sent
 * any, and the items we sent (product names, quantities and prices only; no customer data).
 */
export function serverErrorReason(status: number, json: unknown, items: { product: string; qty: number; price: number }[]): string {
  const b = payload(json)
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined)
  const said = [text(b.error), text(b.message), text(b.detail), text(b.hint)].filter(Boolean).join(' | ')
  const sent = items
    .slice(0, 8)
    .map((i) => `${i.product.slice(0, 40)}x${i.qty}@${i.price}`)
    .join(', ')
  return `pcr-${status} (${said ? `pcr said: ${said}` : json === null ? 'no JSON body' : `keys: ${Object.keys(b).slice(0, 12).join(',')}`}; sent [${sent}])`
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .slice(0, 600)
}

/**
 * A refusal or sign-in problem from either request (no order was created for any of these). The reason names the
 * step ("pcr-quote-400-…" or "pcr-order-400-…") and, when PCR objects to the items, the product names sent (names
 * and quantities only; no customer data).
 */
function readFailure(status: number, json: unknown, step: 'quote' | 'order', items: { product: string; qty: number }[]): PcrOrderResult | undefined {
  if (status === 401) return { kind: 'unauthorized' }
  if (status >= 400 && status < 500 && errorCode(json) !== 'price_changed') {
    const fields = payload(json).fields
    const field = isRecord(fields) ? Object.keys(fields)[0] : undefined
    console.error(`orders: pcr ${step} refused (${status} ${errorCode(json) ?? 'no code'}${field ? `, field ${field.slice(0, 40)}` : ''})`)
    const code = (errorCode(json) ?? 'no-code').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)
    const sent =
      field === 'items'
        ? ` (sent [${items
            .slice(0, 8)
            .map((i) => `${i.product.slice(0, 60)}x${i.qty}`)
            .join(', ')}])`
            // eslint-disable-next-line no-control-regex
            .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
        : ''
    const reason = `pcr-${step}-${status}-${code}${sent}`.slice(0, 600)
    return { kind: 'refused', message: refusalMessage(json), ...(field ? { field } : {}), reason, status }
  }
  return undefined
}

/** A `dryRun` quote: PCR's answer and its pricing totals, or why there is none (nothing is saved either way). */
async function getQuote(
  fetchFn: FetchLike,
  request: CheckoutRequest | CartQuoteRequest,
  items: { product: string; qty: number; price: number }[],
  orderNumber: string,
  token: string,
): Promise<{ quote: Record<string, unknown>; pricing: Pricing } | PcrOrderResult> {
  let quote: Record<string, unknown>
  try {
    const { status, json } = await post(fetchFn, token, buildPcrOrderBody(request, items, orderNumber, null), QUOTE_TIMEOUT_MS)
    const failed = readFailure(status, json, 'quote', items)
    if (failed) return failed
    if (status < 200 || status >= 300) {
      console.error(`orders: pcr quote answered ${status}`)
      return { kind: 'refused', reason: `pcr-quote-${status}` }
    }
    quote = payload(json)
  } catch (err) {
    console.error('orders: pcr quote failed:', err instanceof Error ? err.name : 'error')
    return { kind: 'refused' }
  }
  const pricing = readPricing(quote.pricing)
  if (!pricing) {
    console.error('orders: pcr quote has no pricing totals')
    return { kind: 'refused', reason: 'pcr-quote-no-pricing' }
  }
  return { quote, pricing }
}

/**
 * Quotes and places a Peptides CR app order. Prices and names come from PCR's own product list, read here, never
 * from the app.
 */
interface Quoted {
  quote: Record<string, unknown>
  pricing: Pricing
  /** The customer's products with PCR's exact names, as the order sends them. */
  items: { product: string; qty: number; price: number }[]
  orderNumber: string
  deal?: DealName
}

/**
 * The quote an order is placed with: names and prices from PCR's own list (never from the app), then a `dryRun`.
 * Nothing is saved.
 */
async function quoteForOrder(fetchFn: FetchLike, request: CheckoutRequest | CartQuoteRequest, token: string): Promise<Quoted | PcrOrderResult> {
  let list: { products: StoreProduct[]; deal?: DealName }
  try {
    list = await fetchPcrList(fetchFn)
  } catch (err) {
    console.error('orders: pcr product list failed:', err instanceof Error ? err.message : 'error')
    return { kind: 'refused' }
  }
  const byRef = new Map(list.products.filter((p) => p.orderRef).map((p) => [p.orderRef!, p]))
  const items: { product: string; qty: number; price: number }[] = []
  for (const { ref, qty } of request.items) {
    const product = byRef.get(ref)
    if (!product?.price || product.price.currency !== 'USD') return { kind: 'refused', field: 'items' }
    items.push({ product: pcrItemName(product), qty, price: product.price.amount })
  }

  const orderNumber = newPcrOrderNumber()
  const quoted = await getQuote(fetchFn, request, items, orderNumber, token)
  if ('kind' in quoted) return quoted
  let { quote, pricing } = quoted
  // Only the customer's products, with PCR's exact names; PCR adds its free gift itself (and ignores one sent).
  const exact = pcrExactNames(items, quote.pricing)
  if (exact.some((item, i) => item.product !== items[i]!.product)) {
    // PCR prices a loosely named item but applies its deals only by exact name: "GHK-Cu 100 mg" ×2 was quoted at $200,
    // and the order, sent as "GHK-CU 100mg", was checked against $180 with the Deal of the Week's $20 off (409, 17
    // December 2026). So quote again with PCR's names before placing; the quote saves nothing.
    const again = await getQuote(fetchFn, request, exact, orderNumber, token)
    if ('kind' in again) return again
    ;({ quote, pricing } = again)
  }
  return { quote, pricing, items: pcrExactNames(exact, quote.pricing), orderNumber, ...(list.deal ? { deal: list.deal } : {}) }
}

const cents = (n: number) => Math.round(n * 100) / 100

/**
 * The totals of PCR's quote, line by line, so the customer sees each discount: products (`pricing.subtotal`), the
 * volume discount (`volumeDiscountAmount`, `volumeDiscountPct`), the deal (`promoDiscount`, named after the list's
 * deal when `dealOffer` says one applied: "spend" on 17 December 2026), other savings (`businessSavings`), shipping,
 * then points and credit (`pricing.totalUsd` less `totalUsd`) and the total. `total` replaces the quote's when the
 * order's own reply gives one. Lines that don't add up to the total are left out rather than shown wrong.
 *
 * A promo code (`order.promo_code`, PCR's developer, 21 December 2026): "If the code wins you get
 * pricing.promoApplied: true and the saving in pricing.promoDiscount. With a deal running too, the bigger saving wins,
 * never both. If the deal wins, promoApplied is false and promoDiscount shows the deal's saving."
 *
 * The card fee isn't in `totalUsd` (PCR adds it on its card page). Since 21 December 2026 the quote has `cardFee: {
 * pct, feeUsd, feeCrc, totalUsd, totalCrc, applies }`, `applies` when paying by card, and "card is charged in USD, so
 * cardFee.totalUsd is the exact one": then it's the total shown, with the fee as its own line.
 */
export function pcrTotals(quote: Record<string, unknown>, deal: DealName | undefined, lang: 'es' | 'en', total?: number, promoCode?: string): OrderTotals | undefined {
  const beforeFee = total ?? money(quote.totalUsd)
  if (beforeFee === undefined) return undefined
  const p = isRecord(quote.pricing) ? quote.pricing : {}
  const fee = pcrCardFee(quote.cardFee ?? p.cardFee, beforeFee)
  const charged = fee ? fee.totalUsd : beforeFee
  const totals: OrderTotals = { currency: 'USD', total: charged, ...(fee ? { cardFee: fee.feeUsd } : {}) }
  const shipping = money(quote.shippingUsd) ?? money(p.shipping)
  if (shipping !== undefined) totals.shipping = shipping
  const beforeRewards = money(p.totalUsd) ?? money(p.total)
  if (beforeRewards !== undefined && beforeRewards - beforeFee >= 0.01) totals.discount = cents(beforeRewards - beforeFee)
  const applied = readRewardsApplied(quote.rewards)
  if (applied) totals.rewards = applied

  const goods = money(p.subtotal)
  if (goods === undefined) return totals
  const discounts: OrderDiscount[] = []
  const volume = money(p.volumeDiscountAmount)
  if (volume) {
    const percent = money(p.volumeDiscountPct)
    discounts.push({ kind: 'volume', amount: cents(volume), ...(percent ? { percent } : {}) })
  }
  const promo = money(p.promoDiscount)
  if (promo) {
    if (p.promoApplied === true) {
      // The customer's code won over any deal.
      discounts.push({ kind: 'promo', amount: cents(promo), ...(promoCode ? { name: promoCode } : {}) })
    } else if (dealApplied(p)) {
      const name = dealLabel(deal, lang)
      discounts.push({ kind: 'deal', amount: cents(promo), ...(name ? { name } : {}) })
    } else {
      discounts.push({ kind: 'other', amount: cents(promo) })
    }
  }
  const other = money(p.businessSavings)
  if (other) discounts.push({ kind: 'other', amount: cents(other) })
  const lines = goods - discounts.reduce((sum, d) => sum + d.amount, 0) + (shipping ?? 0) - (totals.discount ?? 0) + (totals.cardFee ?? 0)
  if (Math.abs(lines - charged) >= 0.01) {
    console.error(`orders: pcr quote lines don't add up (${cents(lines)} against ${charged}); shown without them`)
    return totals
  }
  return { ...totals, goods, ...(discounts.length ? { discounts } : {}) }
}

/**
 * PCR's card fee when it applies (paying by card): the fee and the card's total, kept only when they agree with the
 * total before the fee (a stale fee, e.g. the quote's against a placed order's different total, isn't shown).
 * Read at the quote's top level, or in `pricing` (PCR's developer said only "the quote now has cardFee").
 */
function pcrCardFee(value: unknown, beforeFee: number): { feeUsd: number; totalUsd: number } | undefined {
  if (!isRecord(value) || value.applies !== true) return undefined
  const feeUsd = money(value.feeUsd)
  const totalUsd = money(value.totalUsd)
  if (!feeUsd || totalUsd === undefined) return undefined
  if (Math.abs(beforeFee + feeUsd - totalUsd) >= 0.01) {
    console.error(`orders: pcr card fee doesn't add up (${beforeFee} + ${feeUsd} against ${totalUsd}); shown without it`)
    return undefined
  }
  return { feeUsd: cents(feeUsd), totalUsd }
}

/** Whether PCR's deal made the `promoDiscount` (`dealOffer`, "spend" on 17 December 2026) rather than a code. */
function dealApplied(pricing: Record<string, unknown>): boolean {
  return pricing.promoApplied !== true && typeof pricing.dealOffer === 'string' && pricing.dealOffer.trim() !== ''
}

/** The deal's name in the order's language, from PCR's product list. */
function dealLabel(deal: DealName | undefined, lang: 'es' | 'en'): string | undefined {
  return lang === 'es' ? (deal?.es ?? deal?.en) : (deal?.en ?? deal?.es)
}

/**
 * The totals PCR would charge for this order, from a quote (nothing is saved), for the app to show before placing it.
 * `promo`: the customer's code wasn't used because the deal saved more (PCR's rule, 21 December 2026: "the bigger
 * saving wins, never both"), so the app can say so under the code.
 */
export async function quotePcrOrder(
  fetchFn: FetchLike,
  request: CheckoutRequest | CartQuoteRequest,
  token: string,
): Promise<{ kind: 'quoted'; totals: OrderTotals; promo?: PromoAnswer } | PcrOrderResult> {
  const quoted = await quoteForOrder(fetchFn, request, token)
  if ('kind' in quoted) return quoted
  const totals = pcrTotals(quoted.quote, quoted.deal, request.language, undefined, request.promoCode)
  if (!totals) return { kind: 'refused', reason: 'pcr-quote-no-total' }
  const p = isRecord(quoted.quote.pricing) ? quoted.quote.pricing : {}
  if (request.promoCode && dealApplied(p) && money(p.promoDiscount)) {
    const deal = dealLabel(quoted.deal, request.language)
    return { kind: 'quoted', totals, promo: { status: 'deal-better', ...(deal ? { deal } : {}) } }
  }
  return { kind: 'quoted', totals }
}

/**
 * Quotes and places a Peptides CR app order. Prices and names come from PCR's own product list, read here, never
 * from the app.
 */
export async function placePcrOrder(fetchFn: FetchLike, request: CheckoutRequest, token: string): Promise<PcrOrderResult> {
  const quoted = await quoteForOrder(fetchFn, request, token)
  if ('kind' in quoted) return quoted
  let { quote, pricing, items } = quoted
  const { orderNumber, deal } = quoted

  let placed: Record<string, unknown> | undefined
  for (let attempt = 0; attempt < 2 && !placed; attempt++) {
    let status: number
    let json: unknown
    try {
      ;({ status, json } = await post(fetchFn, token, buildPcrOrderBody(request, items, orderNumber, pricing), ORDER_TIMEOUT_MS))
    } catch (err) {
      // A timeout can land after PCR created the order.
      const name = err instanceof Error ? err.name : 'error'
      console.error('orders: pcr order request failed:', name)
      return { kind: 'unconfirmed', reason: name === 'TimeoutError' ? 'pcr-timeout' : `pcr-request-${name.slice(0, 40)}` }
    }
    if (isPriceChanged(status, json)) {
      // PCR's exchange rate refreshed (about hourly) between the quote and the order: quote again, as PCR's
      // developer said, and place with the new quote's totals. Nothing was saved. Logged each time, with figures.
      const reason = priceChangedReason(attempt, items, pricing, payload(json))
      console.error(`orders: ${reason}`)
      if (attempt === 1) return { kind: 'refused', message: refusalMessage(json), reason }
      const again = await getQuote(fetchFn, request, items, orderNumber, token)
      if ('kind' in again) return again
      ;({ quote, pricing } = again)
      items = pcrExactNames(items, quote.pricing)
      continue
    }
    const failed = readFailure(status, json, 'order', items)
    if (failed) return failed
    if (status < 200 || status >= 300) {
      const reason = serverErrorReason(status, json, items)
      console.error(`orders: ${reason}`)
      return { kind: 'unconfirmed', reason }
    }
    placed = payload(json)
  }
  if (!placed) return { kind: 'unconfirmed', reason: 'pcr-no-reply' }

  const confirmed = typeof placed.orderNumber === 'string' && /^[A-Za-z0-9-]{3,64}$/.test(placed.orderNumber) ? placed.orderNumber : undefined
  if (!confirmed) {
    // The reply's top-level field names only (never values), to see where PCR put the order number.
    const keys = (raw: unknown) => (isRecord(raw) ? Object.keys(raw).slice(0, 12).join(',').replace(/[^A-Za-z0-9_,]/g, '') : typeof raw)
    const reason = `pcr-no-order-number (keys: ${keys(placed)})`.slice(0, 200)
    console.error(`orders: ${reason}`)
    return { kind: 'unconfirmed', reason }
  }
  const total = money(placed.totalUsd) ?? money(quote.totalUsd)
  const result: PcrOrderResult & { kind: 'placed' } = { kind: 'placed', orderNumber: confirmed }
  const lang = request.language
  // The quote's lines (the deal by name), with the order's own total, rewards and card fee (when it sends them).
  const totals = pcrTotals({ ...quote, rewards: placed.rewards ?? quote.rewards, cardFee: placed.cardFee ?? quote.cardFee }, deal, lang, total, request.promoCode)
  if (totals) result.totals = totals
  if (request.paymentMethod === 'card' && typeof placed.paymentToken === 'string' && PAY_TOKEN.test(placed.paymentToken)) {
    result.paymentUrl = payCardUrl(confirmed, placed.paymentToken, lang)
  } else if (
    (request.paymentMethod === 'sinpe' || request.paymentMethod === 'bank_transfer') &&
    typeof placed.bankPaymentToken === 'string' &&
    PAY_TOKEN.test(placed.bankPaymentToken)
  ) {
    result.paymentUrl = payBankUrl(placed.bankPaymentToken, lang)
  } else if (request.paymentMethod !== 'whatsapp' && total !== 0) {
    console.error(`orders: pcr ${request.paymentMethod} order reply has no payment token`)
  }
  return result
}

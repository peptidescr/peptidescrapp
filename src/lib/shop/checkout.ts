/**
 * Guest checkout from the app's side (Part B, phase B1). The app sends the
 * cart and the customer's details to /api/orders (netlify/lib/checkout.ts),
 * which places the order with the store; a card order comes back with the
 * store's payment link, and the card is typed there, never here.
 *
 * The rules below mirror the server's so the form can point at a mistake
 * before sending; the server checks everything again.
 */
import type { BrandId } from '../../brand'
import type { Locale } from '../units'
import { readLines, type CartLine } from './cart'
import type { ShopCurrency } from './catalogue'
import { isRecord } from '../untrusted'

export type PaymentMethod = 'card' | 'sinpe' | 'bank_transfer' | 'whatsapp'
const METHODS: readonly PaymentMethod[] = ['card', 'sinpe', 'bank_transfer', 'whatsapp']

export interface CheckoutForm {
  name: string
  phone: string
  email: string
  /** PCR: the customer's ID number (cédula, DIMEX or passport), which the Costa Rican courier needs. */
  idNumber: string
  line1: string
  line2: string
  city: string
  /** Province (PCR) or two-letter state (UPD). */
  region: string
  postalCode: string
  paymentMethod: PaymentMethod
  researchUseAck: boolean
  /** PCR: news and offers by WhatsApp. UPD: texts, and calls. Unticked unless the customer ticks them; never remembered. */
  marketingConsent: boolean
  smsConsent: boolean
  callConsent: boolean
}

export type CheckoutField = 'name' | 'phone' | 'email' | 'idNumber' | 'line1' | 'city' | 'region' | 'postalCode' | 'paymentMethod' | 'researchUseAck'

export function emptyCheckoutForm(brand: BrandId): CheckoutForm {
  return {
    name: '',
    // Costa Rica's code to start from; PCR's store needs the number in international form.
    phone: brand === 'pcr' ? '+506 ' : '',
    email: '',
    idNumber: '',
    line1: '',
    line2: '',
    city: '',
    region: '',
    postalCode: '',
    paymentMethod: 'card',
    researchUseAck: false,
    marketingConsent: false,
    smsConsent: false,
    callConsent: false,
  }
}

/** The payment methods each store takes in the app: UPD cards only; PCR also SINPE, a bank transfer, or WhatsApp. */
export function paymentMethodsFor(brand: BrandId): PaymentMethod[] {
  return brand === 'pcr' ? [...METHODS] : ['card']
}

/** Methods paid on the store's own page after the order: a card, or (PCR) SINPE or a bank transfer. */
export function paidOnStorePage(method: PaymentMethod): boolean {
  return method !== 'whatsapp'
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/
/** The server's check: 5–20 letters or digits once spaces, dots and dashes are taken out. */
const ID_NUMBER = /^[A-Za-z0-9]{5,20}$/

function cleanIdNumber(value: string): string {
  return value.replace(/[\s.-]/g, '')
}

/** The first field that needs fixing, in the order the form shows them; null when it can be sent. */
export function firstInvalidField(form: CheckoutForm, brand: BrandId): CheckoutField | null {
  if (form.name.trim().length < 2) return 'name'
  const phone = form.phone.trim()
  const digits = phone.replace(/\D/g, '')
  if (!/^\+?[\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15 || (brand === 'pcr' && !phone.startsWith('+'))) {
    return 'phone'
  }
  if (!EMAIL.test(form.email.trim())) return 'email'
  if (brand === 'pcr' && !ID_NUMBER.test(cleanIdNumber(form.idNumber))) return 'idNumber'
  if (!form.line1.trim()) return 'line1'
  if (!form.city.trim()) return 'city'
  if (brand === 'upd') {
    if (!/^[A-Za-z]{2}$/.test(form.region.trim())) return 'region'
    if (!/^\d{5}(-\d{4})?$/.test(form.postalCode.trim())) return 'postalCode'
  }
  if (!paymentMethodsFor(brand).includes(form.paymentMethod)) return 'paymentMethod'
  if (!form.researchUseAck) return 'researchUseAck'
  return null
}

/** What the store applied from the customer's rewards (UPD's `order.rewards`). */
interface RewardsApplied {
  pointsUsed?: number
  pointsValueUsd?: number
  creditUsd?: number
  tierDiscountUsd?: number
  rewards?: string[]
  rewardPoints?: number
  /** What made delivery free: the tier, or the free-delivery reward bought with points. */
  freeDeliveryBy?: 'tier' | 'points'
}

/** A discount the store took off the products: its deal (by name when known), the volume discount, or another. */
export interface OrderDiscount {
  /** 'promo': the customer's promo code, named by the code. */
  kind: 'deal' | 'volume' | 'promo' | 'other'
  amount: number
  name?: string
  percent?: number
}

export interface OrderTotals {
  currency: ShopCurrency
  goods?: number
  /** Between `goods` and `discount`: what the store took off the products (the stores' quotes). */
  discounts?: OrderDiscount[]
  /** What else came off: points and credit (named in `rewards`). */
  discount?: number
  shipping?: number
  /** The card fee, when paying by card (UPD's when its admin sets one; PCR's). */
  cardFee?: number
  total: number
  rewards?: RewardsApplied
}

type OrderResult =
  /**
   * `embedUrl`: ChargX's own payment form, shown inside the app; otherwise `paymentUrl` opens full-screen.
   * `paymentTracked`: the site hears when the payment goes through, so the app can wait for it.
   */
  | { kind: 'placed'; orderNumber: string; status?: string; totals?: OrderTotals; paymentUrl?: string; embedUrl?: string; paymentTracked?: boolean }
  | { kind: 'invalid'; field?: string }
  /** The store said no; its message is for the customer, shown as it is. */
  | { kind: 'refused'; message?: string }
  /** The order may or may not exist: never offer a plain retry. */
  | { kind: 'unconfirmed' }
  | { kind: 'off' }
  /** Refused before reaching the store (no connection, or too many tries): no order exists. */
  | { kind: 'notSent' }
  /** The store didn't accept the customer's sign-in (expired): no order exists; refresh it and send again. */
  | { kind: 'unauthorized' }

function readTotals(value: unknown): OrderTotals | undefined {
  if (!isRecord(value) || (value.currency !== 'USD' && value.currency !== 'CRC') || typeof value.total !== 'number') return undefined
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)
  const totals: OrderTotals = { currency: value.currency, total: value.total, goods: num(value.goods), discount: num(value.discount), shipping: num(value.shipping) }
  if (num(value.cardFee)) totals.cardFee = num(value.cardFee)
  if (Array.isArray(value.discounts)) {
    const discounts = value.discounts
      .filter(isRecord)
      .slice(0, 6)
      .flatMap((d): OrderDiscount[] => {
        const amount = num(d.amount)
        if (!amount || (d.kind !== 'deal' && d.kind !== 'volume' && d.kind !== 'promo' && d.kind !== 'other')) return []
        const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 60) : undefined
        const percent = num(d.percent)
        return [{ kind: d.kind, amount, ...(name ? { name } : {}), ...(percent ? { percent } : {}) }]
      })
    if (discounts.length > 0) totals.discounts = discounts
  }
  if (isRecord(value.rewards)) {
    const r = value.rewards
    const applied: RewardsApplied = {}
    if (num(r.pointsUsed)) applied.pointsUsed = num(r.pointsUsed)
    if (num(r.pointsValueUsd)) applied.pointsValueUsd = num(r.pointsValueUsd)
    if (num(r.creditUsd)) applied.creditUsd = num(r.creditUsd)
    if (num(r.tierDiscountUsd)) applied.tierDiscountUsd = num(r.tierDiscountUsd)
    if (Array.isArray(r.rewards)) applied.rewards = r.rewards.filter((id): id is string => typeof id === 'string').slice(0, 10)
    if (num(r.rewardPoints)) applied.rewardPoints = num(r.rewardPoints)
    if (r.freeDeliveryBy === 'tier' || r.freeDeliveryBy === 'points') applied.freeDeliveryBy = r.freeDeliveryBy
    if (Object.keys(applied).length > 0) totals.rewards = applied
  }
  return totals
}

function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    return new URL(value).protocol === 'https:' ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * A payment form the app may show inside itself: ChargX's own (https, on
 * chargx.io), or on a local dev server the pretend form from the mock store.
 */
export function embeddableUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000) return undefined
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && (url.hostname === 'chargx.io' || url.hostname.endsWith('.chargx.io'))) return value
    if (import.meta.env.DEV && url.protocol === 'http:' && url.pathname === '/mock-pay.html') return value
    return undefined
  } catch {
    return undefined
  }
}

/** Reads /api/orders' answer (see OrderResponseBody in netlify/lib/checkout.ts). */
export function readOrderResponse(status: number, body: unknown): OrderResult {
  if (isRecord(body) && body.ok === true && typeof body.orderNumber === 'string') {
    const result: OrderResult & { kind: 'placed' } = { kind: 'placed', orderNumber: body.orderNumber }
    if (typeof body.status === 'string') result.status = body.status
    const totals = readTotals(body.totals)
    if (totals) result.totals = totals
    const paymentUrl = httpsUrl(body.paymentUrl)
    if (paymentUrl) result.paymentUrl = paymentUrl
    const embedUrl = embeddableUrl(body.embedUrl)
    if (embedUrl) result.embedUrl = embedUrl
    if (body.paymentTracked === true) result.paymentTracked = true
    return result
  }
  const error = isRecord(body) ? body.error : undefined
  if (error === 'invalid') return { kind: 'invalid', field: isRecord(body) && typeof body.field === 'string' ? body.field : undefined }
  if (error === 'refused') return { kind: 'refused', message: isRecord(body) && typeof body.message === 'string' ? body.message : undefined }
  if (error === 'checkout-off') return { kind: 'off' }
  if (error === 'unauthorized') return { kind: 'unauthorized' }
  // 403 and 429 are refused before anything reaches the store.
  if (status === 403 || status === 429) return { kind: 'notSent' }
  return { kind: 'unconfirmed' }
}

/** A promo code as the store takes it: 2–40 letters, digits, dashes or underscores. */
const PROMO_CODE = /^[A-Za-z0-9_-]{2,40}$/

/** The code to send, trimmed; '' when the box is empty; null when it can't be a code. */
export function cleanPromoCode(value: string): string | null {
  const code = value.trim()
  if (!code) return ''
  return PROMO_CODE.test(code) ? code : null
}

/** What a signed-in UPD customer spends on an order (UPD's `redeem`); the store uses only what the order needs. */
export interface Redeem {
  points?: number
  creditUsd?: number
  rewards?: string[]
}

interface OrderExtras {
  /** The signed-in customer's spending. */
  redeem?: Redeem
  /** The referral code that brought the customer (UPD's `ref`, PCR's `referralCode`). */
  ref?: string
  /** A promo code the customer typed (UPD), already checked with cleanPromoCode. */
  promoCode?: string
  /** The signed-in store customer's token, so the store links the order to their account. */
  accessToken?: string | null
}

/** The body an order (and its quote) is sent with. */
function orderBody(cart: readonly CartLine[], form: CheckoutForm, locale: Locale, { promoCode, accessToken, redeem, ref }: OrderExtras) {
  return {
    items: cart.map(({ ref, qty }) => ({ ref, qty })),
    customer: {
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      address: {
        line1: form.line1.trim(),
        line2: form.line2.trim() || undefined,
        city: form.city.trim(),
        region: form.region.trim() || undefined,
        postalCode: form.postalCode.trim() || undefined,
      },
    },
    ...(form.idNumber.trim() ? { idNumber: cleanIdNumber(form.idNumber) } : {}),
    paymentMethod: form.paymentMethod,
    language: locale === 'es-CR' ? 'es' : 'en',
    researchUseAck: form.researchUseAck,
    consent: { marketing: form.marketingConsent, sms: form.smsConsent, call: form.callConsent },
    ...(promoCode ? { promoCode } : {}),
    ...(redeem && accessToken && (redeem.points || redeem.creditUsd || redeem.rewards?.length) ? { redeem } : {}),
    ...(ref ? { ref } : {}),
  }
}

export async function placeOrder(
  cart: readonly CartLine[],
  form: CheckoutForm,
  locale: Locale,
  fetchFn: typeof fetch = fetch,
  extras: OrderExtras = {},
): Promise<OrderResult> {
  const body = orderBody(cart, form, locale, extras)
  const { accessToken } = extras
  let response: Response
  try {
    response = await fetchFn('/api/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    })
  } catch {
    // fetch rejects only when no response came back at all; the request may still have
    // reached the server, so this is as uncertain as a timeout there.
    return navigator.onLine === false ? { kind: 'notSent' } : { kind: 'unconfirmed' }
  }
  let json: unknown = null
  try {
    json = await response.json()
  } catch {
    // Not JSON: read as unconfirmed below.
  }
  return readOrderResponse(response.status, json)
}

/**
 * What became of the customer's promo code, for the line under the code box: the store refused it (its message, when
 * it sent one; the totals are then the order without the code), or its deal saved more and the code wasn't used.
 */
export type PromoAnswer = { status: 'refused'; message?: string } | { status: 'deal-better'; deal?: string }

/** A store's quote: its totals, and what became of the promo code when there's something to say. */
export interface QuoteAnswer {
  totals: OrderTotals
  promo?: PromoAnswer
}

/** The store won't take this order as it is, and says why (e.g. a product's minimum quantity). */
export interface QuoteRefusal {
  refused: string
}

function readPromoAnswer(value: unknown): PromoAnswer | undefined {
  if (!isRecord(value)) return undefined
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
  if (value.status === 'refused') {
    const message = text(value.message, 300)
    return { status: 'refused', ...(message ? { message } : {}) }
  }
  if (value.status === 'deal-better') {
    const deal = text(value.deal, 60)
    return { status: 'deal-better', ...(deal ? { deal } : {}) }
  }
  return undefined
}

/**
 * What the store would charge for this order, before it's placed (the stores' quotes: nothing is saved), with each
 * discount on its own line, and what became of the promo code; or the store's message when it won't take the order.
 * Null when there's neither: no connection, or no reason given.
 */
export async function quoteOrder(
  cart: readonly CartLine[],
  form: CheckoutForm,
  locale: Locale,
  fetchFn: typeof fetch = fetch,
  extras: OrderExtras = {},
  signal?: AbortSignal,
): Promise<QuoteAnswer | QuoteRefusal | null> {
  return askQuote(orderBody(cart, form, locale, extras), extras.accessToken, fetchFn, signal)
}

/**
 * The store's total for the cart alone, before any details (Peptides CR's quote takes only the items since 18
 * December 2026): what the cart shows. Null as for quoteOrder.
 */
export async function quoteCart(
  cart: readonly CartLine[],
  locale: Locale,
  fetchFn: typeof fetch = fetch,
  accessToken?: string | null,
  signal?: AbortSignal,
): Promise<QuoteAnswer | QuoteRefusal | null> {
  const body = { cart: true, items: cart.map(({ ref, qty }) => ({ ref, qty })), language: locale === 'es-CR' ? 'es' : 'en' }
  return askQuote(body, accessToken, fetchFn, signal)
}

async function askQuote(body: unknown, accessToken: string | null | undefined, fetchFn: typeof fetch, signal?: AbortSignal): Promise<QuoteAnswer | QuoteRefusal | null> {
  if (!accessToken) return null
  try {
    const response = await fetchFn('/api/orders/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    })
    const json: unknown = await response.json()
    if (!isRecord(json)) return null
    if (json.error === 'refused' && typeof json.message === 'string' && json.message.trim()) return { refused: json.message.trim().slice(0, 300) }
    if (!response.ok || json.ok !== true) return null
    const totals = readTotals(json.totals)
    if (!totals) return null
    const promo = readPromoAnswer(json.promo)
    return { totals, ...(promo ? { promo } : {}) }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// The order just placed: kept on the phone so its status survives a reload
// or a trip to the payment page and back.
// ---------------------------------------------------------------------------

export interface PlacedOrder {
  orderNumber: string
  placedAt: string
  paymentMethod: PaymentMethod
  paymentUrl?: string
  totals?: OrderTotals
  paid?: boolean
  /** The in-app payment form said the payment went through; "Paid" waits for the store (or webhook) to confirm it. */
  paymentSent?: boolean
  /** What was ordered (references and quantities): "Your usual" on Home offers it again. Absent on orders from before it was kept. */
  lines?: CartLine[]
  /** ChargX's form for this order, shown inside the app. */
  embedUrl?: string
  /** The site can't hear when this order is paid (no webhook there): the app doesn't wait for it; the store emails. */
  untracked?: boolean
  /**
   * The signed-in customer's email (lower-case) when it was placed. "Your usual" and the phone's Orders list show only
   * the signed-in customer's own orders; older orders without it belong to nobody and aren't shown there.
   */
  account?: string
}

/** How an account is kept on an order: its email, trimmed and lower-case. */
export function accountKey(email: string | undefined | null): string | undefined {
  const key = email?.trim().toLowerCase()
  return key && key.includes('@') && key.length <= 254 ? key : undefined
}

function readMethod(value: unknown): PaymentMethod {
  return METHODS.includes(value as PaymentMethod) ? (value as PaymentMethod) : 'card'
}

const ORDER_KEY = 'shop-last-order-v1'
/** Every order placed in the app on this phone, newest first (the Shop's Orders view). */
const ORDERS_KEY = 'shop-orders-v1'
export const MAX_KEPT_ORDERS = 30

function readPlacedOrder(raw: unknown): PlacedOrder | null {
  if (!isRecord(raw) || typeof raw.orderNumber !== 'string' || typeof raw.placedAt !== 'string') return null
  const lines = readLines(raw.lines)
  return {
    orderNumber: raw.orderNumber,
    placedAt: raw.placedAt,
    paymentMethod: readMethod(raw.paymentMethod),
    paymentUrl: httpsUrl(raw.paymentUrl),
    ...(embeddableUrl(raw.embedUrl) ? { embedUrl: embeddableUrl(raw.embedUrl) } : {}),
    totals: readTotals(raw.totals),
    paid: raw.paid === true,
    ...(raw.paymentSent === true ? { paymentSent: true } : {}),
    ...(raw.untracked === true ? { untracked: true } : {}),
    ...(lines.length > 0 ? { lines } : {}),
    ...(typeof raw.account === 'string' && accountKey(raw.account) ? { account: accountKey(raw.account) } : {}),
  }
}

export function loadPlacedOrder(): PlacedOrder | null {
  try {
    return readPlacedOrder(JSON.parse(localStorage.getItem(ORDER_KEY) ?? 'null'))
  } catch {
    return null
  }
}

/**
 * The orders placed in the app on this phone, newest first, up to MAX_KEPT_ORDERS. The last order from before the
 * list existed is included, so nobody's latest order goes missing.
 */
export function loadOrderHistory(): PlacedOrder[] {
  let list: PlacedOrder[] = []
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(ORDERS_KEY) ?? '[]')
    if (Array.isArray(raw)) list = raw.map(readPlacedOrder).filter((o): o is PlacedOrder => o !== null)
  } catch {
    // Unreadable: start from the last order alone.
  }
  const last = loadPlacedOrder()
  if (last && !list.some((o) => o.orderNumber === last.orderNumber)) list.push(last)
  return list.sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt)).slice(0, MAX_KEPT_ORDERS)
}

/** The orders this customer placed in the app on this phone, newest first; none when signed out. */
export function loadOrderHistoryFor(email: string | undefined | null): PlacedOrder[] {
  const key = accountKey(email)
  return key ? loadOrderHistory().filter((o) => o.account === key) : []
}

/** "Your usual": this customer's latest order placed in the app on this phone that kept its lines; null if none. */
export function usualOrderFor(email: string | undefined | null): PlacedOrder | null {
  return loadOrderHistoryFor(email).find((o) => o.lines !== undefined && o.lines.length > 0) ?? null
}

/** Puts an order in the list (replacing an older copy of it), newest first. */
function keepInHistory(order: PlacedOrder): void {
  const list = [order, ...loadOrderHistory().filter((o) => o.orderNumber !== order.orderNumber)]
  try {
    localStorage.setItem(ORDERS_KEY, JSON.stringify(list.slice(0, MAX_KEPT_ORDERS)))
  } catch {
    // Storage unavailable: the list lasts this visit only.
  }
}

/** Records that the payment form said this order's payment went through (so "Pay now" isn't offered again). */
export function markPaymentSent(orderNumber: string): void {
  const last = loadPlacedOrder()
  if (last?.orderNumber === orderNumber) savePlacedOrder({ ...last, paymentSent: true })
  const kept = loadOrderHistory().find((o) => o.orderNumber === orderNumber)
  if (kept && !kept.paymentSent) keepInHistory({ ...kept, paymentSent: true })
}

/** Whether the payment form said this order's payment went through. */
export function paymentSentFor(orderNumber: string): boolean {
  return loadOrderHistory().some((o) => o.orderNumber === orderNumber && o.paymentSent === true)
}

/**
 * How long a payment link from the order reply stays good, where the store has said: UPD's live card token 30
 * minutes (its developer, November 2026); PCR's card links 30 minutes and SINPE or bank links 7 days (its developer,
 * 2 December 2026; PCR's links aren't kept, a fresh one is asked of /api/orders/pay instead). The ChargX sandbox
 * form (UPD staging) has no stated lifetime, so no limit is applied. UPD has no way to get a fresh link yet.
 */
const CARD_LINK_MS = 30 * 60_000
const PCR_BANK_LINK_MS = 7 * 24 * 60 * 60_000

/** Whether this order's payment link can still be offered ("Pay now"); false when it has none or it expired. */
export function paymentLinkFresh(
  order: Pick<PlacedOrder, 'paymentUrl' | 'embedUrl' | 'placedAt'> & { paymentMethod?: PaymentMethod },
  brand: BrandId,
  environment: string | undefined,
  now: number = Date.now(),
): boolean {
  if (order.paymentUrl === undefined && order.embedUrl === undefined) return false
  const lifetime =
    brand === 'pcr' ? (order.paymentMethod === 'card' ? CARD_LINK_MS : PCR_BANK_LINK_MS) : environment === 'production' ? CARD_LINK_MS : undefined
  if (lifetime === undefined) return true
  const placed = Date.parse(order.placedAt)
  return Number.isFinite(placed) && now - placed < lifetime
}

/** Records that an order was paid: on the last order (if it's that one) and in the list. */
export function markOrderPaid(orderNumber: string): void {
  const last = loadPlacedOrder()
  if (last?.orderNumber === orderNumber) savePlacedOrder({ ...last, paid: true })
  const kept = loadOrderHistory().find((o) => o.orderNumber === orderNumber)
  if (kept && !kept.paid) keepInHistory({ ...kept, paid: true })
}

// ---------------------------------------------------------------------------
// The customer's details, kept on the phone after an order so the next one
// (a reorder from Home) is a confirmation, not a form. Never sent anywhere
// except with an order, and cleared on request.
// ---------------------------------------------------------------------------

/** The confirmation and the consent boxes are never kept: they are asked again with every order. */
type SavedCustomer = Omit<CheckoutForm, 'researchUseAck' | 'marketingConsent' | 'smsConsent' | 'callConsent'>

const CUSTOMER_KEY = 'shop-customer-v1'

const CUSTOMER_FIELDS = ['name', 'phone', 'email', 'idNumber', 'line1', 'line2', 'city', 'region', 'postalCode'] as const

/** The saved details, only if they would still pass the form's own checks for this store. */
export function loadSavedCustomer(brand: BrandId): SavedCustomer | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CUSTOMER_KEY) ?? 'null')
    if (!isRecord(raw)) return null
    const { name, phone, email, idNumber, line1, line2, city, region, postalCode } = emptyCheckoutForm(brand)
    const method = readMethod(raw.paymentMethod)
    const saved: SavedCustomer = {
      name,
      phone,
      email,
      idNumber,
      line1,
      line2,
      city,
      region,
      postalCode,
      paymentMethod: paymentMethodsFor(brand).includes(method) ? method : 'card',
    }
    for (const key of CUSTOMER_FIELDS) if (typeof raw[key] === 'string') saved[key] = raw[key].slice(0, 200)
    const asForm: CheckoutForm = { ...saved, researchUseAck: true, marketingConsent: false, smsConsent: false, callConsent: false }
    return firstInvalidField(asForm, brand) === null ? saved : null
  } catch {
    return null
  }
}

export function saveCustomer(form: CheckoutForm): void {
  try {
    // The research-use confirmation is deliberately not kept: it is asked for again with every order.
    const details: SavedCustomer = {
      name: form.name,
      phone: form.phone,
      email: form.email,
      idNumber: form.idNumber,
      line1: form.line1,
      line2: form.line2,
      city: form.city,
      region: form.region,
      postalCode: form.postalCode,
      paymentMethod: form.paymentMethod,
    }
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify(details))
  } catch {
    // Storage unavailable: the next order asks again.
  }
}

export function forgetSavedCustomer(): void {
  try {
    localStorage.removeItem(CUSTOMER_KEY)
  } catch {
    // Nothing stored that could be removed.
  }
}

/** When an order placed `now` should arrive by: the store's usual delivery time, counted in days. */
export function arriveByDate(now: Date, shippingDays: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + shippingDays)
}

/** Keeps the last order (and adds it to the order list); null forgets the last order only. */
export function savePlacedOrder(order: PlacedOrder | null): void {
  try {
    if (order) localStorage.setItem(ORDER_KEY, JSON.stringify(order))
    else localStorage.removeItem(ORDER_KEY)
  } catch {
    // Storage unavailable: the order's status lasts this visit only.
  }
  if (order) keepInHistory(order)
}

/** Whether the payment webhook has heard this order is paid; null when the server can't be asked. */
export async function fetchPaid(orderNumber: string, fetchFn: typeof fetch = fetch): Promise<boolean | null> {
  try {
    const response = await fetchFn(`/api/order-status?order=${encodeURIComponent(orderNumber)}`, { headers: { Accept: 'application/json' } })
    if (!response.ok) return null
    const body: unknown = await response.json()
    return isRecord(body) && typeof body.paid === 'boolean' ? body.paid : null
  } catch {
    return null
  }
}

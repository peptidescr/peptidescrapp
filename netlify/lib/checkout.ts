/**
 * POST /api/orders — the app's orders (Part B). The app sends a cart and the
 * customer's details; this function places the order with the site's own store
 * and hands back the order number and the store's payment link. The card is
 * typed on the payment page, never in the app. Both stores take app orders from
 * signed-in customers only, with their Supabase token.
 *
 * Both stores price every order themselves, so no price from the app is trusted:
 * UPD gets product references and quantities; Peptides CR's order
 * (netlify/lib/pcrOrders.ts) carries shelf prices read here from its own list.
 *
 * SAFETY. An order here goes to the store's own order system. Neither store has
 * a test mode for orders: the moment one is created its staff are notified. So
 * whether orders are taken at all follows the deploy environment
 * (src/lib/environment.ts, from Netlify's own deploy context), never a switch
 * someone sets (checkoutSettings):
 *
 *   production   live orders. UPD's card payments go through UPD's own
 *                /api/checkout/card (REAL cards, on UPD's live ChargX store);
 *                Peptides CR's through its own pay-card and pay-bank pages.
 *   staging      allowed. UPD card payments: the ChargX sandbox store. Peptides
 *                CR has no sandbox: its orders and pay pages are real, so test
 *                with the quote, or an order left unpaid.
 *   preview      refused, so a pull-request preview can't send orders to staff.
 *   development  allowed (vite.config.ts serves it only with the mock store).
 *
 * A payment shows as "waiting" in the app only where it can be heard of: a
 * card payment on a site with CHARGX_WEBHOOK_SECRET (`paymentTracked`).
 *
 * Credentials, set per deploy context in Netlify (the same names everywhere):
 *   CHARGX_PUBLISHABLE_KEY   UPD on staging only: the sandbox ChargX store's
 *                key, which starts the card payment (startChargxPayment).
 *                Without it a staging UPD card order has no payment link.
 *                Production needs none: UPD's server holds the live key.
 *   CHARGX_WEBHOOK_SECRET    per context: the secret of our webhook on the
 *                sandbox ChargX store (staging) or UPD's live one (production).
 *                Peptides CR: only if its ChargX store gets our webhook too.
 *
 * A signed-in customer's spending goes as the store's `redeem` object, with
 * their token: the store checks the balance.
 *
 * Keys live only in the site's environment (Netlify), entered by whoever holds
 * them. Nothing here logs a key, a request body or a customer's details.
 */
import { ordersAllowed, type AppEnvironment } from '../../src/lib/environment.ts'
import type { CatalogueBrand, FetchLike, StorePrice } from './catalogue.ts'
import { placePcrOrder, quotePcrOrder } from './pcrOrders.ts'

// ---------------------------------------------------------------------------
// Settings: is checkout on for this site, and with which credentials?
// ---------------------------------------------------------------------------

export type CheckoutSettings =
  | { ok: true; brand: 'pcr'; environment: AppEnvironment }
  /**
   * `cardRoute`: how a UPD card payment starts. 'chargx' (outside production): ChargX's payment request on the
   * sandbox store, with `chargxKey` (UPD API doc §6). 'store' (production): UPD's own /api/checkout/card, which
   * charges real cards.
   */
  | { ok: true; brand: 'upd'; environment: AppEnvironment; cardRoute: 'chargx' | 'store'; chargxKey?: string }
  | { ok: false; reason: string }

/** Whether this site may place orders here, and the credentials to do it with. Never returns a key in `reason`. */
export function checkoutSettings(
  brand: CatalogueBrand,
  env: Record<string, string | undefined>,
  environment: AppEnvironment,
): CheckoutSettings {
  if (!ordersAllowed(environment)) return { ok: false, reason: `no orders in ${environment}` }
  // Peptides CR's app orders need no key of ours: the customer's own token (27 November 2026).
  if (brand === 'pcr') return { ok: true, brand, environment }
  if (environment === 'production') return { ok: true, brand, environment, cardRoute: 'store' }
  return {
    ok: true,
    brand,
    environment,
    cardRoute: 'chargx',
    ...(env.CHARGX_PUBLISHABLE_KEY ? { chargxKey: env.CHARGX_PUBLISHABLE_KEY } : {}),
  }
}

// ---------------------------------------------------------------------------
// The app's request.
// ---------------------------------------------------------------------------

/** UPD takes cards only; Peptides CR also SINPE, a bank transfer, or an order settled over WhatsApp. */
export type PaymentMethod = 'card' | 'whatsapp' | 'sinpe' | 'bank_transfer'
const PCR_METHODS: readonly string[] = ['card', 'sinpe', 'bank_transfer', 'whatsapp']

export interface CheckoutAddress {
  line1: string
  line2?: string
  city: string
  /** Province (PCR) or two-letter state (UPD). */
  region?: string
  postalCode?: string
}

export interface CheckoutRequest {
  items: { ref: string; qty: number }[]
  customer: { name: string; phone: string; email: string; address: CheckoutAddress }
  /** Peptides CR: the customer's ID number (cédula, DIMEX or passport), which the Costa Rican courier needs. */
  idNumber?: string
  paymentMethod: PaymentMethod
  language: 'en' | 'es'
  /** A promo code the customer typed; the store checks it (UPD, and Peptides CR since 18 December 2026). */
  promoCode?: string
  /**
   * What the signed-in UPD customer chose to spend (UPD's `redeem`): points, credit and fixed rewards. UPD checks
   * the balance and uses only what the order needs. Needs the customer's token.
   */
  redeem?: Redeem
  /** The referral code that brought the customer: UPD's `ref` (a `?ref=` link), PCR's `referralCode` (`?invite=`). */
  ref?: string
  /** What the customer agreed to be contacted about: only boxes they actually ticked. */
  consent: { marketing: boolean; sms: boolean; call: boolean }
}

export interface Redeem {
  points?: number
  creditUsd?: number
  rewards?: string[]
}

/** The most credit a customer can apply to one order; a sanity bound, not a rule. */
export const MAX_CREDIT_USD = 10_000
const MAX_REDEEM_POINTS = 10_000_000
const REWARD_ID = /^[a-z0-9_-]{1,40}$/
/** UPD's website keeps referral codes of 4–32 letters, digits and dashes. */
const REF_CODE = /^[A-Za-z0-9-]{4,32}$/

/** UPD's `redeem` object from the app's request; undefined when empty, null when malformed. */
function parseRedeem(value: unknown): Redeem | undefined | null {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  const redeem: Redeem = {}
  if (value.points !== undefined) {
    const p = value.points
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > MAX_REDEEM_POINTS) return null
    if (p > 0) redeem.points = p
  }
  if (value.creditUsd !== undefined) {
    const c = value.creditUsd
    if (typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > MAX_CREDIT_USD) return null
    if (c > 0) redeem.creditUsd = Math.round(c * 100) / 100
  }
  if (value.rewards !== undefined) {
    const r = value.rewards
    if (!Array.isArray(r) || r.length > 10 || !r.every((id) => typeof id === 'string' && REWARD_ID.test(id))) return null
    if (r.length > 0) redeem.rewards = [...new Set(r as string[])]
  }
  return Object.keys(redeem).length > 0 ? redeem : undefined
}

export const MAX_BODY_CHARS = 16_000
/** Both stores' limits: PCR takes 50 lines and 1–100 of each. */
export const MAX_LINES = 50
export const MAX_QTY = 100

/** Both stores' products go by our catalogue's slug (one per vial size for PCR). */
const PRODUCT_REF = /^[a-z0-9-]{1,120}$/
/** A cédula, DIMEX or passport number, spaces and dashes taken out. */
const ID_NUMBER = /^[A-Za-z0-9]{5,20}$/
const US_STATE = /^[A-Z]{2}$/
const US_ZIP = /^\d{5}(-\d{4})?$/
/** The app's promo code check (src/lib/shop/checkout.ts), again here. */
const PROMO_CODE = /^[A-Za-z0-9_-]{2,40}$/
/** A Supabase access token (a JWT): three base64url parts. */
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/
const MAX_TOKEN_CHARS = 4096

/**
 * The signed-in UPD customer's token from the app's request, to pass on to
 * UPD's order API so the order is linked to the account (UPD's own checkout
 * does the same). Undefined when absent or not shaped like a token. UPD checks
 * it; it is never logged or kept here.
 */
export function customerToken(header: string | null): string | undefined {
  if (!header || header.length > MAX_TOKEN_CHARS + 7) return undefined
  return BEARER.exec(header)?.[1]
}
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Trimmed text with control characters and angle brackets taken out; undefined when empty or over `max`. */
function field(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim()
  return clean && clean.length <= max ? clean : undefined
}

export type ParseResult = { ok: true; request: CheckoutRequest } | { ok: false; field: string }

/**
 * Checks the app's request against what this brand's store accepts, so a bad
 * one is refused here rather than half-sent. `field` names what was wrong, for
 * the app to point at; it never echoes the value.
 */
/** The cart's lines, merged by product; null when they aren't valid. */
function parseItems(value: unknown): { ref: string; qty: number }[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_LINES) return null
  const quantities = new Map<string, number>()
  for (const raw of value) {
    if (!isRecord(raw)) return null
    const { ref, qty } = raw
    if (typeof ref !== 'string' || !PRODUCT_REF.test(ref)) return null
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return null
    quantities.set(ref, (quantities.get(ref) ?? 0) + qty)
  }
  if ([...quantities.values()].some((qty) => qty > MAX_QTY)) return null
  return [...quantities].map(([ref, qty]) => ({ ref, qty }))
}

/** What the customer chose besides the products: a promo code, what to spend from their rewards, the referral. */
function parseExtras(input: Record<string, unknown>): { ok: true; extras: Pick<CheckoutRequest, 'promoCode' | 'redeem' | 'ref'> } | { ok: false; field: string } {
  const extras: Pick<CheckoutRequest, 'promoCode' | 'redeem' | 'ref'> = {}
  if (input.promoCode !== undefined && input.promoCode !== '') {
    if (typeof input.promoCode !== 'string' || !PROMO_CODE.test(input.promoCode)) return { ok: false, field: 'promoCode' }
    extras.promoCode = input.promoCode
  }
  const redeem = parseRedeem(input.redeem)
  if (redeem === null) return { ok: false, field: 'redeem' }
  if (redeem) extras.redeem = redeem
  if (input.ref !== undefined && input.ref !== '') {
    if (typeof input.ref !== 'string' || !REF_CODE.test(input.ref)) return { ok: false, field: 'ref' }
    extras.ref = input.ref
  }
  return { ok: true, extras }
}

/**
 * A quote for the cart alone, before the customer's details (Peptides CR's developer, 18 December 2026: `channel:
 * "app"`, `dryRun: true` and only `order.items`, with the Bearer token; the payment method, promo code and redeem
 * when chosen). Never placed.
 */
export interface CartQuoteRequest {
  cart: true
  items: { ref: string; qty: number }[]
  language: 'en' | 'es'
  paymentMethod?: PaymentMethod
  promoCode?: string
  redeem?: Redeem
  ref?: string
}

export function parseCartQuote(input: unknown): { ok: true; request: CartQuoteRequest } | { ok: false; field: string } {
  if (!isRecord(input)) return { ok: false, field: 'body' }
  const items = parseItems(input.items)
  if (!items) return { ok: false, field: 'items' }
  const parsed = parseExtras(input)
  if (!parsed.ok) return parsed
  const request: CartQuoteRequest = { cart: true, items, language: input.language === 'es' ? 'es' : 'en', ...parsed.extras }
  if (input.paymentMethod !== undefined) {
    if (typeof input.paymentMethod !== 'string' || !PCR_METHODS.includes(input.paymentMethod)) return { ok: false, field: 'paymentMethod' }
    request.paymentMethod = input.paymentMethod as PaymentMethod
  }
  return { ok: true, request }
}

export function parseCheckoutRequest(input: unknown, brand: CatalogueBrand): ParseResult {
  if (!isRecord(input)) return { ok: false, field: 'body' }

  const items = parseItems(input.items)
  if (!items) return { ok: false, field: 'items' }

  const customer = isRecord(input.customer) ? input.customer : {}
  const name = field(customer.name, 100)
  if (!name || name.length < 2) return { ok: false, field: 'name' }
  const phone = field(customer.phone, 25)
  const digits = phone?.replace(/\D/g, '') ?? ''
  // PCR wants full international form; UPD takes a US number as people write it.
  if (!phone || !/^\+?[\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15 || (brand === 'pcr' && !phone.startsWith('+'))) {
    return { ok: false, field: 'phone' }
  }
  // Both need it: PCR sends no receipt without one, and UPD requires it.
  const email = field(customer.email, 254)
  if (!email || !EMAIL.test(email)) return { ok: false, field: 'email' }

  const rawAddress = isRecord(customer.address) ? customer.address : {}
  const line1 = field(rawAddress.line1, 200)
  if (!line1) return { ok: false, field: 'line1' }
  const city = field(rawAddress.city, 100)
  if (!city) return { ok: false, field: 'city' }
  const address: CheckoutAddress = { line1, city }
  const line2 = field(rawAddress.line2, 200)
  if (line2) address.line2 = line2
  const region = field(rawAddress.region, 60)
  const postalCode = field(rawAddress.postalCode, 12)
  if (brand === 'upd') {
    if (!region || !US_STATE.test(region.toUpperCase())) return { ok: false, field: 'region' }
    if (!postalCode || !US_ZIP.test(postalCode)) return { ok: false, field: 'postalCode' }
    address.region = region.toUpperCase()
    address.postalCode = postalCode
  } else {
    if (region) address.region = region
    if (postalCode) address.postalCode = postalCode
  }

  const paymentMethod = input.paymentMethod
  if (typeof paymentMethod !== 'string' || !(brand === 'pcr' ? PCR_METHODS : ['card']).includes(paymentMethod)) return { ok: false, field: 'paymentMethod' }

  let idNumber: string | undefined
  if (brand === 'pcr') {
    idNumber = typeof input.idNumber === 'string' ? input.idNumber.replace(/[\s.-]/g, '') : ''
    if (!ID_NUMBER.test(idNumber)) return { ok: false, field: 'idNumber' }
  }

  // The research-use-only confirmation. UPD refuses an order without it, and
  // the app asks for it on both brands.
  if (input.researchUseAck !== true) return { ok: false, field: 'researchUseAck' }

  const language = input.language === 'es' ? 'es' : 'en'

  const rawConsent = isRecord(input.consent) ? input.consent : {}
  const consent = { marketing: rawConsent.marketing === true, sms: rawConsent.sms === true, call: rawConsent.call === true }

  // Both stores take a promo code (UPD's `promoCode`; PCR's `promo_code` since 18 December 2026).
  const parsed = parseExtras(input)
  if (!parsed.ok) return parsed

  const request: CheckoutRequest = { items, customer: { name, phone, email, address }, paymentMethod: paymentMethod as PaymentMethod, language, consent, ...parsed.extras }
  if (idNumber) request.idNumber = idNumber
  return { ok: true, request }
}

// ---------------------------------------------------------------------------
// The store's request, and reading its answer.
// ---------------------------------------------------------------------------

const UPD_ORDERS_URL = 'https://www.usapeptidedepot.com/api/orders'
const CHARGX_PAYMENT_REQUEST_URL = 'https://api.chargx.io/v1/payment-request'

export interface StoreRequest {
  url: string
  headers: Record<string, string>
  /** The exact string sent. */
  body: string
}

/**
 * Where an app order came from, in the shape of the first- and last-touch
 * attribution UPD's website sends with its orders (`firstTouch` / `lastTouch`:
 * source, medium, landing, at), so UPD's reports can tell app orders apart. UPD's
 * admin has no "app" channel yet; this is what it would key on.
 */
export function appAttribution(now: Date): { source: string; medium: string; landing: string; at: string } {
  return { source: 'app', medium: 'app', landing: '/app', at: now.toISOString() }
}

/**
 * A UPD order as its API documents it (UPD API doc §4), plus what its own website sends and its developer asked for
 * (2026-11-18): the promo code, shipping protection (off: the app doesn't offer it) and attribution; and the
 * signed-in customer's token, which links the order to their account. (Peptides CR: netlify/lib/pcrOrders.ts.)
 * `dryRun`: UPD's price check (see readUpdQuote), the same body; nothing is saved, spent or sent.
 */
export function buildStoreRequest(request: CheckoutRequest, token?: string, now: Date = new Date(), options: { dryRun?: boolean } = {}): StoreRequest {
  const { customer } = request
  const { line1, line2, city, region, postalCode } = customer.address
  // The spec (§4) spells the ZIP `postalCode`; UPD's own checkout sends `postal_code`. Both go until the
  // first sandbox order shows which their API reads.
  const body = JSON.stringify({
    ...(options.dryRun ? { dryRun: true } : {}),
    fullName: customer.name,
    email: customer.email,
    phone: customer.phone,
    items: request.items.map(({ ref, qty }) => ({ slug: ref, quantity: qty })),
    shippingAddress: { line1, ...(line2 ? { line2 } : {}), city, state: region, postalCode, postal_code: postalCode, country: 'US' },
    complianceAck: true,
    paymentMethod: 'card',
    smsConsent: request.consent.sms,
    callConsent: request.consent.call,
    // UPD's developer (19 November 2026): every app order says so; rewards apply only to app orders.
    channel: 'app',
    ...(request.ref ? { ref: request.ref } : {}),
    ...(request.redeem && token ? { redeem: request.redeem } : {}),
    ...(request.promoCode ? { promoCode: request.promoCode } : {}),
    shippingProtection: false,
    firstTouch: appAttribution(now),
    lastTouch: appAttribution(now),
  })
  return {
    url: UPD_ORDERS_URL,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body,
  }
}

/** What UPD applied from the customer's rewards (`order.rewards`), as far as the app needs to show it. */
export interface RewardsApplied {
  /** Points spent as money off (`points`), and what they took off (`pointsValue`). */
  pointsUsed?: number
  pointsValueUsd?: number
  creditUsd?: number
  tierDiscountUsd?: number
  /** Fixed rewards applied, by id, and the points they cost (`rewardPoints`). */
  rewards?: string[]
  rewardPoints?: number
  /** What made delivery free: the tier, or the free-delivery reward bought with points. */
  freeDeliveryBy?: 'tier' | 'points'
}

/**
 * A discount the store took off the products, named so the customer sees it: the store's deal (by its name when
 * known), the volume discount (with its percentage), or another one.
 */
export interface OrderDiscount {
  /** 'promo': the customer's promo code, named by the code. */
  kind: 'deal' | 'volume' | 'promo' | 'other'
  amount: number
  name?: string
  percent?: number
}

export interface OrderTotals {
  currency: StorePrice['currency']
  goods?: number
  /** Between `goods` and `discount`: what the store took off the products (the stores' quotes). */
  discounts?: OrderDiscount[]
  /** What else came off: points and credit (named in `rewards`). */
  discount?: number
  shipping?: number
  /** The card fee, when paying by card: UPD's when its admin sets one, PCR's (10% in December 2026). */
  cardFee?: number
  total: number
  rewards?: RewardsApplied
}

export type StoreAnswer =
  /** `paymentToken`: UPD's one-time token for starting the card payment; never sent to the app. */
  | { kind: 'placed'; orderNumber: string; status?: string; totals?: OrderTotals; paymentUrl?: string; paymentToken?: string }
  /** The store said no, with a message written for the customer (PCR asks that it's shown as it is). */
  | { kind: 'refused'; message?: string }
  /** UPD didn't accept the customer's token (expired or signed out): no order was made; refresh and ask again. */
  | { kind: 'unauthorized' }
  /** Anything else: the order may or may not exist, so the app must not simply retry. */
  | { kind: 'unconfirmed' }

const ORDER_NUMBER = /^[A-Za-z0-9-]{3,40}$/

/**
 * Givver, where UPD's live card links point (its developer, 24 December 2026: allow givver.cards and its subdomains, as
 * the payment company chooses the address; ChargX stays for bank transfers).
 */
function isGivverHost(hostname: string): boolean {
  return hostname === 'givver.cards' || hostname.endsWith('.givver.cards')
}

/** Where a payment link may point: the store's own sites, its card page, or ChargX's. Anything else is dropped. */
const PAYMENT_HOSTS: Record<CatalogueBrand, readonly string[]> = {
  pcr: ['catalog.peptidescostarica.net', 'peptidescostarica.net', 'www.peptidescostarica.net'],
  upd: ['www.usapeptidedepot.com', 'usapeptidedepot.com'],
}

export function isAllowedPaymentUrl(value: unknown, brand: CatalogueBrand): value is string {
  if (typeof value !== 'string' || value.length > 1000) return false
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
    if (brand === 'upd' && isGivverHost(url.hostname)) return true
    return PAYMENT_HOSTS[brand].includes(url.hostname) || url.hostname === 'chargx.io' || url.hostname.endsWith('.chargx.io')
  } catch {
    return false
  }
}

/**
 * Why a payment link was refused, for the log: at most the host it points to. Never its path or query, which can carry
 * the payment's token.
 */
export function refusedLinkReason(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'missing'
  if (typeof value !== 'string') return `not text (${typeof value})`
  if (value.length > 1000) return `too long (${value.length} characters)`
  try {
    const url = new URL(value)
    return `${url.protocol}//${url.host}`.slice(0, 120)
  } catch {
    return 'not a full address'
  }
}

function money(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100_000_000 ? value : undefined
}

function customerMessage(value: unknown): string | undefined {
  return field(value, 300)
}

/**
 * UPD's `order.rewards` breakdown, by the names in its developer's sample (20 November 2026): `tierDiscount`,
 * `freeDeliveryBy` ("tier", "points" or null), `rewards` (ids), `rewardPoints`, `points`, `pointsValue`,
 * `creditUsd`. Null for a guest. Undefined when nothing was applied.
 */
export function readRewardsApplied(value: unknown): RewardsApplied | undefined {
  if (!isRecord(value)) return undefined
  const applied: RewardsApplied = {}
  const points = money(value.points)
  if (points) applied.pointsUsed = Math.round(points)
  const pointsValue = money(value.pointsValue)
  if (pointsValue) applied.pointsValueUsd = pointsValue
  const credit = money(value.creditUsd)
  if (credit) applied.creditUsd = credit
  const tier = money(value.tierDiscount)
  if (tier) applied.tierDiscountUsd = tier
  if (Array.isArray(value.rewards)) {
    const ids = value.rewards.filter((id): id is string => typeof id === 'string' && REWARD_ID.test(id))
    if (ids.length > 0) applied.rewards = ids.slice(0, 10)
  }
  const rewardPoints = money(value.rewardPoints)
  if (rewardPoints) applied.rewardPoints = Math.round(rewardPoints)
  if (value.freeDeliveryBy === 'tier' || value.freeDeliveryBy === 'points') applied.freeDeliveryBy = value.freeDeliveryBy
  return Object.keys(applied).length > 0 ? applied : undefined
}

/**
 * The message to show when UPD refuses an order. Its errors (sample, 20 November 2026) carry a code in `error`
 * ("bad_request", "bot_check", "rate_limited"), the message in `message`, and per-field messages in `fields`
 * (e.g. `redeem: "Not enough points for that."`), which say most. A 401's `error` is itself a sentence.
 */
function updRefusal(body: Record<string, unknown>): string | undefined {
  const fieldMessage = isRecord(body.fields) ? Object.values(body.fields).find((v) => typeof v === 'string' && v.trim()) : undefined
  const error = typeof body.error === 'string' && /\s/.test(body.error.trim()) ? body.error : undefined
  return customerMessage(fieldMessage) ?? customerMessage(body.message) ?? customerMessage(error)
}

/**
 * Reads UPD's answer. UPD's spec shows `{ order: {...} }`, while UPD's own
 * website reads `{ data: { order, payment: { token } } }` (seen in its public
 * checkout code, November 2026), so both are accepted. UPD's order carries no
 * payment link; one is started separately (startUpdCardPayment or
 * startChargxPayment). A total of 0 (UPD's doc example) is treated as unknown,
 * never shown as the price, except when UPD leaves `payment` out because
 * rewards covered the whole order.
 */
export function readStoreAnswer(status: number, body: unknown): StoreAnswer {
  // UPD's developer: "An invalid or expired token gets a 401, so please refresh the session and retry."
  if (status === 401) return { kind: 'unauthorized' }
  if (!isRecord(body)) return { kind: 'unconfirmed' }
  const root = isRecord(body.data) ? body.data : body
  const order = isRecord(root.order) ? root.order : root
  const orderNumber = order.orderNumber

  if (status >= 200 && status < 300 && typeof orderNumber === 'string' && ORDER_NUMBER.test(orderNumber)) {
    const answer: StoreAnswer & { kind: 'placed' } = { kind: 'placed', orderNumber }
    const orderStatus = field(order.status, 60)
    if (orderStatus) answer.status = orderStatus
    const paymentUrl = order.paymentUrl ?? body.paymentUrl
    if (isAllowedPaymentUrl(paymentUrl, 'upd')) answer.paymentUrl = paymentUrl
    else if (paymentUrl !== undefined) console.error("orders: upd payment link refused (not one of the store's hosts)")

    const total = money(order.grandTotal)
    // UPD leaves `payment` out when nothing is left to pay (rewards covered it): then a 0 total is real.
    const nothingToPay = total === 0 && root.payment === undefined && isRecord(order.rewards)
    if (total || nothingToPay) {
      const totals: OrderTotals = { currency: 'USD', total: total ?? 0, goods: money(order.subtotal), shipping: money(order.shippingTotal) }
      // UPD's website reads `discountTotal` on its price preview; kept when an order carries it too.
      const discount = money(order.discountTotal)
      if (discount) totals.discount = discount
      const applied = readRewardsApplied(order.rewards)
      if (applied) totals.rewards = applied
      answer.totals = totals
    }
    if (isRecord(root.payment) && typeof root.payment.token === 'string' && root.payment.token.length <= 500) {
      answer.paymentToken = root.payment.token
    }
    return answer
  }

  // A clear refusal: a 4xx (no order is created for any of them).
  if (status >= 400 && status < 500) return { kind: 'refused', message: updRefusal(body) }
  return { kind: 'unconfirmed' }
}

// ---------------------------------------------------------------------------
// UPD's price check.
// ---------------------------------------------------------------------------

export type UpdQuote =
  | { kind: 'quoted'; totals: OrderTotals; promo?: PromoAnswer }
  /**
   * No quote: UPD's message (400 with field messages, e.g. a promo code it doesn't take), or why, for the log.
   * `status`: UPD's own 4xx, when it refused.
   */
  | { kind: 'refused'; message?: string; field?: string; reason?: string; status?: number }
  | { kind: 'unauthorized' }

const UPD_QUOTE_TIMEOUT_MS = 8_000

const cents = (n: number) => Math.round(n * 100) / 100

/** The deal's name, as a string or an object with one (the shape of `pricing.deal` wasn't given). */
function dealName(value: unknown): string | undefined {
  if (typeof value === 'string') return field(value, 60)
  if (isRecord(value)) return field(value.name, 60) ?? field(value.title, 60) ?? field(value.label, 60)
  return undefined
}

/**
 * UPD's price check (its developer, 18 December 2026): POST /api/orders with an order's body plus `dryRun: true`;
 * nothing is saved, spent or sent. Signed in with `channel: "app"`, the tier and rewards apply; the address gives
 * the live shipping price, and card adds the card fee if one is set. The reply is at the top level:
 * `{ ok, dryRun, totalUsd, shippingUsd, pricing: { subtotal, volumeDiscount, dealSaving, deal, promoDiscount,
 * promoCode, businessDiscount, shipping, protection, rewardsDiscount, giftCard, cardFee, total }, rewards, giftCard,
 * items }`. Errors as an order's: 400 with field messages, 401 to sign in again.
 *
 * `totalUsd` is always the total ("on big carts dealSaving can look odd (it's the extra saving on top of the volume
 * discount), so always show totalUsd as the final price"). The lines are shown only when they add up to it;
 * otherwise only shipping, points and credit, and the total. The store gives the deal or the volume discount, whichever
 * saves more, never both, so a `dealSaving` means the deal won: the two amounts together are the deal's full discount,
 * shown as one line. A reply that isn't marked `dryRun` is no quote (and is
 * logged: it could mean an order was placed).
 */
export function readUpdQuote(status: number, body: unknown): UpdQuote {
  if (status === 401) return { kind: 'unauthorized' }
  const b = isRecord(body) ? (isRecord(body.data) ? body.data : body) : {}
  if (status >= 400 && status < 500) return { kind: 'refused', message: updRefusal(b), status }
  const charged = money(b.totalUsd)
  if (status < 200 || status >= 300) return { kind: 'refused', reason: `upd-quote-${status}` }
  if (b.dryRun !== true) return { kind: 'refused', reason: 'upd-quote-not-dry-run' }
  if (charged === undefined) return { kind: 'refused', reason: 'upd-quote-no-total' }

  const p = isRecord(b.pricing) ? b.pricing : {}
  const totals: OrderTotals = { currency: 'USD', total: charged }
  const shipping = money(b.shippingUsd) ?? money(p.shipping)
  if (shipping !== undefined) totals.shipping = shipping
  const fromRewards = money(p.rewardsDiscount)
  if (fromRewards) totals.discount = cents(fromRewards)
  const cardFee = money(p.cardFee)
  if (cardFee) totals.cardFee = cents(cardFee)
  const applied = readRewardsApplied(b.rewards)
  if (applied) totals.rewards = applied

  const goods = money(p.subtotal)
  if (goods === undefined) return { kind: 'quoted', totals }
  const discounts: OrderDiscount[] = []
  const volume = money(p.volumeDiscount)
  const extraFromDeal = money(p.dealSaving)
  if (extraFromDeal) {
    const name = dealName(p.deal)
    discounts.push({ kind: 'deal', amount: cents((volume ?? 0) + extraFromDeal), ...(name ? { name } : {}) })
  } else if (volume) discounts.push({ kind: 'volume', amount: cents(volume) })
  const promo = money(p.promoDiscount)
  if (promo) {
    const code = typeof p.promoCode === 'string' && PROMO_CODE.test(p.promoCode) ? p.promoCode : undefined
    discounts.push({ kind: 'promo', amount: cents(promo), ...(code ? { name: code } : {}) })
  }
  const business = money(p.businessDiscount)
  if (business) discounts.push({ kind: 'other', amount: cents(business) })
  // Shipping protection and gift cards aren't shown (the app sends neither), so any of them leaves the lines out.
  const lines = goods - discounts.reduce((sum, d) => sum + d.amount, 0) + (shipping ?? 0) + (totals.cardFee ?? 0) - (totals.discount ?? 0)
  if (Math.abs(lines - charged) >= 0.01) {
    console.error(`orders: upd quote lines don't add up (${cents(lines)} against ${charged}); shown without them`)
    return { kind: 'quoted', totals }
  }
  return { kind: 'quoted', totals: { ...totals, goods, ...(discounts.length ? { discounts } : {}) } }
}

/** What UPD would charge for this order (its price check; nothing is saved), for the app to show before it's placed. */
export async function quoteUpdOrder(fetchFn: FetchLike, request: CheckoutRequest, token: string): Promise<UpdQuote> {
  const storeRequest = buildStoreRequest(request, token, new Date(), { dryRun: true })
  try {
    const response = await fetchFn(storeRequest.url, {
      method: 'POST',
      headers: storeRequest.headers,
      body: storeRequest.body,
      signal: AbortSignal.timeout(UPD_QUOTE_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    const quote = readUpdQuote(response.status, body)
    if (quote.kind !== 'quoted') console.error(`orders: upd quote answered ${response.status} (${quote.kind}${quote.kind === 'refused' && quote.reason ? `, ${quote.reason}` : ''})`)
    return quote
  } catch (err) {
    console.error('orders: upd quote request failed:', err instanceof Error ? err.name : 'error')
    return { kind: 'refused', reason: 'upd-quote-request-failed' }
  }
}

// ---------------------------------------------------------------------------
// Starting the card payment.
// ---------------------------------------------------------------------------

/** Where the payment form is hosted: ChargX's own domain (its docs show dashboard.chargx.io/payment-form/…). */
export function isChargxForm(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && (url.hostname === 'chargx.io' || url.hostname.endsWith('.chargx.io'))
  } catch {
    return false
  }
}

/**
 * Starts a UPD card payment, as UPD's spec says (§6: "ChargX, with the sandbox
 * keys"): ChargX's payment request for the order's total, with the order number
 * as `external_order_id` (ChargX's documented reference, echoed back in its
 * webhook) and the customer's details prefilled on the form, returning to the
 * app's own return page. The card is typed on ChargX's form, never in the app.
 *
 * Sandbox only for now: a reply that says it is a production request is
 * refused. Returns the form's address, or undefined when it couldn't start;
 * the order stands either way and is never placed again.
 */
const UPD_CARD_URL = 'https://www.usapeptidedepot.com/api/checkout/card'

/**
 * Starts a UPD card payment the way UPD's website does and its developer asked for (19 November 2026): POST
 * /api/checkout/card with the order number and the order reply's `payment.token` (good for 30 minutes), answered
 * with `{ data: { paymentUrl, orderNumber, mode } }`. UPD's server holds the payment key.
 *
 * UPD's developer (20 November 2026): this route is for the live app only and charges REAL cards (`mode:
 * "live"`). It is the production card route (checkoutSettings), and only there. A link whose `mode` doesn't match
 * the environment (`live` in production, `sandbox` anywhere else) is never handed to the customer.
 */
export async function startUpdCardPayment(
  fetchFn: FetchLike,
  input: { orderNumber: string; paymentToken: string; environment: AppEnvironment },
): Promise<string | undefined> {
  try {
    const response = await fetchFn(UPD_CARD_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ orderNumber: input.orderNumber, token: input.paymentToken, method: 'card' }),
      signal: AbortSignal.timeout(15_000),
    })
    const body: unknown = await response.json().catch(() => null)
    const data = isRecord(body) && isRecord(body.data) ? body.data : {}
    const paymentUrl = data.paymentUrl
    if (!response.ok) {
      console.error(`orders: upd card payment answered ${response.status}`)
      return undefined
    }
    const expectedMode = input.environment === 'production' ? 'live' : 'sandbox'
    if (data.mode !== expectedMode) {
      console.error(`orders: upd card payment is not a ${expectedMode} one; not used`)
      return undefined
    }
    if (isAllowedPaymentUrl(paymentUrl, 'upd')) return paymentUrl
    console.error(`orders: upd card payment link refused: ${refusedLinkReason(paymentUrl)}`)
    return undefined
  } catch (err) {
    console.error('orders: upd card payment failed:', err instanceof Error ? err.name : 'error')
    return undefined
  }
}

export async function startChargxPayment(
  fetchFn: FetchLike,
  input: {
    publishableKey: string
    orderNumber: string
    amount: number
    customer: CheckoutRequest['customer']
    /** The site's own origin, for the return page. */
    origin: string
    /** Dev only (vite.config.ts): a local pretend form instead of ChargX's. */
    mockFormOrigin?: string
  },
): Promise<string | undefined> {
  const back = (result: 'success' | 'cancel') =>
    `${input.origin}/pay-return.html?order=${encodeURIComponent(input.orderNumber)}&result=${result}`
  let checkoutUrl: unknown
  let production: unknown
  try {
    const response = await fetchFn(CHARGX_PAYMENT_REQUEST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-publishable-api-key': input.publishableKey },
      body: JSON.stringify({ amount: input.amount, currency: 'usd', type: 'card', success_url: back('success'), cancel_url: back('cancel') }),
      signal: AbortSignal.timeout(15_000),
    })
    const body: unknown = await response.json().catch(() => null)
    const request = isRecord(body) && isRecord(body.payment_request) ? body.payment_request : undefined
    checkoutUrl = request?.checkout_url
    production = request?.isProduction
    if (!response.ok) console.error(`orders: chargx payment request answered ${response.status}`)
  } catch (err) {
    console.error('orders: chargx payment request failed:', err instanceof Error ? err.name : 'error')
    return undefined
  }
  if (production === true) {
    console.error('orders: chargx answered with a production payment request while checkout is in sandbox; not used')
    return undefined
  }
  if (typeof checkoutUrl !== 'string') return undefined
  const allowed = isChargxForm(checkoutUrl) || (input.mockFormOrigin !== undefined && checkoutUrl.startsWith(`${input.mockFormOrigin}/`))
  if (!allowed) {
    console.error('orders: chargx payment form refused (not on chargx.io)')
    return undefined
  }
  const url = new URL(checkoutUrl)
  const { address } = input.customer
  const prefill: Record<string, string | undefined> = {
    external_order_id: input.orderNumber,
    email: input.customer.email,
    'phone-number': input.customer.phone,
    'street-address': address.line1,
    'unit-address': address.line2,
    city: address.city,
    state: address.region,
    'zip-code': address.postalCode,
    country: 'US',
  }
  for (const [key, value] of Object.entries(prefill)) if (value) url.searchParams.set(key, value)
  return url.toString()
}

/**
 * A store's payment link may be on its own site, which can refuse to be shown
 * inside another. If the link simply forwards to ChargX's form, that form can be
 * shown inside the app instead; this asks where it forwards, without following
 * it. Undefined when it doesn't forward to ChargX (the link then opens
 * full-screen).
 */
export async function findChargxForward(fetchFn: FetchLike, paymentUrl: string): Promise<string | undefined> {
  try {
    const response = await fetchFn(paymentUrl, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(4000) })
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
    if (!location) return undefined
    const target = new URL(location, paymentUrl).toString()
    return isChargxForm(target) ? target : undefined
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// The handler.
// ---------------------------------------------------------------------------

const STORE_TIMEOUT_MS = 20_000

export type OrderResponseBody =
  /**
   * `paymentUrl` opens full-screen; `embedUrl`, when there is one, is ChargX's own form, shown inside the app.
   * `paymentTracked`: this site hears when the card payment goes through (its ChargX webhook), so the app may wait
   * for it; otherwise the store confirms the payment by email.
   */
  | { ok: true; orderNumber: string; status?: string; totals?: OrderTotals; paymentUrl?: string; embedUrl?: string; paymentTracked?: true }
  | { ok: false; error: 'checkout-off' | 'invalid' | 'refused' | 'unconfirmed' | 'unauthorized'; field?: string; message?: string; reason?: string }

/**
 * Whether a placed order's payment can be heard of here: a card payment, on a site whose webhook with the company taking
 * it is set up. ChargX's webhook doesn't hear of Givver's payments (UPD's developer, 24 December 2026), so each has its own.
 */
function tracked(env: Record<string, string | undefined>, method: PaymentMethod, paymentUrl: string | undefined): true | undefined {
  if (method !== 'card' || !paymentUrl) return undefined
  return (isGivverHost(new URL(paymentUrl).hostname) ? env.GIVVER_WEBHOOK_SECRET : env.CHARGX_WEBHOOK_SECRET) ? true : undefined
}

function reply(body: OrderResponseBody, status: number): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/**
 * Only the site's own pages may place orders: a browser always sends Origin on
 * a POST, and it has to be this site's.
 */
function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return origin === new URL(req.url).origin
  } catch {
    return false
  }
}

/**
 * The checks an order or a quote passes before it reaches the store: a POST of JSON from this site's own pages, on a
 * site that takes orders, a valid order, and the customer's sign-in. A quote doesn't need the research-use box ticked
 * yet: it's asked for to show the total before the customer places the order, and nothing is saved.
 */
async function readOrderRequest<T = CheckoutRequest>(
  req: Request,
  brand: CatalogueBrand,
  env: Record<string, string | undefined>,
  environment: AppEnvironment,
  options: { quote?: boolean; parse?: (input: unknown) => { ok: true; request: T } | { ok: false; field: string } } = {},
): Promise<Response | { settings: CheckoutSettings & { ok: true }; parsed: { ok: true; request: T }; token: string }> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } })
  if (!isSameOrigin(req)) return new Response('Forbidden', { status: 403 })
  if (!(req.headers.get('content-type') ?? '').startsWith('application/json')) return reply({ ok: false, error: 'invalid', field: 'body' }, 415)

  const settings = checkoutSettings(brand, env, environment)
  if (!settings.ok) {
    console.error(`orders: checkout is off for ${brand}: ${settings.reason}`)
    return reply({ ok: false, error: 'checkout-off' }, 503)
  }

  const text = await req.text()
  if (text.length > MAX_BODY_CHARS) return reply({ ok: false, error: 'invalid', field: 'body' }, 413)
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch {
    return reply({ ok: false, error: 'invalid', field: 'body' }, 400)
  }
  if (options.quote && isRecord(input)) input = { ...input, researchUseAck: true }
  const parsed = options.parse ? options.parse(input) : (parseCheckoutRequest(input, brand) as { ok: true; request: T } | { ok: false; field: string })
  if (!parsed.ok) return reply({ ok: false, error: 'invalid', field: parsed.field }, 400)

  // Both stores take app orders from signed-in customers only (UPD's developer, 20 November 2026; PCR's, 27
  // November), so one without a sign-in isn't sent. That also covers spending rewards, which needs the account.
  const token = customerToken(req.headers.get('authorization'))
  if (!token) return reply({ ok: false, error: 'unauthorized' }, 401)
  return { settings, parsed, token }
}

/**
 * What became of the customer's promo code, for the line under the code box: the store refused it (with its message,
 * when it sent one; the total is then the order without the code), or the store's deal saved more and the code wasn't
 * used (Peptides CR: "the bigger saving wins, never both"), with the deal's name.
 */
export type PromoAnswer = { status: 'refused'; message?: string } | { status: 'deal-better'; deal?: string }

export type QuoteResponseBody =
  | { ok: true; totals: OrderTotals; promo?: PromoAnswer }
  | { ok: false; error: 'checkout-off' | 'invalid' | 'refused' | 'unauthorized'; field?: string; message?: string; reason?: string }

/**
 * POST /api/orders/quote: what the store would charge for this order, without placing it, so the checkout shows the
 * real total and its discounts (the store's deal by name) before the customer taps Place order. Both stores' `dryRun`:
 * Peptides CR's (netlify/lib/pcrOrders.ts) and UPD's (18 December 2026, readUpdQuote). The same body and checks as
 * an order, apart from the research box.
 */
export async function handleQuoteRequest(
  req: Request,
  brand: CatalogueBrand,
  env: Record<string, string | undefined>,
  environment: AppEnvironment,
  fetchFn: FetchLike,
): Promise<Response> {
  const send = (body: QuoteResponseBody, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
  // `cart: true`: the cart alone, before the customer's details (Peptides CR only).
  const parse = (input: unknown): { ok: true; request: CheckoutRequest | CartQuoteRequest } | { ok: false; field: string } =>
    isRecord(input) && input.cart === true ? (brand === 'pcr' ? parseCartQuote(input) : { ok: false, field: 'cart' }) : parseCheckoutRequest(input, brand)
  const read = await readOrderRequest(req, brand, env, environment, { quote: true, parse })
  if (read instanceof Response) return read
  const { request } = read.parsed
  const { token } = read
  const quote = async (asked: CheckoutRequest | CartQuoteRequest) =>
    brand === 'pcr'
      ? await quotePcrOrder(fetchFn, asked, token)
      : 'cart' in asked
        ? ({ kind: 'refused', field: 'cart' } as UpdQuote)
        : await quoteUpdOrder(fetchFn, asked, token)
  let result = await quote(request)
  let promo = result.kind === 'quoted' ? result.promo : undefined
  // Refused with a 400 and a promo code (PCR: "A bad code gives a 400"): asked again without the code. When that one
  // is priced, the code was the problem: the customer sees the store's message under the code, and the total
  // without it. Nothing is saved either way.
  if (result.kind === 'refused' && result.status === 400 && request.promoCode) {
    const withoutCode = { ...request }
    delete withoutCode.promoCode
    const again = await quote(withoutCode)
    if (again.kind === 'quoted') {
      promo = { status: 'refused', ...(result.message ? { message: result.message } : {}) }
      result = again
    }
  }
  if (result.kind === 'quoted') return send({ ok: true, totals: result.totals, ...(promo ? { promo } : {}) }, 200)
  if (result.kind === 'unauthorized') return send({ ok: false, error: 'unauthorized' }, 401)
  if (result.kind === 'refused') {
    if (result.field === 'items' && !result.message) return send({ ok: false, error: 'invalid', field: 'items' }, 400)
    return send({ ok: false, error: 'refused', ...(result.message ? { message: result.message } : {}), ...(result.reason ? { reason: result.reason } : {}) }, 422)
  }
  // A quote never places an order, so it can't come back placed or unconfirmed; anything else is no quote.
  return send({ ok: false, error: 'refused', ...('reason' in result && result.reason ? { reason: result.reason } : {}) }, 422)
}

export async function handleOrderRequest(
  req: Request,
  brand: CatalogueBrand,
  env: Record<string, string | undefined>,
  environment: AppEnvironment,
  fetchFn: FetchLike,
): Promise<Response> {
  const read = await readOrderRequest(req, brand, env, environment)
  if (read instanceof Response) return read
  const { settings, parsed, token } = read

  if (settings.brand === 'pcr') {
    const result = await placePcrOrder(fetchFn, parsed.request, token)
    if (result.kind === 'placed') {
      const { orderNumber, totals, paymentUrl } = result
      console.log(`orders: pcr ${orderNumber} placed (${parsed.request.paymentMethod}${paymentUrl ? ', payment link' : ''}${parsed.request.redeem ? ', redeem' : ''}${parsed.request.ref ? ', invite' : ''})`)
      return reply({ ok: true, orderNumber, totals, paymentUrl, paymentTracked: tracked(env, parsed.request.paymentMethod, paymentUrl) }, 200)
    }
    if (result.kind === 'refused') {
      if (result.field === 'items' && !result.message) return reply({ ok: false, error: 'invalid', field: 'items' }, 400)
      return reply({ ok: false, error: 'refused', message: result.message, ...(result.reason ? { reason: result.reason } : {}) }, 422)
    }
    if (result.kind === 'unauthorized') return reply({ ok: false, error: 'unauthorized' }, 401)
    return reply({ ok: false, error: 'unconfirmed', reason: result.reason }, 502)
  }

  const storeRequest = buildStoreRequest(parsed.request, token)
  let answer: StoreAnswer
  try {
    const response = await fetchFn(storeRequest.url, {
      method: 'POST',
      headers: storeRequest.headers,
      body: storeRequest.body,
      signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
    })
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      // Not JSON: unconfirmed, below.
    }
    answer = readStoreAnswer(response.status, body)
    if (answer.kind !== 'placed') console.error(`orders: upd store answered ${response.status} (${answer.kind})`)
  } catch (err) {
    // A timeout can land after the store created the order, so this is "unconfirmed", not "failed".
    console.error('orders: upd store request failed:', err instanceof Error ? err.name : 'error')
    answer = { kind: 'unconfirmed' }
  }

  if (answer.kind === 'placed') {
    const { orderNumber, status, totals } = answer
    let paymentUrl = answer.paymentUrl
    let embedUrl: string | undefined
    if (parsed.request.paymentMethod === 'card') {
      if (!paymentUrl && settings.cardRoute === 'store') {
        if (answer.paymentToken) {
          paymentUrl = await startUpdCardPayment(fetchFn, { orderNumber, paymentToken: answer.paymentToken, environment: settings.environment })
        }
        else if (totals?.total !== 0) console.error('orders: upd order reply has no payment token; no card payment started')
        if (paymentUrl) embedUrl = isChargxForm(paymentUrl) ? paymentUrl : await findChargxForward(fetchFn, paymentUrl)
      } else if (!paymentUrl && settings.chargxKey && totals?.total) {
        paymentUrl = await startChargxPayment(fetchFn, {
          publishableKey: settings.chargxKey,
          orderNumber,
          amount: totals.total,
          customer: parsed.request.customer,
          origin: new URL(req.url).origin,
          mockFormOrigin: env.MOCK_PAYMENT_FORM_ORIGIN,
        })
        embedUrl = paymentUrl
      } else if (paymentUrl) {
        embedUrl = isChargxForm(paymentUrl) ? paymentUrl : await findChargxForward(fetchFn, paymentUrl)
      }
    }
    console.log(
      `orders: upd ${orderNumber} placed (${parsed.request.paymentMethod}${paymentUrl ? ', payment link' : ''}${embedUrl ? ', in app' : ''}${parsed.request.promoCode ? ', promo code' : ''})`,
    )
    return reply({ ok: true, orderNumber, status, totals, paymentUrl, embedUrl, paymentTracked: tracked(env, parsed.request.paymentMethod, paymentUrl) }, 200)
  }
  if (answer.kind === 'refused') return reply({ ok: false, error: 'refused', message: answer.message }, 422)
  if (answer.kind === 'unauthorized') return reply({ ok: false, error: 'unauthorized' }, 401)
  return reply({ ok: false, error: 'unconfirmed' }, 502)
}

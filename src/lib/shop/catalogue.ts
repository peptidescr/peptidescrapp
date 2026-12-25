/**
 * The Shop's product list (Part B, browse only). Read from the same
 * /api/catalogue response the compound sync uses (netlify/lib/catalogue.ts),
 * but kept whole: prices, images and descriptions, which the compound sync
 * drops. Online only, by nature; nothing is stored on the device.
 *
 * Prices here are shelf prices for showing. An order is priced by the store
 * itself (both stores ignore any price sent to them), so nothing shown here is
 * ever what gets charged.
 */
import { useSyncExternalStore } from 'react'
import type { BrandId } from '../../brand'
import type { Locale } from '../units'
import { sanitizeText } from '../sanitize'
import { httpsUrl, isRecord } from '../untrusted'

export type ShopCurrency = 'USD' | 'CRC'

export interface ShopPrice {
  currency: ShopCurrency
  amount: number
}

/** Mirrors netlify/lib/catalogue.ts's StoreProduct; the app and functions are separate builds. */
export interface ShopProduct {
  name: string
  slug: string
  category?: string
  inStock: boolean
  url?: string
  id?: string
  price?: ShopPrice
  regularPrice?: ShopPrice
  /** The store's own "as low as" price per vial when buying several; what one costs is `price`. */
  lowPrice?: ShopPrice
  /** The price in local currency for reference: Peptides CR's colones under the dollars it charges. */
  altPrice?: ShopPrice
  imageUrl?: string
  thumbnailUrl?: string
  description?: string
  descriptionEn?: string
  descriptionEs?: string
  stock?: number
  coaUrl?: string
  /** The store's own specifications (purity, appearance…) and how to store it, when it sends them. */
  specs?: ShopSpec[]
  specsEs?: ShopSpec[]
  storage?: string
  storageEs?: string
  /** What an order names it by; only on products the store takes orders for in the app. */
  orderRef?: string
}

export interface ShopSpec {
  title: string
  value: string
}

interface ShopText {
  en?: string
  es?: string
}

interface ShopSpendTier {
  minUsd: number
  offUsd?: number
  percent?: number
}

export interface ShopDeal {
  name: ShopText
  headline?: ShopText
  note?: ShopText
  startsAt?: string
  endsAt?: string
  spendTiers: ShopSpendTier[]
}

/** The store's offers as it sends them, for showing only (mirrors netlify/lib/catalogue.ts's StorePromotion). */
export interface ShopPromotion {
  deal?: ShopDeal
  volumeTiers?: { minUnits: number; percent: number }[]
}

/** Below this many units, the Shop says how many are left. */
export const LOW_STOCK = 5

const MAX_PRODUCTS = 1000
const MAX_SPECS = 30
const MAX_SPEC_VALUE = 500
const MAX_TEXT = 200
const MAX_DESCRIPTION = 1500
const MAX_PRICE = 100_000_000

function cleanText(value: unknown, max = MAX_TEXT): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = sanitizeText(value, max).trim()
  return text || undefined
}

function price(value: unknown): ShopPrice | undefined {
  if (!isRecord(value)) return undefined
  const { currency, amount } = value
  if (currency !== 'USD' && currency !== 'CRC') return undefined
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > MAX_PRICE) return undefined
  return { currency, amount }
}

function readSpecs(value: unknown): ShopSpec[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, MAX_SPECS).flatMap((row) => {
    const title = isRecord(row) ? cleanText(row.title) : undefined
    const text = isRecord(row) ? cleanText(row.value, MAX_SPEC_VALUE) : undefined
    return title && text ? [{ title, value: text }] : []
  })
}

/** Whether the server says this site takes orders in the app (guest checkout, B1). */
function parseCheckoutFlag(input: unknown): boolean {
  return isRecord(input) && input.checkout === true
}

/**
 * The server's response, checked like any outside input: anything that isn't
 * this brand's catalogue is rejected whole (null), and a malformed product is
 * skipped.
 */
export function parseShopProducts(input: unknown, brand: BrandId): ShopProduct[] | null {
  if (!isRecord(input) || input.version !== 1 || input.brand !== brand) return null
  if (!Array.isArray(input.products) || input.products.length > MAX_PRODUCTS) return null
  const products: ShopProduct[] = []
  for (const raw of input.products) {
    if (!isRecord(raw)) continue
    const name = cleanText(raw.name)
    const slug = cleanText(raw.slug)
    if (!name || !slug) continue
    const product: ShopProduct = { name, slug, inStock: raw.inStock === true }
    const category = cleanText(raw.category)
    if (category) product.category = category
    const id = cleanText(raw.id)
    if (id) product.id = id
    const orderRef = cleanText(raw.orderRef)
    if (orderRef && /^[A-Za-z0-9-]{1,120}$/.test(orderRef)) product.orderRef = orderRef
    for (const key of ['url', 'imageUrl', 'thumbnailUrl', 'coaUrl'] as const) {
      const url = httpsUrl(raw[key])
      if (url) product[key] = url
    }
    const now = price(raw.price)
    if (now) {
      product.price = now
      const was = price(raw.regularPrice)
      if (was && was.currency === now.currency && was.amount > now.amount) product.regularPrice = was
      const low = price(raw.lowPrice)
      if (low && low.currency === now.currency && low.amount < now.amount) product.lowPrice = low
      const alt = price(raw.altPrice)
      if (alt && alt.currency !== now.currency) product.altPrice = alt
    }
    for (const key of ['description', 'descriptionEn', 'descriptionEs'] as const) {
      const text = cleanText(raw[key], MAX_DESCRIPTION)
      if (text) product[key] = text
    }
    for (const key of ['storage', 'storageEs'] as const) {
      const text = cleanText(raw[key])
      if (text) product[key] = text
    }
    for (const key of ['specs', 'specsEs'] as const) {
      const specs = readSpecs(raw[key])
      if (specs.length > 0) product[key] = specs
    }
    if (typeof raw.stock === 'number' && Number.isInteger(raw.stock) && raw.stock >= 0) product.stock = raw.stock
    products.push(product)
  }
  return products
}

function shopText(value: unknown): ShopText | undefined {
  if (!isRecord(value)) return undefined
  const en = cleanText(value.en)
  const es = cleanText(value.es)
  return en || es ? { ...(en ? { en } : {}), ...(es ? { es } : {}) } : undefined
}

function positive(value: unknown, max = MAX_PRICE): number | undefined {
  return typeof value === 'number' && value > 0 && value <= max ? value : undefined
}

function isoDate(value: unknown): string | undefined {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined
}

export function parsePromotion(input: unknown): ShopPromotion | undefined {
  const raw = isRecord(input) && isRecord(input.promotion) ? input.promotion : undefined
  if (!raw) return undefined
  const promotion: ShopPromotion = {}
  const deal = isRecord(raw.deal) ? raw.deal : undefined
  const name = shopText(deal?.name)
  if (deal && name) {
    const spendTiers = (Array.isArray(deal.spendTiers) ? deal.spendTiers.filter(isRecord) : []).flatMap((tier): ShopSpendTier[] => {
      const minUsd = positive(tier.minUsd)
      const offUsd = positive(tier.offUsd)
      const percent = positive(tier.percent, 100)
      if (!minUsd || (!offUsd && !percent)) return []
      return [{ minUsd, ...(offUsd ? { offUsd } : { percent }) }]
    })
    promotion.deal = { name, spendTiers, headline: shopText(deal.headline), note: shopText(deal.note), startsAt: isoDate(deal.startsAt), endsAt: isoDate(deal.endsAt) }
  }
  const volumeTiers = (Array.isArray(raw.volumeTiers) ? raw.volumeTiers.filter(isRecord) : []).flatMap((tier) => {
    const minUnits = positive(tier.minUnits)
    const percent = positive(tier.percent, 100)
    return minUnits && percent ? [{ minUnits, percent }] : []
  })
  if (volumeTiers.length > 0) promotion.volumeTiers = volumeTiers
  return promotion.deal || promotion.volumeTiers ? promotion : undefined
}

/** The deal, while it's running. */
export function currentDeal(promotion: ShopPromotion | undefined, now: number): ShopDeal | undefined {
  const deal = promotion?.deal
  if (!deal) return undefined
  if (deal.startsAt && Date.parse(deal.startsAt) > now) return undefined
  if (deal.endsAt && Date.parse(deal.endsAt) < now) return undefined
  return deal
}

/**
 * The products to show now. The store's "as low as" prices count its deal in, so once the deal in this (cached) list
 * is over they're left out until a fresh list comes.
 */
export function productsNow(products: ShopProduct[], promotion: ShopPromotion | undefined, now: number): ShopProduct[] {
  if (!promotion?.deal || currentDeal(promotion, now)) return products
  return products.map((p) => (p.lowPrice ? { ...p, lowPrice: undefined } : p))
}

/** A store text in the reader's language, else in the other one. */
export function textFor(text: ShopText | undefined, locale: Locale): string | undefined {
  return locale === 'es-CR' ? (text?.es ?? text?.en) : (text?.en ?? text?.es)
}

/** "$79", "$79.50", "₡70 176": whole amounts without decimals, and colones never with any. */
export function formatPrice(value: ShopPrice, locale: Locale): string {
  const whole = Number.isInteger(value.amount) || value.currency === 'CRC'
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: value.currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(value.amount)
}

/** The description in the reader's language when the store wrote one, else whatever it wrote. */
export function descriptionFor(product: ShopProduct, locale: Locale): string | undefined {
  const own = locale === 'es-CR' ? product.descriptionEs : product.descriptionEn
  return own ?? product.description ?? product.descriptionEn ?? product.descriptionEs
}

export interface Lot {
  units: number
  /** What the store takes off at this many; absent for the shelf price. */
  percent?: number
  each: ShopPrice
  total: ShopPrice
}

/**
 * How many vials to pick from: one, then each of the store's own volume discounts, with what that comes to. None
 * when the store gives no discounts, or none on this product (it has no "as low as" price: Peptides CR's BAC water).
 */
export function lotsFor(product: ShopProduct, tiers: ShopPromotion['volumeTiers']): Lot[] {
  const { price: shelf, lowPrice } = product
  if (!shelf || !lowPrice || !tiers?.length) return []
  const cents = (amount: number): ShopPrice => ({ currency: shelf.currency, amount: Math.round(amount * 100) / 100 })
  return [
    { units: 1, each: shelf, total: shelf },
    ...tiers
      .filter((tier) => tier.minUnits > 1)
      .sort((a, b) => a.minUnits - b.minUnits)
      .map(({ minUnits, percent }) => {
        const each = shelf.amount * (1 - percent / 100)
        return { units: minUnits, percent, each: cents(each), total: cents(each * minUnits) }
      }),
  ]
}

/** Others to look at: the same product's other sizes (one page on the store), then its category; in stock only. */
export function relatedTo(product: ShopProduct, products: readonly ShopProduct[], count = 4): ShopProduct[] {
  const isSize = (p: ShopProduct) => product.url !== undefined && p.url === product.url
  return filterProducts(products, {})
    .filter((p) => p.inStock && p.slug !== product.slug && (isSize(p) || (product.category !== undefined && p.category === product.category)))
    .sort((a, b) => Number(isSize(b)) - Number(isSize(a)))
    .slice(0, count)
}

/**
 * The store's bacteriostatic water, for the calculator's "Need more BAC water?"
 * card: an orderable product in stock whose name says BAC or bacteriostatic
 * water (not "AA Water", acetic acid water, a different diluent), or that sits in
 * the store's bacteriostatic-water category. The cheapest of those.
 */
export function findBacWater(products: readonly ShopProduct[]): ShopProduct | undefined {
  const isBac = (p: ShopProduct) =>
    /\bbac(teriostatic)?\b[^+]*\bwater\b|\bwater\b[^+]*\bbac(teriostatic)?\b|agua[^+]*bacteriost/i.test(p.name) ||
    /bacteriostatic water|agua bacteriost/i.test(p.category ?? '')
  return products
    .filter((p) => p.orderRef && p.inStock && isBac(p) && !/\bblend\b|\+/i.test(p.name))
    .sort((a, b) => (a.price?.amount ?? Number.POSITIVE_INFINITY) - (b.price?.amount ?? Number.POSITIVE_INFINITY))[0]
}

/** Lower-case, accents off, so "peptido" finds "Péptido". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** The store's categories, by how many products each has, then by name. */
export function categoriesOf(products: readonly ShopProduct[]): string[] {
  const counts = new Map<string, number>()
  for (const p of products) if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name)
}

/** Products matching a search and a category, in-stock first, then by name. */
export function filterProducts(
  products: readonly ShopProduct[],
  { query = '', category = null }: { query?: string; category?: string | null },
): ShopProduct[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return products
    .filter((p) => (category ? p.category === category : true))
    .filter((p) => {
      if (words.length === 0) return true
      const haystack = fold(`${p.name} ${p.category ?? ''}`)
      return words.every((w) => haystack.includes(w))
    })
    .sort((a, b) => Number(b.inStock) - Number(a.inStock) || a.name.localeCompare(b.name, undefined, { numeric: true }))
}

// ---------------------------------------------------------------------------
// Loading: once per page life, shared by every screen that asks.
// ---------------------------------------------------------------------------

type ShopCatalogueState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; products: ShopProduct[]; checkout: boolean; promotion?: ShopPromotion }

let state: ShopCatalogueState = { status: 'loading' }
let started = false
const listeners = new Set<() => void>()

function set(next: ShopCatalogueState): void {
  state = next
  for (const listener of listeners) listener()
}

/** Fetches the list (again, after an error). Never throws. */
export async function loadShopCatalogue(brand: BrandId, fetchFn: typeof fetch = fetch): Promise<void> {
  started = true
  set({ status: 'loading' })
  try {
    const response = await fetchFn('/api/catalogue', { headers: { Accept: 'application/json' } })
    const body: unknown = response.ok ? await response.json() : null
    const products = parseShopProducts(body, brand)
    set(products ? { status: 'ready', products, checkout: parseCheckoutFlag(body), promotion: parsePromotion(body) } : { status: 'error' })
  } catch {
    set({ status: 'error' })
  }
}

export function useShopCatalogue(brand: BrandId): ShopCatalogueState {
  if (!started) void loadShopCatalogue(brand)
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}

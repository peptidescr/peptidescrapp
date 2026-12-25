/**
 * GET /api/catalogue — the brand's own store product list, flattened to one
 * shape. Each site's Netlify function reads only its own store (the brand is
 * the site's VITE_BRAND), and the upstream URLs below are constants: the
 * function takes no input from the caller, so it can't be pointed anywhere else.
 *
 * Deliberately thin: it fetches, checks types, decodes the store's HTML
 * entities and caps sizes, and nothing more. Parsing vial sizes out of names,
 * grouping sizes into one compound and matching store products to the app's
 * own compounds all happen in the app (src/lib/storeCatalogue.ts), which is
 * what knows those compounds.
 *
 * The response carries no customer data in either direction — it's the same
 * public product list for everyone, so it's cached at Netlify's edge.
 */
import { httpsUrl, isRecord } from '../../src/lib/untrusted.ts'

export type CatalogueBrand = 'pcr' | 'upd'

type StoreCurrency = 'USD' | 'CRC'

/**
 * A shelf price, in the currency's major units (79 is $79; 70176 is ₡70,176).
 * For showing only: an order is always priced by the store itself, which
 * ignores any price sent to it, so nothing here is ever charged.
 */
export interface StorePrice {
  currency: StoreCurrency
  amount: number
}

interface StoreSpec {
  title: string
  value: string
}

export interface StoreProduct {
  /** The store's own product name, e.g. "Tirzepatide 60mg". One product per vial size. */
  name: string
  slug: string
  sku?: string
  /** The store's category for it, if it gives one. */
  category?: string
  inStock: boolean
  /** The product page on the store. */
  url?: string
  // Shop fields (Part B). All optional, so the app's compound sync, which reads
  // only the ones above, is unaffected.
  /** The store's own id for the product (a uuid at both stores). PCR's sizes share their product's id. */
  id?: string
  /** What it sells for now. */
  price?: StorePrice
  /** What it sold for before a sale; only present when it's higher than `price`. */
  regularPrice?: StorePrice
  /**
   * The store's own "as low as" price per vial when buying several (`as_low_as`, on Peptides CR's sizes since December
   * 2026: its price at 10 vials with the better of the week's deal and the volume discount). Only when below `price`.
   */
  lowPrice?: StorePrice
  /** The same price in the local currency, for reference (Peptides CR's colones beside the dollars it charges). */
  altPrice?: StorePrice
  /** The store's own image links, loaded from there and never copied (both stores ask for that). */
  imageUrl?: string
  thumbnailUrl?: string
  /** Plain text. `description` is in whatever language the store wrote it; the other two say which. */
  description?: string
  descriptionEn?: string
  descriptionEs?: string
  /** Units in stock, when the store says. */
  stock?: number
  /** Certificate of analysis. */
  coaUrl?: string
  /**
   * Specifications and storage for the product page. UPD's list has them (checked 24 December 2026: readSpecs);
   * Peptides CR's doesn't yet, and would need `specs_es` / `storage_es` too.
   */
  specs?: StoreSpec[]
  specsEs?: StoreSpec[]
  storage?: string
  storageEs?: string
  /**
   * What an order names this product by (guest checkout, Part B phase B1):
   * Peptides CR's partner id, or USA Peptide Depot's slug. Only set when the
   * product came from a source the store takes orders against, so a product
   * from PCR's public list (PCR doesn't take app orders yet) can't go in a cart.
   */
  orderRef?: string
}

/** A text in each language, as the store gives it. */
interface StoreText {
  en?: string
  es?: string
}

/** Spend `minUsd` or more: `offUsd` or `percent` off the order. */
interface SpendTier {
  minUsd: number
  offUsd?: number
  percent?: number
}

/** The store's current offers, for the Shop to show. The store applies them itself; nothing here prices an order. */
interface StorePromotion {
  deal?: { name: StoreText; headline?: StoreText; note?: StoreText; startsAt?: string; endsAt?: string; spendTiers: SpendTier[] }
  volumeTiers?: { minUnits: number; percent: number }[]
}

export interface CatalogueResponse {
  version: 1
  brand: CatalogueBrand
  fetchedAt: string
  products: StoreProduct[]
  promotion?: StorePromotion
  /** Present (true) only when this site takes orders in the app; see netlify/lib/checkout.ts. */
  checkout?: true
}

export type FetchLike = (
  url: string,
  init?: { method?: string; signal?: AbortSignal; headers?: Record<string, string>; body?: string; redirect?: 'follow' | 'manual' },
) => Promise<Response>

/** Peptides CR's own product list, in UPD's format plus vial sizes (its developer, 21 November 2026). */
const PCR_PRODUCTS_URL = 'https://peptidescostarica.net/api/products/'
const PCR_PRODUCT_PAGE = 'https://peptidescostarica.net/product/'
const PCR_SITE = 'https://peptidescostarica.net'
/** The bare domain 308-redirects here; asking the final host directly saves a round trip. */
const UPD_PRODUCTS_URL = 'https://www.usapeptidedepot.com/api/products'
const UPD_PRODUCT_PAGE = 'https://www.usapeptidedepot.com/product/'
const UPD_SITE = 'https://www.usapeptidedepot.com'

/** Sizes kept per product; PCR's longest list is 7 (November 2026). */
const MAX_SIZES = 20
const MAX_SPECS = 20
/** Room for a long peptide's sequence (UPD's longest is about 200 characters). */
const MAX_SPEC_VALUE = 500
const MAX_PRODUCTS = 1000
const MAX_TEXT = 200
/** Descriptions run longer than names; past this the shop shows a cut-off and links the store's page. */
const MAX_DESCRIPTION = 1500
/** A price above this is a typo or a bad response, not a product. */
const MAX_PRICE = 100_000_000
const UPSTREAM_TIMEOUT_MS = 8000

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
}

/** Store text is HTML-escaped ("Copper &amp; Dermatological Peptides"); this turns it back into plain text. */
export function decodeStoreText(value: string): string {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
      if (code[0] === '#') {
        const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
        return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ''
      }
      return NAMED_ENTITIES[code.toLowerCase()] ?? entity
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function text(value: unknown, max = MAX_TEXT): string | undefined {
  if (typeof value !== 'string') return undefined
  const decoded = decodeStoreText(value).slice(0, max)
  return decoded || undefined
}

/** A price as the stores send it (a number, or a numeric string), or undefined. */
function amount(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 && n <= MAX_PRICE ? n : undefined
}

function wholeCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : undefined
}

/** Sets `price`, and `regularPrice` only when it is a real markdown from it. */
function setPrices(product: StoreProduct, currency: StoreCurrency, now: number | undefined, regular: number | undefined): void {
  if (now === undefined) return
  product.price = { currency, amount: now }
  if (regular !== undefined && regular > now) product.regularPrice = { currency, amount: regular }
}

/**
 * A full https link, or a path on the store's own site ("/coas/selank-10mg.jpg", as UPD gives about half its COAs,
 * December 2026) made into a full link on that site. A protocol-relative "//host/…" is refused: it could point anywhere.
 */
function storeFileUrl(value: unknown, site: string): string | undefined {
  if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && value.length <= 500) {
    try {
      return new URL(value, site).href
    } catch {
      return undefined
    }
  }
  return httpsUrl(value)
}

/** The name and slug both stores' /api/products give, or undefined for a hidden, inactive or unsafe entry. */
function readListedProduct(raw: unknown): { raw: Record<string, unknown>; name: string; slug: string } | undefined {
  if (!isRecord(raw)) return undefined
  if (raw.is_hidden === true || raw.is_active === false) return undefined
  const name = text(raw.name)
  const slug = text(raw.slug)
  if (!name || !slug || !/^[a-z0-9-]+$/.test(slug)) return undefined
  return { raw, name, slug }
}

/** The fields both stores' /api/products share (same format), apart from the name, price and stock. */
function readSharedFields(product: StoreProduct, raw: Record<string, unknown>, site: string): void {
  const sku = text(raw.sku)
  if (sku) product.sku = sku
  const category = text(raw.category)
  if (category) product.category = category
  const id = text(raw.id)
  if (id) product.id = id
  const imageUrl = httpsUrl(raw.image) ?? httpsUrl(raw.detail_image)
  if (imageUrl) {
    product.imageUrl = imageUrl
    product.thumbnailUrl = imageUrl
  }
  const description = text(raw.description, MAX_DESCRIPTION)
  if (description) product.description = description
  const descriptionEn = text(raw.description_en, MAX_DESCRIPTION)
  if (descriptionEn) product.descriptionEn = descriptionEn
  const descriptionEs = text(raw.description_es, MAX_DESCRIPTION)
  if (descriptionEs) product.descriptionEs = descriptionEs
  const coaUrl = storeFileUrl(raw.coa_url, site)
  if (coaUrl) product.coaUrl = coaUrl
  const specs = readSpecs(raw.specs, raw)
  if (specs) product.specs = specs
  const specsEs = readSpecs(raw.specs_es)
  if (specsEs) product.specsEs = specsEs
  const storage = text(raw.storage)
  if (storage) product.storage = storage
  const storageEs = text(raw.storage_es)
  if (storageEs) product.storageEs = storageEs
}

/** UPD's own columns that belong with its `specs`, titled in English like them, unless `specs` already says it. */
const SPEC_COLUMNS: { key: string; title: string; said: RegExp }[] = [
  { key: 'purity', title: 'Purity', said: /purity/i },
  { key: 'appearance', title: 'Appearance', said: /appearance/i },
  { key: 'molar_mass', title: 'Molar mass', said: /molar mass|molecular weight/i },
  { key: 'formula', title: 'Formula', said: /formula/i },
  { key: 'cas_number', title: 'CAS number', said: /\bcas\b/i },
  { key: 'sequence', title: 'Sequence', said: /sequence/i },
]

/** The `specs` rows (`[{ title, value }]`), then the columns above from `columns`. */
function readSpecs(value: unknown, columns: Record<string, unknown> = {}): StoreSpec[] | undefined {
  const rows = (Array.isArray(value) ? value.slice(0, MAX_SPECS) : []).flatMap((row) => {
    const title = isRecord(row) ? text(row.title) : undefined
    const said = isRecord(row) ? text(row.value, MAX_SPEC_VALUE) : undefined
    return title && said ? [{ title, value: said }] : []
  })
  const more = SPEC_COLUMNS.flatMap(({ key, title, said }) => {
    const column = text(columns[key], MAX_SPEC_VALUE)
    return column && !rows.some((row) => said.test(row.title)) ? [{ title, value: column }] : []
  })
  // UPD has a few purities that aren't one ("9", "71.83 mg", "16004 IU"): shown only as a percentage.
  const specs = [...rows, ...more].filter((row) => !/^(purity|pureza)/i.test(row.title) || row.value.includes('%'))
  return specs.length > 0 ? specs : undefined
}

/** A sale price is the price now, and the list price becomes the "was" price. */
function readListPrice(product: StoreProduct, raw: Record<string, unknown>): void {
  const listPrice = amount(raw.price)
  const salePrice = amount(raw.sale_price)
  if (salePrice !== undefined && listPrice !== undefined && salePrice < listPrice) setPrices(product, 'USD', salePrice, listPrice)
  else setPrices(product, 'USD', listPrice, amount(raw.original_price_usd))
  readLowPrice(product, raw.as_low_as)
}

/** The store's "as low as" price, only when it's a real saving on the price now. */
function readLowPrice(product: StoreProduct, value: unknown): void {
  const low = amount(value)
  if (low !== undefined && product.price && low < product.price.amount) product.lowPrice = { currency: product.price.currency, amount: low }
}

/** One USA Peptide Depot /api/products entry → StoreProduct. Hidden/inactive products are skipped. */
export function fromUpdProduct(input: unknown): StoreProduct | null {
  const listed = readListedProduct(input)
  if (!listed) return null
  const { raw, name, slug } = listed
  const product: StoreProduct = { name, slug, inStock: raw.in_stock === true, url: UPD_PRODUCT_PAGE + slug, orderRef: slug }
  readSharedFields(product, raw, UPD_SITE)
  readListPrice(product, raw)
  const stock = wholeCount(raw.stock_count)
  if (stock !== undefined) product.stock = stock
  return product
}

/**
 * One Peptides CR /api/products entry → one StoreProduct per vial size. Same format as UPD's, plus `sizes`
 * (`[{ size: "10 mg", price, in_stock }]`): one product, every size on the same page. The app expects one product
 * per size, named the way PCR's own site names them ("GLPTZ 10 mg"), so each size becomes one.
 *
 * Prices are in US dollars: PCR's site shows the same prices in colones at one steady rate (₡68,839 for $155,
 * ₡82,162 for $185, November 2026). Each one's `orderRef` is its own slug: the order function
 * (netlify/lib/pcrOrders.ts) reads this list again to name and price it for PCR's order API.
 * `stock_count` is for the whole product, so it's kept only when there's one size.
 */
export function fromPcrProduct(input: unknown): StoreProduct[] {
  const listed = readListedProduct(input)
  if (!listed) return []
  const { raw, name, slug } = listed
  const base: StoreProduct = { name, slug, inStock: raw.in_stock === true, url: `${PCR_PRODUCT_PAGE}${slug}/`, orderRef: slug }
  readSharedFields(base, raw, PCR_SITE)
  const stock = wholeCount(raw.stock_count)
  const sizes = Array.isArray(raw.sizes) ? raw.sizes.filter(isRecord).slice(0, MAX_SIZES) : []
  if (sizes.length === 0) {
    readListPrice(base, raw)
    if (stock !== undefined) base.stock = stock
    return [base]
  }
  const products: StoreProduct[] = []
  for (const size of sizes) {
    const label = text(size.size, 40)
    const sizeSlug = label ? slugify(label) : ''
    if (!label || !sizeSlug) continue
    const product: StoreProduct = {
      ...base,
      name: `${name} ${label}`,
      slug: `${slug}-${sizeSlug}`,
      orderRef: `${slug}-${sizeSlug}`,
      inStock: base.inStock && size.in_stock !== false,
    }
    if (sizes.length === 1) readListPrice(product, { ...raw, price: size.price, as_low_as: size.as_low_as })
    else {
      setPrices(product, 'USD', amount(size.price), undefined)
      readLowPrice(product, size.as_low_as)
    }
    if (sizes.length === 1 && stock !== undefined) product.stock = stock
    // The product's one picture and COA show one size (GHK-Cu 100 mg showed the 50 mg vial, 17 December 2026); a
    // size's own `image` / `coa_url`, asked of PCR under those names, replace them when PCR sends them.
    const sizeImage = httpsUrl(size.image)
    if (sizeImage) {
      product.imageUrl = sizeImage
      product.thumbnailUrl = sizeImage
    }
    const sizeCoa = storeFileUrl(size.coa_url, PCR_SITE)
    if (sizeCoa) product.coaUrl = sizeCoa
    products.push(product)
  }
  return products
}

/** "Sermorelin 10mg" → "sermorelin-10mg": a slug for a store that gives none. */
function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120)
}

async function getJson(
  fetchFn: FetchLike,
  url: string,
  headers: Record<string, string> = {},
): Promise<{ body: unknown; response: Response }> {
  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    headers: { Accept: 'application/json', ...headers },
  })
  if (!response.ok) throw new Error(`upstream ${response.status}`)
  return { body: await response.json(), response }
}

function dedupeBySlug(products: StoreProduct[]): StoreProduct[] {
  const seen = new Set<string>()
  return products.filter((p) => (seen.has(p.slug) ? false : (seen.add(p.slug), true))).slice(0, MAX_PRODUCTS)
}

function storeText(en: unknown, es: unknown, max: number): StoreText | undefined {
  const out: StoreText = {}
  const enText = text(en, max)
  const esText = text(es, max)
  if (enText) out.en = enText
  if (esText) out.es = esText
  return enText || esText ? out : undefined
}

function isoDate(value: unknown): string | undefined {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
}

const MAX_TIERS = 8

function percentOff(value: unknown): number | undefined {
  const n = amount(value)
  return n !== undefined && n < 100 ? n : undefined
}

/** `data.promotion` as Peptides CR sends it (December 2026). UPD's list has none yet; the same shape would be read. */
function readPromotion(input: unknown): StorePromotion | undefined {
  if (!isRecord(input)) return undefined
  const promotion: StorePromotion = {}
  const deal = isRecord(input.deal) ? input.deal : undefined
  const name = storeText(deal?.name_en, deal?.name_es, 60)
  if (deal && name) {
    const spendTiers = (Array.isArray(deal.spend_tiers) ? deal.spend_tiers.filter(isRecord) : [])
      .flatMap((tier): SpendTier[] => {
        const minUsd = amount(tier.min_total_usd)
        const offUsd = amount(tier.discount_usd)
        const percent = percentOff(tier.discount_pct)
        if (minUsd === undefined || (offUsd === undefined && percent === undefined)) return []
        return [{ minUsd, ...(offUsd !== undefined ? { offUsd } : { percent }) }]
      })
      .sort((a, b) => a.minUsd - b.minUsd)
      .slice(0, MAX_TIERS)
    promotion.deal = { name, spendTiers }
    const headline = storeText(deal.headline_en, deal.headline_es, 120)
    if (headline) promotion.deal.headline = headline
    const note = storeText(deal.note_en, deal.note_es, MAX_TEXT)
    if (note) promotion.deal.note = note
    const startsAt = isoDate(deal.starts_at)
    if (startsAt) promotion.deal.startsAt = startsAt
    const endsAt = isoDate(deal.ends_at)
    if (endsAt) promotion.deal.endsAt = endsAt
  }
  const volumeTiers = (Array.isArray(input.volume_tiers) ? input.volume_tiers.filter(isRecord) : [])
    .flatMap((tier) => {
      const minUnits = wholeCount(tier.min_units)
      const percent = percentOff(tier.discount_pct)
      return minUnits && percent !== undefined ? [{ minUnits, percent }] : []
    })
    .sort((a, b) => a.minUnits - b.minUnits)
    .slice(0, MAX_TIERS)
  if (volumeTiers.length > 0) promotion.volumeTiers = volumeTiers
  return promotion.deal || promotion.volumeTiers ? promotion : undefined
}

/** A store deal's name in each language, as PCR's list gives it ("Deal of the Week" / "Oferta de la semana"). */
export type DealName = StoreText

/** A store's list as its endpoint gives it: the products, and its offers when it sends them. */
interface StoreList {
  products: StoreProduct[]
  promotion?: StorePromotion
}

/**
 * Peptides CR's product list (`{ data: { products: [...] } }`, one product per vial size), its offers, and the name of its current deal (`data.promotion.deal`, added 17 December 2026), for
 * naming the deal's discount in an order's totals.
 */
export async function fetchPcrList(fetchFn: FetchLike): Promise<StoreList & { deal?: DealName }> {
  const { body } = await getJson(fetchFn, PCR_PRODUCTS_URL)
  const data = isRecord(body) && isRecord(body.data) ? body.data : undefined
  if (!data || !Array.isArray(data.products)) throw new Error('unexpected PCR response')
  const products = dedupeBySlug(data.products.flatMap(fromPcrProduct))
  const promotion = readPromotion(data.promotion)
  return { products, ...(promotion ? { promotion } : {}), ...(promotion?.deal ? { deal: promotion.deal.name } : {}) }
}

/** USA Peptide Depot: its site's own product endpoint, `{ data: { products: [...] } }`. */
export async function fetchUpdList(fetchFn: FetchLike): Promise<StoreList> {
  const { body } = await getJson(fetchFn, UPD_PRODUCTS_URL)
  const data = isRecord(body) && isRecord(body.data) ? body.data : undefined
  const list = data?.products
  if (!Array.isArray(list)) throw new Error('unexpected UPD response')
  const products = dedupeBySlug(list.map(fromUpdProduct).filter((p): p is StoreProduct => p !== null))
  const promotion = readPromotion(data?.promotion)
  return { products, ...(promotion ? { promotion } : {}) }
}

export function toCatalogueBrand(value: string | undefined): CatalogueBrand {
  // Same default as vite.config.ts's resolveBrandId.
  return value === 'pcr' ? 'pcr' : 'upd'
}

interface CatalogueOptions {
  /** Whether this site takes orders in the app (checkoutSettings(...).ok). */
  checkout?: boolean
}

export async function handleCatalogueRequest(
  brand: CatalogueBrand,
  fetchFn: FetchLike,
  now: Date = new Date(),
  options: CatalogueOptions = {},
): Promise<Response> {
  let list: StoreList
  try {
    list = brand === 'pcr' ? await fetchPcrList(fetchFn) : await fetchUpdList(fetchFn)
  } catch (err) {
    console.error('catalogue fetch failed', err)
    return new Response('Store unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
  const { products, promotion } = list
  // An empty list is far likelier a store glitch than a store that sells
  // nothing; failing keeps the app on the list it already has.
  if (products.length === 0) {
    return new Response('Store returned no products', { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
  const body: CatalogueResponse = { version: 1, brand, fetchedAt: now.toISOString(), products }
  if (promotion) body.promotion = promotion
  // Checkout needs products the store's order API knows; without any, the shop stays browse-only.
  if (options.checkout && products.some((p) => p.orderRef)) body.checkout = true
  return Response.json(body, {
    headers: {
      // Browsers always revalidate; Netlify's edge serves one copy for an
      // hour, and a stale one for a day while it refetches in the background.
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=3600, stale-while-revalidate=86400',
    },
  })
}

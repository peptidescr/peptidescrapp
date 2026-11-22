import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  decodeStoreText,
  fetchPcrPartnerProducts,
  fetchPcrProducts,
  fromPcrPartnerProduct,
  fetchUpdProducts,
  fromUpdProduct,
  fromPcrProduct,
  handleCatalogueRequest,
  toCatalogueBrand,
  type CatalogueResponse,
  type FetchLike,
} from './catalogue.ts'

// Trimmed from the stores' real responses (UPD October 2026, PCR November 2026).
const pcrFixture: unknown = JSON.parse(readFileSync(new URL('./fixtures/pcr-products.json', import.meta.url), 'utf8'))
const updFixture: unknown = JSON.parse(readFileSync(new URL('./fixtures/upd-products.json', import.meta.url), 'utf8'))

function json(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json', ...headers } })
}

describe('decodeStoreText', () => {
  it('turns HTML-escaped store text back into plain text', () => {
    expect(decodeStoreText('Copper &amp; Dermatological Peptides')).toBe('Copper & Dermatological Peptides')
    expect(decodeStoreText('A &#8211; B &#x2014; C')).toBe('A – B — C')
    expect(decodeStoreText('<b>Bold</b>  name\n')).toBe('Bold name')
    expect(decodeStoreText('&unknown; &#0;')).toBe('&unknown;')
  })
})

const pcrList = (pcrFixture as { data: { products: Record<string, unknown>[] } }).data.products
const pcrRaw = (slug: string) => pcrList.find((p) => p.slug === slug)

describe('fromPcrProduct', () => {
  it("turns each vial size into one product, named like PCR's own site, priced in USD, browse only", () => {
    const sizes = fromPcrProduct(pcrRaw('glptz'))
    expect(sizes.map((p) => p.name)).toEqual(['GLPTZ 10 mg', 'GLPTZ 15 mg', 'GLPTZ 20 mg', 'GLPTZ 30 mg', 'GLPTZ 40 mg', 'GLPTZ 60 mg', 'GLPTZ 120 mg'])
    expect(sizes[0]).toEqual({
      name: 'GLPTZ 10 mg',
      slug: 'glptz-10-mg',
      inStock: true,
      url: 'https://peptidescostarica.net/product/glptz/',
      category: 'Metabolic & GLP-1 Compounds',
      id: '32462e2e-b79a-44f9-8abc-949b9e65eed6',
      imageUrl: (pcrRaw('glptz') as { image: string }).image,
      thumbnailUrl: (pcrRaw('glptz') as { image: string }).image,
      price: { currency: 'USD', amount: 155 },
    })
    // A size the store marks out of stock; the product's stock count isn't split between sizes.
    expect(sizes[4]).toMatchObject({ name: 'GLPTZ 40 mg', inStock: false, price: { currency: 'USD', amount: 245 } })
    expect(sizes.some((p) => p.stock !== undefined || p.orderRef !== undefined)).toBe(false)
  })

  it('keeps the stock count, descriptions and COA for a product with one size', () => {
    const [bpc] = fromPcrProduct(pcrRaw('bpc-157'))
    expect(bpc).toMatchObject({ name: 'BPC-157 10 mg', slug: 'bpc-157-10-mg', stock: 11, price: { currency: 'USD', amount: 90 } })
    expect(bpc?.coaUrl).toMatch(/^https:/)
    expect(fromPcrProduct(pcrRaw('bac-water')).map((p) => p.name)).toEqual(['BAC Water 3 ml', 'BAC Water 10 ml'])
  })

  it("reads a product without sizes like UPD's, and skips hidden, inactive or unsafe ones", () => {
    const base = { name: 'A', slug: 'a', in_stock: true, price: 50, sale_price: 40 }
    expect(fromPcrProduct(base)).toEqual([
      { name: 'A', slug: 'a', inStock: true, url: 'https://peptidescostarica.net/product/a/', price: { currency: 'USD', amount: 40 }, regularPrice: { currency: 'USD', amount: 50 } },
    ])
    expect(fromPcrProduct({ ...base, is_hidden: true })).toEqual([])
    expect(fromPcrProduct({ ...base, is_active: false })).toEqual([])
    expect(fromPcrProduct({ ...base, slug: '../admin' })).toEqual([])
    expect(fromPcrProduct(null)).toEqual([])
    expect(fromPcrProduct({ ...base, sizes: [{ size: '', price: 1 }, { size: '5 mg', price: 1e12 }] })).toEqual([
      { name: 'A 5 mg', slug: 'a-5-mg', inStock: true, url: 'https://peptidescostarica.net/product/a/' },
    ])
  })
})

describe('fromUpdProduct', () => {
  it('flattens a real USA Peptide Depot product and links its product page', () => {
    const [first] = (updFixture as { data: { products: unknown[] } }).data.products
    expect(fromUpdProduct(first)).toEqual({
      name: 'BPC-157 5mg',
      slug: 'bpc-157-5mg',
      orderRef: 'bpc-157-5mg',
      sku: 'USP-BPC157-5',
      category: 'Extracellular Matrix and Cell-Migration Peptides',
      inStock: true,
      url: 'https://www.usapeptidedepot.com/product/bpc-157-5mg',
      id: 'ccd695b8-0a3f-4669-bba7-33fbdfc4ae26',
      price: { currency: 'USD', amount: 45 },
    })
  })

  it('skips hidden or inactive products and unsafe slugs', () => {
    const base = { name: 'A 5mg', slug: 'a-5mg', in_stock: true }
    expect(fromUpdProduct({ ...base, is_hidden: true })).toBeNull()
    expect(fromUpdProduct({ ...base, is_active: false })).toBeNull()
    expect(fromUpdProduct({ ...base, slug: '../admin' })).toBeNull()
  })
})

describe('shop fields', () => {
  const upd = {
    id: '5ef7f684-40c9-424e-a15c-d42cd6288623',
    slug: '5-amino-1-mq',
    name: '5 Amino 1 MQ 50mg',
    price: 79,
    sale_price: 69,
    in_stock: true,
    stock_count: 50,
    image: 'https://example.supabase.co/storage/v1/object/public/product-media/a.png',
    description_en: 'For research.',
    description_es: 'Para investigación.',
    coa_url: 'https://example.com/coa.pdf',
  }

  it('reads a UPD sale as the price now, with the list price as the "was" price', () => {
    const product = fromUpdProduct(upd)
    expect(product?.price).toEqual({ currency: 'USD', amount: 69 })
    expect(product?.regularPrice).toEqual({ currency: 'USD', amount: 79 })
    expect(fromUpdProduct({ ...upd, sale_price: null })?.price).toEqual({ currency: 'USD', amount: 79 })
  })

  it('keeps UPD\'s image, descriptions in both languages, stock and COA', () => {
    const product = fromUpdProduct(upd)
    expect(product?.imageUrl).toBe(upd.image)
    expect(product?.descriptionEn).toBe('For research.')
    expect(product?.descriptionEs).toBe('Para investigación.')
    expect(product?.stock).toBe(50)
    expect(product?.coaUrl).toBe('https://example.com/coa.pdf')
  })

  it('drops prices that are not positive numbers, and links that are not https', () => {
    for (const price of [0, -5, 'abc', null, 1e12]) {
      expect(fromUpdProduct({ ...upd, sale_price: null, price })?.price).toBeUndefined()
    }
    const unsafe = fromUpdProduct({ ...upd, image: 'javascript:alert(1)', coa_url: 'http://example.com/coa.pdf' })
    expect(unsafe?.imageUrl).toBeUndefined()
    expect(unsafe?.coaUrl).toBeUndefined()
  })
})

describe('fetchers', () => {
  it('reads the PCR endpoint, one product per size', async () => {
    const urls: string[] = []
    const products = await fetchPcrProducts(async (url) => (urls.push(url), json(pcrFixture)))
    expect(urls).toEqual(['https://peptidescostarica.net/api/products/'])
    expect(products).toHaveLength(7 + 1 + 1 + 2)
  })

  it('reads the UPD endpoint', async () => {
    const products = await fetchUpdProducts(async () => json(updFixture))
    expect(products.map((p) => p.slug)).toContain('glp3-10mg')
    expect(products).toHaveLength(7)
  })

  it('throws on an unexpected shape or a failed request', async () => {
    await expect(fetchUpdProducts(async () => json({ products: [] }))).rejects.toThrow()
    await expect(fetchPcrProducts(async () => new Response('nope', { status: 500 }))).rejects.toThrow()
    await expect(fetchPcrProducts(async () => json([]))).rejects.toThrow()
  })
})

describe('handleCatalogueRequest', () => {
  const now = new Date('2026-10-02T12:00:00Z')

  it('returns the brand, a timestamp and the products, cached at the edge', async () => {
    const res = await handleCatalogueRequest('upd', async () => json(updFixture), now)
    expect(res.status).toBe(200)
    expect(res.headers.get('Netlify-CDN-Cache-Control')).toContain('s-maxage=3600')
    const body = (await res.json()) as CatalogueResponse
    expect(body).toMatchObject({ version: 1, brand: 'upd', fetchedAt: '2026-10-02T12:00:00.000Z' })
    expect(body.products).toHaveLength(7)
  })

  it('answers 502, uncached, when the store fails or returns nothing', async () => {
    const failed = await handleCatalogueRequest('pcr', async () => new Response('down', { status: 503 }), now)
    expect(failed.status).toBe(502)
    expect(failed.headers.get('Cache-Control')).toBe('no-store')
    const empty = await handleCatalogueRequest('pcr', async () => json({ data: { products: [] } }), now)
    expect(empty.status).toBe(502)
  })

  it('defaults an unset or unknown brand to upd, like the build does', () => {
    expect(toCatalogueBrand(undefined)).toBe('upd')
    expect(toCatalogueBrand('pcr')).toBe('pcr')
    expect(toCatalogueBrand('PCR')).toBe('upd')
  })
})

// The partner API's documented product shape (partner integration doc, October 2026); not yet a real response.
const partnerProduct = (over: Record<string, unknown> = {}) => ({
  id: '11111111-2222-4333-8444-555555555555',
  name: 'Sermorelin 10mg',
  category: 'Peptides',
  status: 'In Stock',
  inStock: true,
  stock: 4,
  priceUsd: 150,
  priceCrc: 75750,
  originalPriceUsd: null,
  discount: null,
  coa: 'https://example.com/coa.pdf',
  imageUrl: 'https://example.com/sermorelin.png',
  descriptionEn: 'English text',
  descriptionEs: 'Texto en español',
  ...over,
})

describe('Peptides CR partner products', () => {
  it('maps the documented shape, priced in USD, ordered by id', () => {
    expect(fromPcrPartnerProduct(partnerProduct({ originalPriceUsd: 180 }))).toEqual({
      name: 'Sermorelin 10mg',
      slug: 'sermorelin-10mg',
      id: '11111111-2222-4333-8444-555555555555',
      orderRef: '11111111-2222-4333-8444-555555555555',
      category: 'Peptides',
      inStock: true,
      stock: 4,
      price: { currency: 'USD', amount: 150 },
      regularPrice: { currency: 'USD', amount: 180 },
      altPrice: { currency: 'CRC', amount: 75750 },
      imageUrl: 'https://example.com/sermorelin.png',
      thumbnailUrl: 'https://example.com/sermorelin.png',
      descriptionEn: 'English text',
      descriptionEs: 'Texto en español',
      coaUrl: 'https://example.com/coa.pdf',
    })
  })

  it('sends the partner key, reads a bare or wrapped list, and keeps same-named products apart', async () => {
    const seen: (Record<string, string> | undefined)[] = []
    const twins = [partnerProduct(), partnerProduct({ id: 'aaaaaaaa-0000-0000-0000-000000000000' })]
    const products = await fetchPcrPartnerProducts(async (_url, init) => {
      seen.push(init?.headers)
      return json({ products: twins })
    }, 'pk_sandbox_test-not-real')
    expect(seen[0]?.['X-Partner-Key']).toBe('pk_sandbox_test-not-real')
    expect(products.map((p) => p.slug)).toEqual(['sermorelin-10mg', 'sermorelin-10mg-aaaaaaaa'])
    expect(await fetchPcrPartnerProducts(async () => json(twins), 'k')).toHaveLength(2)
  })

  it('falls back to the public list, browse only, when the partner API fails', async () => {
    const fetchFn: FetchLike = async (url) =>
      url.startsWith('https://catalog.') ? new Response('Not found', { status: 404 }) : json(pcrFixture)
    const res = await handleCatalogueRequest('pcr', fetchFn, new Date(), { pcrPartnerKey: 'k', checkout: true })
    const body = (await res.json()) as CatalogueResponse
    expect(body.products.length).toBeGreaterThan(0)
    expect(body.products.every((p) => p.orderRef === undefined)).toBe(true)
    expect(body.checkout).toBeUndefined()
  })

  it('says checkout is on only when asked and the products can be ordered', async () => {
    const partner = await handleCatalogueRequest('pcr', async () => json([partnerProduct()]), new Date(), { pcrPartnerKey: 'k', checkout: true })
    expect(((await partner.json()) as CatalogueResponse).checkout).toBe(true)
    const upd = await handleCatalogueRequest('upd', async () => json(updFixture), new Date())
    expect(((await upd.json()) as CatalogueResponse).checkout).toBeUndefined()
  })
})

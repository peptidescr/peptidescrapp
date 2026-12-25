import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  decodeStoreText,
  fetchPcrList,
  fetchUpdList,
  fromUpdProduct,
  fromPcrProduct,
  handleCatalogueRequest,
  toCatalogueBrand,
  type CatalogueResponse,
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
  it("turns each vial size into one product, named like PCR's own site, priced in USD, ordered by its slug", () => {
    const sizes = fromPcrProduct(pcrRaw('glptz'))
    expect(sizes.map((p) => p.name)).toEqual(['GLPTZ 10 mg', 'GLPTZ 15 mg', 'GLPTZ 20 mg', 'GLPTZ 30 mg', 'GLPTZ 40 mg', 'GLPTZ 60 mg', 'GLPTZ 120 mg'])
    expect(sizes[0]).toEqual({
      name: 'GLPTZ 10 mg',
      slug: 'glptz-10-mg',
      orderRef: 'glptz-10-mg',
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
    expect(sizes.some((p) => p.stock !== undefined)).toBe(false)
  })

  it('keeps the stock count, descriptions and COA for a product with one size', () => {
    const [bpc] = fromPcrProduct(pcrRaw('bpc-157'))
    expect(bpc).toMatchObject({ name: 'BPC-157 10 mg', slug: 'bpc-157-10-mg', stock: 11, price: { currency: 'USD', amount: 90 } })
    expect(bpc?.coaUrl).toMatch(/^https:/)
    expect(fromPcrProduct(pcrRaw('bac-water')).map((p) => p.name)).toEqual(['BAC Water 3 ml', 'BAC Water 10 ml'])
  })

  it("uses a size's own picture and COA when PCR sends them, else the product's", () => {
    const raw = {
      name: 'GHK-Cu',
      slug: 'ghk-cu',
      in_stock: true,
      image: 'https://img.example/ghk-50.png',
      coa_url: 'https://img.example/ghk-50.pdf',
      sizes: [
        { size: '50 mg', price: 70 },
        { size: '100 mg', price: 100, image: 'https://img.example/ghk-100.png', coa_url: '/coas/ghk-100.pdf' },
        { size: '200 mg', price: 180, image: 'http://img.example/plain.png', coa_url: '//elsewhere.example/x.pdf' },
      ],
    }
    const [fifty, hundred, unsafe] = fromPcrProduct(raw)
    expect(fifty).toMatchObject({ imageUrl: 'https://img.example/ghk-50.png', coaUrl: 'https://img.example/ghk-50.pdf' })
    expect(hundred).toMatchObject({ imageUrl: 'https://img.example/ghk-100.png', thumbnailUrl: 'https://img.example/ghk-100.png', coaUrl: 'https://peptidescostarica.net/coas/ghk-100.pdf' })
    expect(unsafe).toMatchObject({ imageUrl: 'https://img.example/ghk-50.png', coaUrl: 'https://img.example/ghk-50.pdf' })
  })

  it("reads a product without sizes like UPD's, and skips hidden, inactive or unsafe ones", () => {
    const base = { name: 'A', slug: 'a', in_stock: true, price: 50, sale_price: 40 }
    expect(fromPcrProduct(base)).toEqual([
      { name: 'A', slug: 'a', orderRef: 'a', inStock: true, url: 'https://peptidescostarica.net/product/a/', price: { currency: 'USD', amount: 40 }, regularPrice: { currency: 'USD', amount: 50 } },
    ])
    expect(fromPcrProduct({ ...base, is_hidden: true })).toEqual([])
    expect(fromPcrProduct({ ...base, is_active: false })).toEqual([])
    expect(fromPcrProduct({ ...base, slug: '../admin' })).toEqual([])
    expect(fromPcrProduct(null)).toEqual([])
    expect(fromPcrProduct({ ...base, sizes: [{ size: '', price: 1 }, { size: '5 mg', price: 1e12 }] })).toEqual([
      { name: 'A 5 mg', slug: 'a-5-mg', orderRef: 'a-5-mg', inStock: true, url: 'https://peptidescostarica.net/product/a/' },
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

  it("makes a COA path on UPD's own site into a full link, and refuses one that could point elsewhere", () => {
    expect(fromUpdProduct({ ...upd, coa_url: '/coas/selank-10mg.jpg' })?.coaUrl).toBe('https://www.usapeptidedepot.com/coas/selank-10mg.jpg')
    expect(fromUpdProduct({ ...upd, coa_url: '//evil.example/coa.pdf' })?.coaUrl).toBeUndefined()
    expect(fromUpdProduct({ ...upd, coa_url: 'coas/no-slash.jpg' })?.coaUrl).toBeUndefined()
  })
})

describe('fetchers', () => {
  it('reads the PCR endpoint, one product per size', async () => {
    const urls: string[] = []
    const { products } = await fetchPcrList(async (url) => (urls.push(url), json(pcrFixture)))
    expect(urls).toEqual(['https://peptidescostarica.net/api/products/'])
    expect(products).toHaveLength(7 + 1 + 1 + 2)
  })

  it('reads the UPD endpoint', async () => {
    const { products } = await fetchUpdList(async () => json(updFixture))
    expect(products.map((p) => p.slug)).toContain('glp3-10mg')
    expect(products).toHaveLength(7)
  })

  it('throws on an unexpected shape or a failed request', async () => {
    await expect(fetchUpdList(async () => json({ products: [] }))).rejects.toThrow()
    await expect(fetchPcrList(async () => new Response('nope', { status: 500 }))).rejects.toThrow()
    await expect(fetchPcrList(async () => json([]))).rejects.toThrow()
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

describe('checkout on the catalogue', () => {
  it('says checkout is on only when asked and the products can be ordered (both stores by slug)', async () => {
    const pcr = await handleCatalogueRequest('pcr', async () => json(pcrFixture), new Date(), { checkout: true })
    const body = (await pcr.json()) as CatalogueResponse
    expect(body.checkout).toBe(true)
    expect(body.products.every((p) => p.orderRef === p.slug)).toBe(true)
    const upd = await handleCatalogueRequest('upd', async () => json(updFixture), new Date())
    expect(((await upd.json()) as CatalogueResponse).checkout).toBeUndefined()
  })
})

describe('the store\'s offers', () => {
  // Peptides CR's shape on 23 December 2026.
  const promotion = {
    deal: {
      name_en: 'Deal of the Week',
      name_es: 'Oferta de la semana',
      headline_en: 'Up to $400 off your order',
      headline_es: 'Hasta $400 de descuento en tu pedido',
      note_en: 'Not combined with volume pricing.',
      starts_at: '2026-12-21T06:00:15.962+00:00',
      ends_at: '2026-12-28T05:59:59.999+00:00',
      spend_tiers: [
        { min_total_usd: 400, discount_usd: 100, discount_pct: 0 },
        { min_total_usd: 200, discount_usd: 20, discount_pct: 0 },
        { min_total_usd: 900, discount_usd: 0, discount_pct: 25 },
        { min_total_usd: 0, discount_usd: 5 },
        { min_total_usd: 50, discount_usd: 0, discount_pct: 0 },
      ],
    },
    volume_tiers: [{ min_units: 5, discount_pct: 15 }, { min_units: 10, discount_pct: 20 }, { min_units: 0, discount_pct: 5 }],
  }
  const product = (sizes: unknown[]) => ({ name: 'Dermorphin', slug: 'dermorphin', in_stock: true, price: 145, sizes })

  it('reads the deal, its spend tiers in order, and the volume tiers', async () => {
    const res = await handleCatalogueRequest('pcr', async () => json({ data: { products: [product([{ size: '5 mg', price: 145, as_low_as: 105 }])], promotion } }))
    const body = (await res.json()) as CatalogueResponse
    expect(body.promotion).toEqual({
      deal: {
        name: { en: 'Deal of the Week', es: 'Oferta de la semana' },
        headline: { en: 'Up to $400 off your order', es: 'Hasta $400 de descuento en tu pedido' },
        note: { en: 'Not combined with volume pricing.' },
        startsAt: '2026-12-21T06:00:15.962Z',
        endsAt: '2026-12-28T05:59:59.999Z',
        spendTiers: [{ minUsd: 200, offUsd: 20 }, { minUsd: 400, offUsd: 100 }, { minUsd: 900, percent: 25 }],
      },
      volumeTiers: [{ minUnits: 5, percent: 15 }, { minUnits: 10, percent: 20 }],
    })
    expect(body.products[0]).toMatchObject({ price: { amount: 145 }, lowPrice: { currency: 'USD', amount: 105 } })
    expect(body.products[0]).not.toHaveProperty('regularPrice')
  })

  it('gives each size its own "as low as" price, and none when it saves nothing', () => {
    const sizes = fromPcrProduct(product([{ size: '5 mg', price: 145, as_low_as: 105 }, { size: '10 mg', price: 200, as_low_as: 200 }, { size: '20 mg', price: 300 }]))
    expect(sizes.map((p) => p.lowPrice?.amount)).toEqual([105, undefined, undefined])
  })

  it('says nothing when the store sends no offers', async () => {
    const body = (await (await handleCatalogueRequest('upd', async () => json(updFixture))).json()) as CatalogueResponse
    expect(body).not.toHaveProperty('promotion')
  })
})

describe('specifications and storage', () => {
  it("adds UPD's own columns to its specs, without repeating one, and leaves out a purity that isn't a percentage", () => {
    const base = { name: 'A', slug: 'a', in_stock: true, price: 10 }
    // UPD's Melanotan 2, 24 December 2026.
    expect(
      fromUpdProduct({ ...base, purity: '99.866%', appearance: 'White Lyophilized Powder', molar_mass: '1024.18 g/mol', formula: 'C50H69N15O9', cas_number: '121062-08-6', sequence: null, specs: [{ title: 'Purity (HPLC)', value: '99.54%' }, { title: 'Molecular Weight', value: '1024.18 Da' }] })!.specs,
    ).toEqual([
      { title: 'Purity (HPLC)', value: '99.54%' },
      { title: 'Molecular Weight', value: '1024.18 Da' },
      { title: 'Appearance', value: 'White Lyophilized Powder' },
      { title: 'Formula', value: 'C50H69N15O9' },
      { title: 'CAS number', value: '121062-08-6' },
    ])
    expect(fromUpdProduct({ ...base, purity: '99.92%', specs: [] })!.specs).toEqual([{ title: 'Purity', value: '99.92%' }])
    expect(fromUpdProduct({ ...base, purity: '9', specs: [] })).not.toHaveProperty('specs')
    expect(fromUpdProduct({ ...base, purity: '16004 IU', specs: [{ title: 'Purity (lab)', value: '16004 IU' }] })).not.toHaveProperty('specs')
  })

  it('reads them as plain text in both languages, and leaves out what is missing or broken', () => {
    const base = { name: 'A', slug: 'a', in_stock: true, price: 10 }
    const full = { ...base, specs: [{ title: 'Purity', value: '<b>99.9%</b>' }, { title: 'x' }, null], specs_es: [{ title: 'Pureza', value: '99.9%' }], storage: 'Keep &amp; cool', storage_es: 'Frío' }
    expect(fromUpdProduct(full)).toMatchObject({ specs: [{ title: 'Purity', value: '99.9%' }], specsEs: [{ title: 'Pureza', value: '99.9%' }], storage: 'Keep & cool', storageEs: 'Frío' })
    const none = fromUpdProduct({ ...base, specs: {}, storage: 5 })!
    expect(none).not.toHaveProperty('specs')
    expect(none).not.toHaveProperty('storage')
  })
})

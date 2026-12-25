import { describe, expect, it } from 'vitest'
import {
  categoriesOf,
  currentDeal,
  descriptionFor,
  filterProducts,
  findBacWater,
  formatPrice,
  loadShopCatalogue,
  parsePromotion,
  parseShopProducts,
  productsNow,
  textFor,
  type ShopProduct,
  lotsFor,
  relatedTo,
} from './catalogue'

const response = (products: unknown[], over: Record<string, unknown> = {}) => ({
  version: 1,
  brand: 'upd',
  fetchedAt: '2026-10-27T10:00:00.000Z',
  products,
  ...over,
})

describe('parseShopProducts', () => {
  it('keeps the shop fields, and only https links', () => {
    const [p] =
      parseShopProducts(
        response([
          {
            name: 'BPC-157 5mg',
            slug: 'bpc-157-5mg',
            inStock: true,
            price: { currency: 'USD', amount: 45 },
            regularPrice: { currency: 'USD', amount: 55 },
            imageUrl: 'https://example.com/a.png',
            coaUrl: 'javascript:alert(1)',
            stock: 7,
          },
        ]),
        'upd',
      ) ?? []
    expect(p).toMatchObject({ name: 'BPC-157 5mg', price: { currency: 'USD', amount: 45 }, regularPrice: { amount: 55 }, stock: 7 })
    expect(p?.imageUrl).toBe('https://example.com/a.png')
    expect(p?.coaUrl).toBeUndefined()
  })

  it('drops a "was" price that is not higher, or in another currency', () => {
    const parse = (regularPrice: unknown) =>
      parseShopProducts(response([{ name: 'A', slug: 'a', inStock: true, price: { currency: 'USD', amount: 45 }, regularPrice }]), 'upd')?.[0]
    expect(parse({ currency: 'USD', amount: 45 })?.regularPrice).toBeUndefined()
    expect(parse({ currency: 'CRC', amount: 99999 })?.regularPrice).toBeUndefined()
  })

  it('rejects another brand\'s catalogue or an unknown version whole', () => {
    expect(parseShopProducts(response([]), 'pcr')).toBeNull()
    expect(parseShopProducts(response([], { version: 2 }), 'upd')).toBeNull()
  })

  it('skips a product without a name, and prices that are not prices', () => {
    const list = parseShopProducts(
      response([{ slug: 'x', inStock: true }, { name: 'B', slug: 'b', inStock: true, price: { currency: 'EUR', amount: 5 } }]),
      'upd',
    )
    expect(list).toHaveLength(1)
    expect(list?.[0]?.price).toBeUndefined()
  })
})

describe('formatPrice', () => {
  it('shows whole dollars without cents and colones never with decimals', () => {
    expect(formatPrice({ currency: 'USD', amount: 79 }, 'en')).toBe('$79')
    expect(formatPrice({ currency: 'USD', amount: 79.5 }, 'en')).toBe('$79.50')
    expect(formatPrice({ currency: 'CRC', amount: 70176 }, 'es-CR')).toMatch(/^₡\s?70\s?176$/u)
  })
})

describe('descriptionFor', () => {
  const p: ShopProduct = { name: 'A', slug: 'a', inStock: true, description: 'store text', descriptionEs: 'texto' }
  it('prefers the reader\'s language, then the store\'s own text', () => {
    expect(descriptionFor(p, 'es-CR')).toBe('texto')
    expect(descriptionFor(p, 'en')).toBe('store text')
    expect(descriptionFor({ name: 'A', slug: 'a', inStock: true, descriptionEs: 'texto' }, 'en')).toBe('texto')
  })
})

describe('filtering', () => {
  const products: ShopProduct[] = [
    { name: 'Tirzepatide 10mg', slug: 't10', inStock: false, category: 'Metabolic' },
    { name: 'Tirzepatide 5mg', slug: 't5', inStock: true, category: 'Metabolic' },
    { name: 'GHK-Cu 50mg', slug: 'ghk', inStock: true, category: 'Péptidos de cobre' },
    { name: 'Semaglutide 5mg', slug: 's5', inStock: true, category: 'Metabolic' },
  ]

  it('lists categories by size, then name', () => {
    expect(categoriesOf(products)).toEqual(['Metabolic', 'Péptidos de cobre'])
  })

  it('searches every word, ignoring case and accents, and puts in-stock first', () => {
    expect(filterProducts(products, { query: 'tirz' }).map((p) => p.slug)).toEqual(['t5', 't10'])
    expect(filterProducts(products, { query: 'peptidos cobre' }).map((p) => p.slug)).toEqual(['ghk'])
    expect(filterProducts(products, { category: 'Metabolic' }).map((p) => p.slug)).toEqual(['s5', 't5', 't10'])
  })
})

describe('loadShopCatalogue', () => {
  it('ends in an error state, not a throw, when the request fails', async () => {
    const failing = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch
    await expect(loadShopCatalogue('upd', failing)).resolves.toBeUndefined()
  })
})

describe('findBacWater', () => {
  const p = (name: string, extra: Partial<ShopProduct> = {}): ShopProduct => ({
    name,
    slug: name,
    inStock: true,
    orderRef: name,
    price: { currency: 'USD', amount: 10 },
    ...extra,
  })

  it('finds the bacteriostatic water, not another diluent or a blend', () => {
    expect(findBacWater([p('AA Water 3ml'), p('Bac Water 3ml', { price: { currency: 'USD', amount: 9 } }), p('BPC-157 + TB-500 Blend')])?.name).toBe('Bac Water 3ml')
    expect(findBacWater([p('Water for injection', { category: 'Bacteriostatic Water' })])?.name).toBe('Water for injection')
    expect(findBacWater([p('AA Water 3ml'), p('BPC-157 5mg')])).toBeUndefined()
  })

  it('takes only what can be ordered and is in stock, and the cheapest of those', () => {
    const found = findBacWater([
      p('Bacteriostatic Water 10ml', { price: { currency: 'USD', amount: 12 } }),
      p('Bacteriostatic Water 3ml', { price: { currency: 'USD', amount: 6 } }),
      p('Bacteriostatic Water 30ml', { inStock: false, price: { currency: 'USD', amount: 3 } }),
      p('Bac Water 1ml', { orderRef: undefined, price: { currency: 'USD', amount: 1 } }),
    ])
    expect(found?.name).toBe('Bacteriostatic Water 3ml')
  })
})

describe('offers', () => {
  const promotion = parsePromotion({
    promotion: {
      deal: { name: { en: 'Deal of the Week' }, startsAt: '2026-12-21T06:00:00Z', endsAt: '2026-12-28T05:59:59Z', spendTiers: [{ minUsd: 200, offUsd: 20 }, { minUsd: 'x', offUsd: 1 }, { minUsd: 300 }] },
      volumeTiers: [{ minUnits: 5, percent: 15 }, { minUnits: 5, percent: 900 }],
    },
  })
  const products = parseShopProducts(
    response([
      { name: 'A', slug: 'a', inStock: true, price: { currency: 'USD', amount: 145 }, lowPrice: { currency: 'USD', amount: 105 } },
      { name: 'B', slug: 'b', inStock: true, price: { currency: 'USD', amount: 20 }, lowPrice: { currency: 'USD', amount: 25 } },
    ]),
    'upd',
  )!

  it('keeps only well-formed tiers, and a low price only below the price', () => {
    expect(promotion?.deal?.spendTiers).toEqual([{ minUsd: 200, offUsd: 20 }])
    expect(promotion?.volumeTiers).toEqual([{ minUnits: 5, percent: 15 }])
    expect(products.map((p) => p.lowPrice?.amount)).toEqual([105, undefined])
    expect(parsePromotion({})).toBeUndefined()
  })

  it('shows the deal and the prices counting it in only while it runs', () => {
    const during = Date.parse('2026-12-23T12:00:00Z')
    const after = Date.parse('2026-12-28T06:00:00Z')
    expect(currentDeal(promotion, during)?.name.en).toBe('Deal of the Week')
    expect(currentDeal(promotion, Date.parse('2026-12-20T00:00:00Z'))).toBeUndefined()
    expect(currentDeal(promotion, after)).toBeUndefined()
    expect(productsNow(products, promotion, during)[0]!.lowPrice?.amount).toBe(105)
    expect(productsNow(products, promotion, after)[0]!.lowPrice).toBeUndefined()
    expect(productsNow(products, { volumeTiers: [{ minUnits: 5, percent: 15 }] }, after)[0]!.lowPrice?.amount).toBe(105)
  })

  it('falls back to the other language', () => {
    expect(textFor({ en: 'Deal' }, 'es-CR')).toBe('Deal')
    expect(textFor({ en: 'Deal', es: 'Oferta' }, 'es-CR')).toBe('Oferta')
  })
})

describe('the product page', () => {
  const usd = (amount: number) => ({ currency: 'USD' as const, amount })
  const tb500 = { name: 'TB500 10mg', slug: 'tb500', inStock: true, price: usd(75), lowPrice: usd(60), category: 'Tissue' }
  const tiers = [{ minUnits: 5, percent: 15 }, { minUnits: 3, percent: 10 }, { minUnits: 10, percent: 20 }]

  it("prices each of the store's quantities as its own page does", () => {
    // UPD's page for TB500 10mg, 24 December 2026: $67.50, $63.75 and $60 a vial.
    expect(lotsFor(tb500, tiers)).toEqual([
      { units: 1, each: usd(75), total: usd(75) },
      { units: 3, percent: 10, each: usd(67.5), total: usd(202.5) },
      { units: 5, percent: 15, each: usd(63.75), total: usd(318.75) },
      { units: 10, percent: 20, each: usd(60), total: usd(600) },
    ])
  })

  it('offers none without discounts, or on a product the store never discounts', () => {
    expect(lotsFor(tb500, undefined)).toEqual([])
    expect(lotsFor({ ...tb500, lowPrice: undefined }, tiers)).toEqual([])
    expect(lotsFor({ ...tb500, price: undefined }, tiers)).toEqual([])
  })

  it('relates other sizes first, then the category, never itself or what is out of stock', () => {
    const a5 = { name: 'A 5 mg', slug: 'a-5', inStock: true, url: 'https://s.example/a/', category: 'X' }
    const a10 = { ...a5, name: 'A 10 mg', slug: 'a-10' }
    const b = { name: 'AA', slug: 'b', inStock: true, url: 'https://s.example/b/', category: 'X' }
    const gone = { ...b, name: 'C', slug: 'c', inStock: false }
    const other = { ...b, name: 'D', slug: 'd', category: 'Y' }
    expect(relatedTo(a5, [other, gone, b, a5, a10]).map((p) => p.slug)).toEqual(['a-10', 'b'])
    expect(relatedTo({ name: 'Z', slug: 'z', inStock: true }, [a5, b])).toEqual([])
  })

  it('takes specifications and storage as plain text, and drops broken rows', () => {
    const [product] = parseShopProducts({ version: 1, brand: 'upd', products: [{ name: 'A', slug: 'a', inStock: true, storage: ' -20°C ', specs: [{ title: 'Purity', value: '99.9%' }, { title: 'No value' }, 'x'], specsEs: 'x' }] }, 'upd')!
    expect(product).toEqual({ name: 'A', slug: 'a', inStock: true, storage: '-20°C', specs: [{ title: 'Purity', value: '99.9%' }] })
  })
})

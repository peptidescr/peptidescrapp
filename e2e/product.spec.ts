import { expect, finishSetup, tab, test, text } from './helpers.ts'

test("a product's page: its details, the quantity picker, related products, and back to where the list was", async ({ page, brand }) => {
  await finishSetup(page, brand)
  await tab(page, brand, 'shop').click()
  const cards = page.getByRole('listitem').filter({ hasText: '$' })
  const search = page.getByRole('searchbox')
  await search.fill('a')
  const card = cards.nth(5).getByRole('button')
  // Where the list is when the product is tapped (a tap by hand could scroll it once more).
  const scrollY = () => page.evaluate<number>('Math.round(scrollY)')
  await card.scrollIntoViewIfNeeded()
  const scrolled = await scrollY()
  expect(scrolled).toBeGreaterThan(100)
  await card.dispatchEvent('click')

  // A page of its own, from the top.
  const heading = page.getByRole('article').getByRole('heading', { level: 1 })
  await expect(heading).toBeVisible()
  await expect(search).toHaveCount(0)
  expect(await scrollY()).toBe(0)
  const first = await heading.innerText()

  // The store's quantities set how many go in the cart.
  const lots = page.getByRole('button', { name: new RegExp(`^\\d+ vial`) })
  await expect(lots).toHaveCount(3)
  await lots.nth(1).click()
  await expect(lots.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: text(brand, 'checkout.addToCart') }).click()
  await page.getByRole('button', { name: text(brand, 'checkout.viewCart_other') }).click()
  await expect(page.getByRole('dialog').getByText('3', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(heading).toHaveText(first)

  // A related product, then back twice: the first product, then the list, searched and scrolled as it was.
  const related = page.getByRole('article').getByRole('listitem').filter({ has: page.locator('.line-clamp-2') })
  if (await related.count()) {
    await related.first().getByRole('button').click()
    await expect(heading).not.toHaveText(first)
    await page.goBack()
    await expect(heading).toHaveText(first)
  }
  await page.goBack()
  await expect(search).toHaveValue('a')
  await expect.poll(scrollY).toBe(scrolled)
})

test('a product shows what the store sends about it, and nothing for what it does not', async ({ page, brand }) => {
  await finishSetup(page, brand)
  let products: { name: string; description?: string }[] = []
  await page.route('**/api/catalogue', async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as { products: typeof products }
    products = body.products
    await route.fulfill({ response, json: body })
  })
  await page.reload()
  await tab(page, brand, 'shop').click()
  await expect(page.getByRole('listitem').filter({ hasText: '$' }).first()).toBeVisible()
  const full = products.find((p) => p.description)!
  const bare = products.find((p) => !p.description)!
  const section = (key: string) => page.getByRole('heading', { name: text(brand, key), exact: true })

  await page.getByRole('searchbox').fill(full.name)
  await page.getByRole('listitem').filter({ hasText: full.name }).first().getByRole('button').click()
  for (const key of ['shop.overview', 'shop.specs', 'shop.storage', 'shop.labReport']) await expect(section(key)).toBeVisible()

  // Tapping the Shop tab goes to the list.
  await tab(page, brand, 'shop').click()
  await page.getByRole('searchbox').fill(bare.name)
  await page.getByRole('listitem').filter({ hasText: bare.name }).first().getByRole('button').click()
  await expect(page.getByRole('article').getByRole('heading', { level: 1 })).toHaveText(bare.name)
  for (const key of ['shop.overview', 'shop.specs', 'shop.storage', 'shop.labReport']) await expect(section(key)).toHaveCount(0)
})

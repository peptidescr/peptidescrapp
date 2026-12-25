import { expect, finishSetup, tab, test, text } from './helpers.ts'

test('tapping Place order twice while the store is slow sends one order', async ({ page, brand }) => {
  let orders = 0
  await page.route('**/api/orders', async (route) => {
    orders += 1
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue()
  })
  await finishSetup(page, brand)
  await tab(page, brand, 'shop').click()
  await page.getByRole('listitem').filter({ hasText: '$' }).first().getByRole('button').click()
  await page.getByRole('button', { name: text(brand, 'checkout.addToCart') }).click()

  // The cart outlives a reload.
  await page.reload()
  await tab(page, brand, 'shop').click()
  await page.getByRole('button', { name: text(brand, 'checkout.viewCart_one') }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: text(brand, 'checkout.continue'), exact: true }).click()

  // Nothing is sent while the details are missing.
  const placeOrder = sheet.getByRole('button', { name: new RegExp(`^${text(brand, 'checkout.placeOrder')}`) })
  await placeOrder.click()
  expect(orders).toBe(0)

  await page.locator('#checkout-name').fill('Browser Test')
  await page.locator('#checkout-phone').fill(brand === 'pcr' ? '+506 8888 7777' : '2025550123')
  await page.locator('#checkout-line1').fill('1 Test Street')
  await page.locator('#checkout-city').fill(brand === 'pcr' ? 'San José' : 'Austin')
  if (brand === 'pcr') await page.locator('#checkout-idNumber').fill('112345678')
  else {
    await page.locator('#checkout-region').fill('TX')
    await page.locator('#checkout-postalCode').fill('78701')
  }
  await sheet.getByRole('checkbox', { name: text(brand, 'checkout.researchAck') }).check()
  await placeOrder.dblclick()

  await expect(sheet.getByText(text(brand, 'checkout.orderPlaced'))).toBeVisible({ timeout: 20_000 })
  expect(orders).toBe(1)
})

test("the store's reason for refusing an order shows before Place order, and goes once it's fixed", async ({ page, brand }) => {
  const reason = 'This product on its own has a 3-vial minimum. Add 2 more vials or another product.'
  let orders = 0
  await page.route('**/api/orders', async (route) => {
    orders += 1
    await route.abort()
  })
  await page.route('**/api/orders/quote', async (route) => {
    const { items } = route.request().postDataJSON() as { items: { qty: number }[] }
    if (items.some((item) => item.qty >= 3)) return route.continue()
    await route.fulfill({ status: 422, json: { ok: false, error: 'refused', message: reason } })
  })
  await finishSetup(page, brand)
  await tab(page, brand, 'shop').click()
  await page.getByRole('listitem').filter({ hasText: '$' }).first().getByRole('button').click()
  await page.getByRole('button', { name: text(brand, 'checkout.addToCart') }).click()
  await page.getByRole('button', { name: text(brand, 'checkout.viewCart_one') }).click()
  const sheet = page.getByRole('dialog')
  const alert = sheet.getByRole('alert').filter({ hasText: reason })
  // Peptides CR also prices the cart alone.
  if (brand === 'pcr') await expect(alert).toBeVisible()
  await sheet.getByRole('button', { name: text(brand, 'checkout.continue'), exact: true }).click()

  await page.locator('#checkout-name').fill('Browser Test')
  await page.locator('#checkout-phone').fill(brand === 'pcr' ? '+506 8888 7777' : '2025550123')
  await page.locator('#checkout-line1').fill('1 Test Street')
  await page.locator('#checkout-city').fill(brand === 'pcr' ? 'San José' : 'Austin')
  if (brand === 'pcr') await page.locator('#checkout-idNumber').fill('112345678')
  else {
    await page.locator('#checkout-region').fill('TX')
    await page.locator('#checkout-postalCode').fill('78701')
  }
  await expect(alert).toHaveCount(1)
  await expect(alert).toBeVisible()

  await sheet.getByRole('button', { name: text(brand, 'checkout.back'), exact: true }).click()
  const more = sheet.getByRole('button', { name: new RegExp(`^${text(brand, 'checkout.more')}`) })
  await more.click()
  await more.click()
  await sheet.getByRole('button', { name: text(brand, 'checkout.continue'), exact: true }).click()
  await expect(sheet.getByRole('button', { name: new RegExp(`^${text(brand, 'checkout.placeOrder')} · `) })).toBeVisible()
  await expect(alert).toHaveCount(0)
  expect(orders).toBe(0)
})

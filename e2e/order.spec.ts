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

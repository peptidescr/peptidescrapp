import { expect, expectContent, finishSetup, tab, test, text } from './helpers.ts'

test('every screen opens with something on it', async ({ page, brand }) => {
  await finishSetup(page, brand)
  await expectContent(page)

  await tab(page, brand, 'track').click()
  const segments = page.getByRole('group', { name: text(brand, 'track.ariaLabel') })
  for (const key of ['track.today', 'nav.protocols', 'nav.history', 'nav.progress']) {
    await segments.getByText(text(brand, key), { exact: true }).click()
    await expectContent(page)
  }

  await tab(page, brand, 'tools').click()
  await expect(page.getByText(text(brand, 'calculator.compound'), { exact: true }).first()).toBeVisible()

  await tab(page, brand, 'rewards').click()
  await expect(page.getByRole('heading', { name: text(brand, 'nav.rewards') }).first()).toBeVisible()
  await expectContent(page)

  await tab(page, brand, 'shop').click()
  await expect(page.getByRole('heading', { name: text(brand, 'nav.shop'), exact: true })).toBeVisible()
  await page.getByRole('button', { name: text(brand, 'nav.settings'), exact: true }).click()
  await expectContent(page)

  // Setup isn't asked for again, and the app opens where it should.
  await page.reload()
  await expect(tab(page, brand, 'home')).toBeVisible()
})

test('a product goes from the shop to a placed (pretend) order', async ({ page, brand }) => {
  await finishSetup(page, brand)
  await tab(page, brand, 'shop').click()
  await page.getByRole('listitem').filter({ hasText: '$' }).first().getByRole('button').click()
  await page.getByRole('button', { name: text(brand, 'checkout.addToCart') }).click()
  await page.getByRole('button', { name: text(brand, 'checkout.viewCart_one') }).click()

  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: text(brand, 'checkout.continue'), exact: true }).click()

  await page.locator('#checkout-name').fill('Browser Test')
  await page.locator('#checkout-phone').fill(brand === 'pcr' ? '+506 8888 7777' : '2025550123')
  const idNumber = page.locator('#checkout-idNumber')
  if (await idNumber.isVisible()) await idNumber.fill('112345678')
  await page.locator('#checkout-line1').fill('1 Test Street')
  await page.locator('#checkout-city').fill(brand === 'pcr' ? 'San José' : 'Austin')
  if (brand === 'upd') {
    await page.locator('#checkout-region').fill('TX')
    await page.locator('#checkout-postalCode').fill('78701')
  }
  await sheet.getByRole('checkbox', { name: text(brand, 'checkout.researchAck') }).check()
  await sheet.getByRole('button', { name: new RegExp(`^${text(brand, 'checkout.placeOrder')}`) }).click()

  await expect(sheet.getByText(text(brand, 'checkout.orderPlaced'))).toBeVisible({ timeout: 20_000 })
})

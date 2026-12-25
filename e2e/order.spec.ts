import type { Page } from '@playwright/test'
import { expect, finishSetup, tab, test, text, type Brand } from './helpers.ts'

const PHONE: Record<Brand, string> = { pcr: '+506 8888 7777', upd: '2025550123' }

/** One product in the cart, and the cart open. */
async function openCart(page: Page, brand: Brand) {
  await finishSetup(page, brand)
  await tab(page, brand, 'shop').click()
  await page.getByRole('listitem').filter({ hasText: '$' }).first().getByRole('button').click()
  await page.getByRole('button', { name: text(brand, 'checkout.addToCart') }).click()
  await page.getByRole('button', { name: text(brand, 'checkout.viewCart_one') }).click()
  return page.getByRole('dialog')
}

async function fillDetails(page: Page, brand: Brand, phone = PHONE[brand]) {
  await page.locator('#checkout-name').fill('Browser Test')
  await page.locator('#checkout-line1').fill('1 Test Street')
  await page.locator('#checkout-city').fill(brand === 'pcr' ? 'San José' : 'Austin')
  if (brand === 'pcr') await page.locator('#checkout-idNumber').fill('112345678')
  else {
    await page.locator('#checkout-region').fill('TX')
    await page.locator('#checkout-postalCode').fill('78701')
  }
  await page.locator('#checkout-phone').fill(phone)
}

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

test('a refusal about the phone goes once the phone is fixed', async ({ page, brand }) => {
  const reason = 'Check the phone number.'
  await page.route('**/api/orders/quote', async (route) => {
    const { customer } = route.request().postDataJSON() as { customer?: { phone: string } }
    if (!customer || customer.phone === PHONE[brand]) return route.continue()
    await route.fulfill({ status: 422, json: { ok: false, error: 'refused', message: reason } })
  })
  const sheet = await openCart(page, brand)
  await sheet.getByRole('button', { name: text(brand, 'checkout.continue'), exact: true }).click()
  await fillDetails(page, brand, PHONE[brand].slice(0, -1))
  await expect(sheet.getByRole('alert').filter({ hasText: reason })).toBeVisible()
  await page.locator('#checkout-phone').fill(PHONE[brand])
  await expect(sheet.getByRole('button', { name: new RegExp(`^${text(brand, 'checkout.placeOrder')} · `) })).toBeVisible()
  await expect(sheet.getByRole('alert').filter({ hasText: reason })).toHaveCount(0)
})

test('what went wrong with Place order shows over an earlier refusal, until the cart changes', async ({ page, brand }) => {
  await page.route('**/api/orders/quote', (route) => route.fulfill({ status: 422, json: { ok: false, error: 'refused', message: 'From the price check.' } }))
  await page.route('**/api/orders', (route) => route.fulfill({ status: 422, json: { ok: false, error: 'refused', message: 'From placing the order.' } }))
  const sheet = await openCart(page, brand)
  await sheet.getByRole('button', { name: text(brand, 'checkout.continue'), exact: true }).click()
  await fillDetails(page, brand)
  await sheet.getByRole('checkbox', { name: text(brand, 'checkout.researchAck') }).check()
  await expect(sheet.getByText('From the price check.')).toBeVisible()
  await sheet.getByRole('button', { name: new RegExp(`^${text(brand, 'checkout.placeOrder')}`) }).click()
  await expect(sheet.getByText('From placing the order.')).toBeVisible()
  await expect(sheet.getByText('From the price check.')).toHaveCount(0)

  await sheet.getByRole('button', { name: text(brand, 'checkout.back'), exact: true }).click()
  await sheet.getByRole('button', { name: new RegExp(`^${text(brand, 'checkout.more')}`) }).click()
  await sheet.getByRole('button', { name: text(brand, 'checkout.continue'), exact: true }).click()
  await expect(sheet.getByText('From the price check.')).toBeVisible()
  await expect(sheet.getByText('From placing the order.')).toHaveCount(0)
})

import { expect, finishSetup, offline, tab, text } from './helpers.ts'

offline("a screen's file gone after an update: one reload, then the crash screen, never a loop", async ({ page, brand }) => {
  await page.route('**/assets/ShopScreen-*.js', (route) => route.fulfill({ status: 404, body: '' }))
  await finishSetup(page, brand)

  let loads = 0
  page.on('load', () => (loads += 1))
  await tab(page, brand, 'shop').click()
  await expect.poll(() => loads).toBe(1)

  await tab(page, brand, 'shop').click()
  await expect(page.getByRole('alert').getByText(text(brand, 'crash.title'))).toBeVisible()
  expect(loads).toBe(1)

  // The new version is there again: Reload brings the app back, with the setup still done.
  await page.unroute('**/assets/ShopScreen-*.js')
  await page.getByRole('button', { name: text(brand, 'crash.reload'), exact: true }).click()
  await expect(tab(page, brand, 'home')).toBeVisible()
})

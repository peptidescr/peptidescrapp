import { expect, expectContent, test } from './helpers.ts'

test('a new visitor sees the sign-in welcome, not a blank page', async ({ page }) => {
  await page.goto('/')
  await expectContent(page)
  await expect(page.getByRole('button').first()).toBeVisible()
})

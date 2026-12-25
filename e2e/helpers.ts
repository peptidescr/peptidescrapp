import { readFileSync } from 'node:fs'
import { test as base, expect, type Page } from '@playwright/test'

/** A made-up sign-in address: nothing is there, and the tests answer for it (signIn, below). */
export const SIGN_IN_URL = 'https://browser-test.supabase.co'
export const EMAIL = 'browser-test@example.com'

export type Brand = 'upd' | 'pcr'
export interface TestOptions {
  brand: Brand
}

type Words = { [key: string]: string | Words }
const words = (file: string) => JSON.parse(readFileSync(new URL(`../src/locales/${file}.json`, import.meta.url), 'utf8')) as Words
const WORDS: Record<Brand, Words> = { upd: words('en'), pcr: words('es-CR') }

/** The app's own text for a key, up to its first {{value}}, in the brand's default language. */
export function text(brand: Brand, key: string): string {
  const found = key.split('.').reduce<string | Words | undefined>((at, part) => (typeof at === 'object' ? at[part] : undefined), WORDS[brand])
  if (typeof found !== 'string') throw new Error(`no text for ${key}`)
  return found.split('{{')[0]!.trim()
}

const ACCEPT: Record<Brand, string> = { upd: 'I understand and agree', pcr: 'Entiendo y acepto' }

/** Signs in and goes through the first-time setup, start to finish, without adding a protocol. */
export async function finishSetup(page: Page, brand: Brand): Promise<void> {
  const next = page.getByRole('button', { name: text(brand, 'onboarding.continue'), exact: true })
  await signIn(page, brand)
  await page.goto('/')
  await next.click()
  await expect(page.getByText(text(brand, 'onboarding.howItWorks.title'))).toBeVisible()
  await next.click()
  await page.getByRole('button', { name: ACCEPT[brand] }).click()
  await expect(page.getByText(text(brand, 'onboarding.install.title'))).toBeVisible()
  await next.click()
  await expect(page.getByText(text(brand, 'onboarding.notifications.title'))).toBeVisible()
  await next.click()
  await page.getByRole('button', { name: text(brand, 'onboarding.firstProtocol.skip') }).click()
  await expect(page.getByRole('navigation', { name: text(brand, 'nav.ariaLabel') })).toBeVisible()
}

/** One of the bottom tabs. */
export const tab = (page: Page, brand: Brand, name: string) =>
  page.getByRole('navigation', { name: text(brand, 'nav.ariaLabel') }).getByRole('button', { name: text(brand, `nav.${name}`), exact: true })

/** A page that can only reach the local server. */
export const offline = base.extend<TestOptions>({
  brand: ['upd', { option: true }],
  page: async ({ page }, runTest) => {
    await page.route(
      (url) => url.hostname !== 'localhost',
      (route) => route.abort(),
    )
    await runTest(page)
  },
})

/** The same, and the test fails if the app throws or shows its crash screen, whatever else it checks. */
export const test = offline.extend({
  page: async ({ page, brand }, runTest) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
    await runTest(page)
    expect(errors, 'errors thrown in the app').toEqual([])
    await expect(page.getByText(text(brand, 'crash.title'), { exact: true })).toHaveCount(0)
  },
})

/** Starts the page as a signed-in customer with nothing saved in their account: a made-up session, answered here. */
export async function signIn(page: Page, brand: Brand): Promise<void> {
  const user = { id: '00000000-0000-4000-8000-000000000000', aud: 'authenticated', role: 'authenticated', email: EMAIL, user_metadata: { full_name: 'Browser Test' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  const inAWeek = Math.floor(Date.now() / 1000) + 7 * 24 * 3600
  const session = { access_token: 'made.up.token', refresh_token: 'made-up', token_type: 'bearer', expires_in: 7 * 24 * 3600, expires_at: inAWeek, user }
  await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [`${brand}-store-auth`, JSON.stringify(session)])
  await page.route(`${SIGN_IN_URL}/**`, (route) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
    const body = route.request().url().includes('/auth/v1/user') ? user : []
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) })
  })
}

/** The screen has something on it, not just the app's bars. */
export async function expectContent(page: Page): Promise<void> {
  await expect.poll(async () => (await page.locator('#root').innerText()).trim().length).toBeGreaterThan(80)
}

export { expect }

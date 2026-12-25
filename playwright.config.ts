import { defineConfig, devices } from '@playwright/test'
import { SIGN_IN_URL, type Brand, type TestOptions } from './e2e/helpers.ts'

/**
 * Opens both built apps in a real browser at phone size (`npm run test:e2e`). Each brand is built with the sign-in
 * switched on, as live, and served locally.
 *
 * No real store, payment or sign-in is ever reached: STORE_CHECKOUT_MOCK=offline answers with the pretend store
 * (netlify/lib/mockStore.ts), the sign-in address is made up, and the tests block every other site.
 * BROWSER_TEST_BRAND=pcr|upd runs one brand only.
 */
const only = process.env.BROWSER_TEST_BRAND
const brands = (['upd', 'pcr'] as const).filter((b) => !only || b === only)

const sites = brands.map((brand: Brand) => ({ brand, port: brand === 'upd' ? 4183 : 4184 }))

export default defineConfig<TestOptions>({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  timeout: 60_000,
  use: {
    ...devices['Pixel 7'],
    viewport: { width: 375, height: 812 },
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: sites.map(({ brand, port }) => ({
    name: brand,
    use: { brand, baseURL: `http://localhost:${port}`, locale: brand === 'pcr' ? 'es-CR' : 'en-US' },
  })),
  webServer: sites.map(({ brand, port }) => ({
    command: `npx vite build --outDir e2e/.dist/${brand} --emptyOutDir && npx vite preview --outDir e2e/.dist/${brand} --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      VITE_BRAND: brand,
      VITE_STORE_ENABLED: 'true',
      VITE_TURNSTILE_SITE_KEY: '',
      VITE_VAPID_PUBLIC_KEY: '',
      STORE_CHECKOUT_MOCK: 'offline',
      VITE_SUPABASE_URL: SIGN_IN_URL,
      VITE_SUPABASE_ANON_KEY: 'made-up-for-the-browser-test',
    },
  })),
})

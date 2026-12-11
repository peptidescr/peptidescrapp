/**
 * Signing in with the store's own customer account (Part B). Both stores keep
 * their accounts in Supabase, each in its own project (a UPD account doesn't
 * exist at Peptides CR), and sign in with email and password there; the app does
 * the same, with each store's OK (UPD 18 November 2026, PCR 27 November),
 * through Supabase's official client.
 *
 * The project's address and public key are given to this build in
 * VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (Netlify settings, never a
 * committed file): the same names on both brands, each brand's site holding its
 * own store's project. The public key is meant to ship inside apps; the
 * customer's password goes straight to Supabase and is never kept or seen here.
 *
 * The signed-in customer's token goes with their orders (the store links the
 * order to the account) and to the rewards endpoint.
 *
 * The client library is loaded only when someone signs in or a session was kept
 * on this phone, so the app's first load doesn't carry it.
 */
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { BRAND } from '@/brand'

// Pasted values often carry a space or a trailing slash; neither should switch sign-in off.
const SUPABASE_URL: string = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
const SUPABASE_KEY: string = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

/** Where the session is kept on the phone (Supabase's own format, under the brand's name). */
const STORAGE_KEY = `${BRAND.id}-store-auth`

/** Whether this build signs in with real store accounts: the store turned on, and the project given. */
export const STORE_SIGN_IN = BRAND.features.store && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL) && SUPABASE_KEY.length > 20

/** The store's My Account page: where accounts are made and passwords reset when the app can't do it itself. */
export const ACCOUNT_PAGE_URL = `${BRAND.store.url}/my-account`

export interface StoreCustomer {
  email: string
  /** The name on the account, when it has one. */
  name?: string
}

export type SignInResult = 'ok' | 'wrong' | 'unconfirmed' | 'captcha' | 'busy' | 'offline' | 'failed'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The customer from a session's user (or the stored session's), or null. */
export function customerFrom(user: unknown): StoreCustomer | null {
  if (!isRecord(user) || typeof user.email !== 'string' || !user.email) return null
  const meta = isRecord(user.user_metadata) ? user.user_metadata : {}
  const first = typeof meta.first_name === 'string' ? meta.first_name : ''
  const last = typeof meta.last_name === 'string' ? meta.last_name : ''
  const candidates = [meta.full_name, meta.fullName, meta.name, `${first} ${last}`]
  const name = candidates.find((c): c is string => typeof c === 'string' && c.trim().length > 0)?.trim().slice(0, 80)
  return name ? { email: user.email, name } : { email: user.email }
}

/** Supabase's sign-in error, in the app's terms. */
export function signInResultFor(error: { code?: string; status?: number; name?: string } | null, online = true): SignInResult {
  if (!error) return 'ok'
  if (!online) return 'offline'
  if (error.code === 'email_not_confirmed') return 'unconfirmed'
  // The store's captcha refused (or got no) Turnstile token: PCR has captcha on for sign-in.
  if (error.code === 'captcha_failed') return 'captcha'
  if (error.code === 'invalid_credentials' || error.status === 400) return 'wrong'
  if (error.code === 'over_request_rate_limit' || error.status === 429) return 'busy'
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return 'offline'
  return 'failed'
}

/** The customer kept on this phone, read without loading the library (so Settings shows them at once). */
function storedCustomer(): StoreCustomer | null {
  if (!STORE_SIGN_IN) return null
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    return isRecord(raw) ? customerFrom(raw.user) : null
  } catch {
    return null
  }
}

let customer: StoreCustomer | null | undefined
const listeners = new Set<() => void>()

function current(): StoreCustomer | null {
  if (customer === undefined) customer = storedCustomer()
  return customer
}

const changeListeners = new Set<(customer: StoreCustomer | null) => void>()

function setCustomer(next: StoreCustomer | null): void {
  const was = current()
  if (was?.email === next?.email && was?.name === next?.name) return
  customer = next
  for (const listener of listeners) listener()
  for (const listener of changeListeners) listener(next)
}

/** Called whenever a different customer signs in, or the customer signs out (the rewards follow). */
export function onStoreCustomerChange(listener: (customer: StoreCustomer | null) => void): () => void {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

/**
 * Gets a fresh token after UPD refused one (401: "refresh the session and retry"). Null when the session can't be
 * refreshed (signed out elsewhere, password changed): the customer has to sign in again.
 */
export async function refreshStoreSession(): Promise<string | null> {
  if (!STORE_SIGN_IN || !current()) return null
  try {
    const c = await getClient()
    const { data, error } = await c.auth.refreshSession()
    if (error || !data.session) return null
    return data.session.access_token
  } catch {
    return null
  }
}

let client: Promise<SupabaseClient> | null = null

function getClient(): Promise<SupabaseClient> {
  client ??= import('@supabase/supabase-js').then(({ createClient }) => {
    // PKCE: Google sends the customer back with a one-time `?code=`, swapped for a session in finishGoogleSignIn
    // (detectSessionInUrl stays off so nothing else in the address is ever read as a sign-in).
    const c = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { storageKey: STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' },
    })
    c.auth.onAuthStateChange((event, session: Session | null) => {
      if (event === 'SIGNED_IN' && !current()) noteSignIn(session?.user)
      setCustomer(customerFrom(session?.user))
    })
    return c
  })
  return client
}

/**
 * When the app opens: if a session was kept, load the library so it refreshes the session (and notices one ended
 * elsewhere, such as a changed password).
 */
export function startStoreSession(): void {
  if (!STORE_SIGN_IN || !storedCustomer()) return
  void getClient()
    .then((c) => c.auth.getSession())
    .then(({ data }) => setCustomer(customerFrom(data.session?.user)))
    .catch(() => {
      // Offline: keep showing the stored customer; the library tries again later.
    })
}

// ---------------------------------------------------------------------------------------------------------------
// A new account: the welcome screen shows once, right after the customer signs up in the app (December 2026).

const SIGNED_UP_KEY = `${BRAND.id}-signed-up-email`
/** An account made this recently counts as made just now (the round trip to Google takes a minute at most). */
const NEW_ACCOUNT_MS = 10 * 60 * 1000
let newAccount = false

/** After an email sign-up in the app: the first sign-in with that email shows the welcome screen. */
export function rememberSignUp(email: string): void {
  try {
    localStorage.setItem(SIGNED_UP_KEY, email.trim().toLowerCase())
  } catch {
    // Storage unavailable: no welcome screen, nothing else changes.
  }
}

/**
 * At each sign-in, before the app hears of it (Supabase announces it before its sign-in call returns): a new account
 * is one made in the last few minutes (Google makes it on the spot), or the one just signed up for in the app (its
 * email confirmed since, however long that took).
 */
function noteSignIn(user: unknown): void {
  if (!isRecord(user)) return
  const created = typeof user.created_at === 'string' ? Date.parse(user.created_at) : NaN
  if (Number.isFinite(created) && Date.now() - created < NEW_ACCOUNT_MS) newAccount = true
  try {
    const email = typeof user.email === 'string' ? user.email.toLowerCase() : ''
    if (email && localStorage.getItem(SIGNED_UP_KEY) === email) {
      newAccount = true
      localStorage.removeItem(SIGNED_UP_KEY)
    }
  } catch {
    // Storage unavailable: only the time counts.
  }
}

/** Whether the sign-in just now was a new account's: the welcome screen shows (then forgetJustSignedUp). */
export function justSignedUp(): boolean {
  return newAccount
}

export function forgetJustSignedUp(): void {
  newAccount = false
}

// ---------------------------------------------------------------------------------------------------------------
// Google, through the store's Supabase (its Google provider must be switched on there).

const VERIFIER_KEY = `${STORAGE_KEY}-code-verifier`

/** Whether this page load is Google sending the customer back (a code, and the verifier this phone kept for it). */
function isGoogleReturn(): boolean {
  if (!STORE_SIGN_IN) return false
  try {
    const params = new URLSearchParams(window.location.search)
    return (params.has('code') || params.has('error')) && localStorage.getItem(VERIFIER_KEY) !== null
  } catch {
    return false
  }
}

export type GoogleResult = 'ok' | 'cancelled' | 'failed' | 'offline'

/** Leaves for Google's sign-in; the app opens again at its start with a code (finishGoogleSignIn). */
export async function signInWithGoogle(): Promise<'leaving' | 'offline' | 'failed'> {
  if (!STORE_SIGN_IN) return 'failed'
  try {
    const c = await getClient()
    const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/` } })
    if (error) return navigator.onLine === false ? 'offline' : 'failed'
    return 'leaving'
  } catch {
    return navigator.onLine === false ? 'offline' : 'failed'
  }
}

let googleReturn: Promise<GoogleResult> | null = null

/**
 * When the app opens from Google's sign-in: swaps the code for a session, and takes the code out of the address
 * either way. Null when this page load isn't a return from Google. Called once; later calls get the same answer.
 */
export function finishGoogleSignIn(): Promise<GoogleResult> | null {
  if (googleReturn) return googleReturn
  if (!isGoogleReturn()) return null
  const params = new URLSearchParams(window.location.search)
  const code = params.get('code')
  const cancelled = params.get('error') === 'access_denied'
  for (const key of ['code', 'error', 'error_code', 'error_description', 'state']) params.delete(key)
  const rest = params.toString()
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`)
  googleReturn = (async (): Promise<GoogleResult> => {
    if (!code) {
      try {
        localStorage.removeItem(VERIFIER_KEY)
      } catch {
        // Nothing kept.
      }
      return cancelled ? 'cancelled' : 'failed'
    }
    try {
      const c = await getClient()
      const { data, error } = await c.auth.exchangeCodeForSession(code)
      if (error || !data.session) return navigator.onLine === false ? 'offline' : 'failed'
      setCustomer(customerFrom(data.user))
      return 'ok'
    } catch {
      return navigator.onLine === false ? 'offline' : 'failed'
    }
  })()
  return googleReturn
}

/** `captchaToken`: the Turnstile token, for a store with captcha on for sign-in (PCR); each token works once. */
export async function signInStore(email: string, password: string, captchaToken?: string): Promise<SignInResult> {
  if (!STORE_SIGN_IN) return 'failed'
  try {
    const c = await getClient()
    const { data, error } = await c.auth.signInWithPassword({ email: email.trim(), password, ...(captchaToken ? { options: { captchaToken } } : {}) })
    const result = signInResultFor(error, navigator.onLine !== false)
    if (result === 'ok') setCustomer(customerFrom(data.user))
    return result
  } catch {
    return navigator.onLine === false ? 'offline' : 'failed'
  }
}

/** Signs out on this phone only (the website and other devices stay signed in). */
export async function signOutStoreCustomer(): Promise<void> {
  setCustomer(null)
  try {
    const c = await getClient()
    await c.auth.signOut({ scope: 'local' })
  } catch {
    // Couldn't reach Supabase: forget the session here anyway.
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Storage unavailable: nothing kept.
    }
  }
}

/** The signed-in customer's access token, refreshed when needed; null when signed out or it can't be had. */
export async function storeAccessToken(): Promise<string | null> {
  if (!STORE_SIGN_IN || !current()) return null
  try {
    const c = await getClient()
    const { data } = await c.auth.getSession()
    return data.session?.access_token ?? null
  } catch {
    return null
  }
}

/**
 * The signed-in customer's own Supabase client, for reading their rows the way the store's own account page does
 * (Peptides CR's orders, 27 November 2026). The store's row-level security returns only that customer's rows.
 * Null when signed out or sign-in isn't set up.
 */
export async function storeClient(): Promise<SupabaseClient | null> {
  if (!STORE_SIGN_IN || !current()) return null
  try {
    return await getClient()
  } catch {
    return null
  }
}

/** The signed-in customer now, outside React. */
export function currentStoreCustomer(): StoreCustomer | null {
  return current()
}

/** The customer signed in with their store account; null when signed out (and always on builds without sign-in). */
export function useStoreCustomer(): StoreCustomer | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    current,
  )
}

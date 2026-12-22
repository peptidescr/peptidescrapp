/**
 * Creating a store account and asking for a password reset, inside the app (the
 * developer's choice, 20 November 2026), as each store's developer set it up:
 * both forms carry a Cloudflare Turnstile token (action "signup" or "recover";
 * one token per try) and go straight from the browser to the store's account API
 * (BRAND.store.apiUrl), which allows the app's addresses to call it.
 *
 *   UPD  POST /api/customer/auth/register  { email, password, fullName, phone, marketingOptIn, turnstileToken }
 *        POST /api/customer/auth/recover   { email, turnstileToken }
 *   PCR  POST /api/customer/auth/register  { email, password, fullName, phone?, lang, turnstileToken }
 *        POST /api/customer/auth/recover   { email, lang, turnstileToken }
 *
 * PCR always answers `{ ok: true, sent: true, message }` (it never says whether an
 * email already has an account); UPD puts its message in `data.message`.
 * After signing up the customer confirms by the emailed link, then signs in.
 * The checks mirror UPD's website (its My Account page): a full name, a valid
 * email, a password of 12 or more typed twice, and the age and research-use
 * confirmation; the phone and (UPD) the marketing opt-in are optional. The
 * store's own message is shown when it refuses.
 *
 * The Turnstile site key comes in VITE_TURNSTILE_SITE_KEY (public; set in
 * Netlify). One name for both brands: each brand's Netlify site holds its own
 * store's key. Without it the app opens the store's My Account page instead.
 */
import { BRAND } from '@/brand'
import { STORE_SIGN_IN } from './session'

export const TURNSTILE_SITE_KEY: string = String(import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim()

/** Whether this build creates accounts and resets passwords in the app (else on the store's website). */
export const IN_APP_ACCOUNT_FORMS = STORE_SIGN_IN && /^[0-3]x[A-Za-z0-9_-]{10,}$/.test(TURNSTILE_SITE_KEY)

/** UPD's website asks for at least this many characters. */
export const MIN_PASSWORD = 12
/** Peptides CR's limit (its app doc, 18 December 2026: "12–128 characters"). */
export const MAX_PASSWORD = 128

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface SignUpInput {
  fullName: string
  email: string
  phone: string
  password: string
  confirm: string
  /** "I confirm that I am at least 21 … laboratory research" (required, as on the website; not sent). */
  ack: boolean
  /** "Email me product and research updates" (optional). */
  marketingOptIn: boolean
}

export type SignUpField = 'fullName' | 'email' | 'password' | 'passwordLong' | 'confirm' | 'ack'

/** The first thing to fix, in the form's order; null when it can be sent. */
export function signUpProblem(input: SignUpInput): SignUpField | null {
  if (input.fullName.trim().length < 2) return 'fullName'
  if (!EMAIL.test(input.email.trim())) return 'email'
  if (input.password.length < MIN_PASSWORD) return 'password'
  if (input.password.length > MAX_PASSWORD) return 'passwordLong'
  if (input.password !== input.confirm) return 'confirm'
  if (!input.ack) return 'ack'
  return null
}

export function validEmail(email: string): boolean {
  return EMAIL.test(email.trim())
}

/**
 * `code`: the store's refusal code when the app has its own words for it (PCR's 403 bot_check: the Turnstile check
 * failed; 429 rate_limited: too many tries), used when the store sent no message.
 */
export type FormResult = { ok: true; message?: string } | { ok: false; message?: string; offline?: boolean; code?: 'bot_check' | 'rate_limited' }

/**
 * The app's own words for a refused form (an i18n key), when they fit better than a general "couldn't": offline,
 * or the store's bot check or rate limit when the store sent no message. Undefined: show the store's message, or
 * the form's general one.
 */
export function formProblemKey(result: Extract<FormResult, { ok: false }>): string | undefined {
  if (result.offline) return 'signIn.problem.offline'
  if (result.message) return undefined
  if (result.code === 'bot_check') return 'signIn.problem.captcha'
  if (result.code === 'rate_limited') return 'signIn.problem.busy'
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** UPD's message, trimmed and capped; undefined when there's none. */
function messageFrom(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 300) : undefined
}

async function post(path: string, body: Record<string, unknown>, fetchFn: typeof fetch): Promise<FormResult> {
  let response: Response
  try {
    response = await fetchFn(`${BRAND.store.apiUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return { ok: false, offline: true }
  }
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const fieldMessage = isRecord(json) && isRecord(json.fields) ? Object.values(json.fields).find((v) => typeof v === 'string' && v.trim()) : undefined
    // An `error` that is a code ("bot_check") isn't for the customer; one that is a sentence is.
    const error = isRecord(json) && typeof json.error === 'string' && /\s/.test(json.error.trim()) ? json.error : undefined
    const message = isRecord(json) ? (messageFrom(fieldMessage) ?? messageFrom(json.message) ?? messageFrom(error)) : undefined
    const codes = isRecord(json) ? [json.errorCode, json.error, json.code] : []
    const code = codes.includes('bot_check') ? 'bot_check' : response.status === 429 || codes.includes('rate_limited') ? 'rate_limited' : undefined
    return { ok: false, ...(message ? { message } : {}), ...(code ? { code } : {}) }
  }
  const data = isRecord(json) && isRecord(json.data) ? json.data : isRecord(json) ? json : {}
  return { ok: true, message: messageFrom(data.message) }
}

/** The language PCR writes its emails in; UPD's forms don't take one. */
export type FormLang = 'es' | 'en'

export function registerStoreAccount(input: SignUpInput, turnstileToken: string, fetchFn: typeof fetch = fetch, lang: FormLang = 'en'): Promise<FormResult> {
  const phone = input.phone.trim()
  const common = { email: input.email.trim(), password: input.password, fullName: input.fullName.trim(), turnstileToken }
  // PCR's phone is optional (`phone?`): left out when empty. UPD's form always sends one, as its website does.
  return post(
    '/api/customer/auth/register',
    BRAND.id === 'pcr' ? { ...common, ...(phone ? { phone } : {}), lang } : { ...common, phone, marketingOptIn: input.marketingOptIn },
    fetchFn,
  )
}

export function recoverStorePassword(email: string, turnstileToken: string, fetchFn: typeof fetch = fetch, lang: FormLang = 'en'): Promise<FormResult> {
  return post('/api/customer/auth/recover', { email: email.trim(), ...(BRAND.id === 'pcr' ? { lang } : {}), turnstileToken }, fetchFn)
}

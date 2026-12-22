import { describe, expect, it } from 'vitest'
import { BRAND } from '@/brand'
import { formProblemKey, recoverStorePassword, registerStoreAccount, signUpProblem, type SignUpInput } from './accountForms'

const good: SignUpInput = {
  fullName: 'Jane Tester',
  email: 'jane@example.com',
  phone: '',
  password: 'a-long-passphrase',
  confirm: 'a-long-passphrase',
  ack: true,
  marketingOptIn: false,
}

describe('signUpProblem (UPD website\'s checks)', () => {
  it('asks for a name, a valid email, 12+ characters typed twice, and the age and research confirmation', () => {
    expect(signUpProblem(good)).toBeNull()
    expect(signUpProblem({ ...good, fullName: 'J' })).toBe('fullName')
    expect(signUpProblem({ ...good, email: 'jane@' })).toBe('email')
    expect(signUpProblem({ ...good, password: 'short', confirm: 'short' })).toBe('password')
    const long = 'x'.repeat(129)
    expect(signUpProblem({ ...good, password: long, confirm: long })).toBe('passwordLong')
    expect(signUpProblem({ ...good, password: long.slice(1), confirm: long.slice(1) })).toBeNull()
    expect(signUpProblem({ ...good, confirm: 'a-long-passphrasf' })).toBe('confirm')
    expect(signUpProblem({ ...good, ack: false })).toBe('ack')
  })
})

describe('the account requests', () => {
  function capture(reply: () => Response) {
    const calls: { url: string; body: Record<string, unknown> }[] = []
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) })
      return reply()
    }) as unknown as typeof fetch
    return { fetchFn, calls }
  }

  // Each build talks to its own store, so these check whichever brand the tests run as (VITE_BRAND).
  const pcr = BRAND.id === 'pcr'

  it("sends sign-up to the build's store with the Turnstile token, as its developer specified", async () => {
    const net = capture(() => (pcr ? Response.json({ ok: true, sent: true, message: 'Revisá tu correo.' }) : Response.json({ data: { message: 'Check your email.' } })))
    const result = await registerStoreAccount({ ...good, email: ' jane@example.com ', marketingOptIn: true }, 'tok-1', net.fetchFn, 'es')
    expect(result).toEqual({ ok: true, message: pcr ? 'Revisá tu correo.' : 'Check your email.' })
    const common = { email: 'jane@example.com', password: 'a-long-passphrase', fullName: 'Jane Tester', turnstileToken: 'tok-1' }
    if (pcr) {
      // PCR's phone is optional: an empty one is left out.
      expect(net.calls[0]!.url).toBe('https://catalog.peptidescostarica.net/api/customer/auth/register')
      expect(net.calls[0]!.body).toEqual({ ...common, lang: 'es' })
    } else {
      expect(net.calls[0]!.url).toBe('https://www.usapeptidedepot.com/api/customer/auth/register')
      expect(net.calls[0]!.body).toEqual({ ...common, phone: '', marketingOptIn: true })
    }
  })

  it('sends the phone when there is one', async () => {
    const net = capture(() => Response.json({ ok: true }))
    await registerStoreAccount({ ...good, phone: ' +506 8888 7777 ' }, 'tok-3', net.fetchFn, 'es')
    expect(net.calls[0]!.body.phone).toBe('+506 8888 7777')
  })

  it('sends a reset request with its own token', async () => {
    const net = capture(() => Response.json({ ok: true }))
    expect(await recoverStorePassword('jane@example.com', 'tok-2', net.fetchFn, 'en')).toEqual({ ok: true })
    expect(net.calls[0]).toEqual(
      pcr
        ? { url: 'https://catalog.peptidescostarica.net/api/customer/auth/recover', body: { email: 'jane@example.com', lang: 'en', turnstileToken: 'tok-2' } }
        : { url: 'https://www.usapeptidedepot.com/api/customer/auth/recover', body: { email: 'jane@example.com', turnstileToken: 'tok-2' } },
    )
  })

  it("passes the store's refusal message on (a field's first), never a bare code, and says when it couldn't be reached", async () => {
    const refused = capture(() => Response.json({ message: 'An account with this email already exists.' }, { status: 409 }))
    expect(await registerStoreAccount(good, 't', refused.fetchFn)).toEqual({ ok: false, message: 'An account with this email already exists.' })
    const fields = capture(() => Response.json({ error: 'bad_request', fields: { password: 'Use 12 to 128 characters.' } }, { status: 400 }))
    expect(await registerStoreAccount(good, 't', fields.fetchFn)).toEqual({ ok: false, message: 'Use 12 to 128 characters.' })
    // A bare code isn't shown, but says which of the app's own messages fits.
    const bot = capture(() => Response.json({ error: 'bot_check' }, { status: 403 }))
    expect(await registerStoreAccount(good, 't', bot.fetchFn)).toEqual({ ok: false, code: 'bot_check' })
    const busy = capture(() => Response.json({ errorCode: 'rate_limited' }, { status: 429 }))
    expect(await recoverStorePassword('jane@example.com', 't', busy.fetchFn)).toEqual({ ok: false, code: 'rate_limited' })
    const forbidden = capture(() => new Response('Forbidden', { status: 403 }))
    expect(await registerStoreAccount(good, 't', forbidden.fetchFn)).toEqual({ ok: false })
    const offline = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    expect(await recoverStorePassword('jane@example.com', 't', offline)).toEqual({ ok: false, offline: true })
  })
})

describe('formProblemKey', () => {
  it("uses the app's words for offline, the bot check and too many tries, but never over the store's message", () => {
    expect(formProblemKey({ ok: false, offline: true })).toBe('signIn.problem.offline')
    expect(formProblemKey({ ok: false, code: 'bot_check' })).toBe('signIn.problem.captcha')
    expect(formProblemKey({ ok: false, code: 'rate_limited' })).toBe('signIn.problem.busy')
    expect(formProblemKey({ ok: false, code: 'rate_limited', message: 'Esperá 10 minutos.' })).toBeUndefined()
    expect(formProblemKey({ ok: false })).toBeUndefined()
  })
})

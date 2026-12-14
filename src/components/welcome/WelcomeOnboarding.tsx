/**
 * The sign-in onboarding (December 2026): the whole app is behind the store sign-in, and this is what someone signed
 * out sees. It copies the client's designs (USA Peptide Depot in English, Peptides Costa Rica in Spanish): four
 * slides to swipe or tap through, "Skip" to the sign-up sheet, the sheet with Google and email, and after a sign-up
 * the welcome screen. Layout, words, Lucide icons and the GSAP animations are the designs' own; the words live in
 * src/content/welcome.ts, the styles in ./welcome.css.
 *
 * Changes from the designs, each because the stores need it:
 * - Creating an account asks for what the store's sign-up requires (full name, the password twice with UPD's
 *   12-character minimum, the age and research-use confirmation, and Cloudflare's check), then says to confirm the
 *   email; the welcome screen shows at the first sign-in after that (src/lib/store/accountForms.ts).
 * - Logging in has "Forgot password?" (the store's reset email), and PCR's captcha when its store asks for one.
 * - The welcome screen shows the customer's real store credit from the store's rewards, not a fixed amount.
 *
 * Loaded on its own (React.lazy in App), so GSAP and the two fonts never weigh on the app itself.
 */
import gsap from 'gsap'
import {
  BadgePercent,
  BellRing,
  Calculator,
  ChevronRight,
  FileCheck2,
  Gift,
  Loader2,
  MailCheck,
  PackageCheck,
  Repeat2,
  ShoppingBag,
  Sparkles,
  Truck,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BRAND } from '@/brand'
import { WELCOME, WELCOME_LOGO, type Headline } from '@/content/welcome'
import { TurnstileWidget } from '@/components/shop/Turnstile'
import {
  IN_APP_ACCOUNT_FORMS,
  MIN_PASSWORD,
  recoverStorePassword,
  registerStoreAccount,
  signUpProblem,
  validEmail,
  type FormLang,
  type SignUpField,
  type SignUpInput,
} from '@/lib/store/accountForms'
import { ACCOUNT_PAGE_URL, currentStoreCustomer, rememberSignUp, signInStore, signInWithGoogle } from '@/lib/store/session'
import { refreshStoreRewards, storeRewardsNow } from '@/lib/store/storeRewards'
import './welcome.css'

const W = WELCOME
/** The welcome screen waits at most this long for the store's figure, then shows what it has. */
const CREDIT_WAIT_MS = 4000
/** Breakpoints shared with welcome.css: a tablet or wider (a larger illustration), and the sheet as a dialog. */
const LARGER = '(min-width: 600px)'
const DIALOG = '(min-width: 640px)'
const formLang = (language: string): FormLang => (language.startsWith('es') ? 'es' : 'en')

type AuthMode = 'signup' | 'login' | 'recover' | 'sent'

export interface WelcomeOnboardingProps {
  /** 'intro': signed out (slides and the sheet). 'greeting': just signed up, so the welcome screen. */
  mode: 'intro' | 'greeting'
  /** The welcome screen's "Start shopping". */
  onContinue: () => void
  /** A problem from coming back from Google, shown in the log-in sheet. */
  googleProblem?: string | null
}

function Title({ title }: { title: Headline }) {
  return (
    <h1>
      {title.before}
      {title.br && <br />}
      <em>{title.em}</em>
    </h1>
  )
}

function Lbl({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="lbl">
      <Icon />
      {children}
    </span>
  )
}

function Ico({ icon: Icon, bg, fg }: { icon: LucideIcon; bg: string; fg: string }) {
  return (
    <span className="ico" style={{ background: bg, color: fg }}>
      <Icon />
    </span>
  )
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

const TOOL_ICONS: [LucideIcon, string, string][] = [
  [Calculator, 'var(--acc-soft)', 'var(--acc)'],
  [FileCheck2, '#fff1e6', '#f06a1f'],
  [Repeat2, '#e8f0ff', '#3a6df0'],
  [BellRing, '#f3e9ff', '#8a4ff0'],
]

function Slides() {
  const s = W.slides
  return (
    <>
      {/* 1: sell the app */}
      <section className="slide">
        <div className="scene">
          <div className="box">
            <img className="heroLogo a" src={WELCOME_LOGO.src} alt={WELCOME_LOGO.alt} />
            <div className="card a" style={{ left: 0, top: '30%', width: '56%', transform: 'rotate(-7deg)' }}>
              <Lbl icon={Wallet}>{s.one.credit}</Lbl>
              <div className="big" style={{ fontSize: 36 }}>
                $45
              </div>
            </div>
            <div className="card dark a" style={{ right: 0, top: '27%', width: '52%', transform: 'rotate(6deg)' }}>
              <Lbl icon={Sparkles}>{s.one.points}</Lbl>
              <div className="big" style={{ fontSize: 36, color: 'var(--g2)' }}>
                +250
              </div>
            </div>
            <div className="card a" style={{ left: '12%', right: '12%', top: '52%' }}>
              <div className="mini">
                <Ico icon={BadgePercent} bg="var(--acc-soft)" fg="var(--acc)" />
                <div>
                  {s.one.memberPrices}
                  <small>{s.one.memberPricesSub}</small>
                </div>
              </div>
              <div className="mini" style={{ marginTop: 10 }}>
                <Ico icon={Truck} bg="#fff1e6" fg="#f06a1f" />
                <div>
                  {s.one.freeShipping}
                  <small>{s.one.freeShippingSub}</small>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="copy a">
          <Title title={s.one.title} />
          <p>{s.one.body}</p>
        </div>
      </section>
      {/* 2: points & discounts */}
      <section className="slide">
        <div className="scene">
          <div className="box">
            <div className="card a" style={{ left: '4%', top: '8%', width: '80%' }}>
              <Lbl icon={BadgePercent}>{s.two.memberPrice}</Lbl>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 6 }}>
                <div className="big">
                  -
                  <span className="count" data-to="35">
                    0
                  </span>
                  %
                </div>
                <s style={{ color: '#9aa8a1', fontWeight: 700 }}>{s.two.was}</s>
              </div>
              <div style={{ fontWeight: 700, marginTop: 4 }}>{s.two.deals}</div>
            </div>
            <div className="card dark a" style={{ right: '4%', top: '50%', width: '60%' }}>
              <Lbl icon={Sparkles}>{s.two.pointsEarned}</Lbl>
              <div className="big" style={{ fontSize: 42, color: 'var(--g2)' }}>
                +
                <span className="count" data-to="250">
                  0
                </span>
              </div>
              <div style={{ fontSize: 13, color: '#a9bdb2' }}>{s.two.onThisOrder}</div>
            </div>
            <div className="chip a" style={{ left: '6%', top: '84%', background: 'var(--or)', color: '#fff' }}>
              <Zap />
              {s.two.early}
            </div>
          </div>
        </div>
        <div className="copy a">
          <Title title={s.two.title} />
          <p>{s.two.body}</p>
        </div>
      </section>
      {/* 3: credit & shipping */}
      <section className="slide">
        <div className="scene">
          <div className="box">
            <div className="card a" style={{ left: '5%', right: '5%', top: '4%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Lbl icon={Wallet}>{s.three.credit}</Lbl>
                <ChevronRight style={{ width: 18 }} />
              </div>
              <div className="big">
                $
                <span className="count" data-to="45">
                  0
                </span>
                <span style={{ fontSize: 26 }}>.00</span>
              </div>
              <div style={{ color: 'var(--acc)', fontWeight: 700, fontStyle: 'italic', marginTop: 4 }}>{s.three.fromLastOrder}</div>
            </div>
            <div className="card a" style={{ left: '5%', right: '5%', top: '50%' }}>
              <Lbl icon={Truck}>{s.three.freeShipping}</Lbl>
              <div className="bar">
                <i data-bar="" />
              </div>
              <div className="row">
                <span>{s.three.zero}</span>
                <span style={{ color: 'var(--acc)' }}>{s.three.unlocked}</span>
              </div>
              <div className="pill orng">
                <PackageCheck />
                <span>{s.three.tracked}</span>
                <span className="go">
                  <ChevronRight />
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="copy a">
          <Title title={s.three.title} />
          <p>{s.three.body}</p>
        </div>
      </section>
      {/* 4: tools */}
      <section className="slide">
        <div className="scene">
          <div className="box">
            <div className="card a" style={{ left: '4%', right: '4%', top: '4%', padding: '8px 20px' }}>
              {TOOL_ICONS.map(([icon, bg, fg], k) => (
                <div className="tool" key={k}>
                  <Ico icon={icon} bg={bg} fg={fg} />
                  <div>
                    {s.four.tools[k]?.[0]}
                    <small>{s.four.tools[k]?.[1]}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="copy a">
          <Title title={s.four.title} />
          <p>{s.four.body}</p>
        </div>
      </section>
    </>
  )
}

const EMPTY_SIGN_UP: SignUpInput = { fullName: '', email: '', phone: '', password: '', confirm: '', ack: false, marketingOptIn: false }

/** The sheet's contents for each mode: the designs' sign-up and log-in, plus the store's reset and "check your email". */
function AuthSheet({ mode, onMode, googleProblem }: { mode: AuthMode; onMode: (mode: AuthMode) => void; googleProblem?: string | null }) {
  const { t, i18n } = useTranslation()
  const store = BRAND.store.name
  const [input, setInput] = useState<SignUpInput>(EMPTY_SIGN_UP)
  const [showErrors, setShowErrors] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [sending, setSending] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(googleProblem ?? null)
  const [sent, setSent] = useState<string>('')

  const set = <K extends keyof SignUpInput>(key: K, value: SignUpInput[K]) => {
    setInput((i) => ({ ...i, [key]: value }))
    setProblem(null)
  }
  const switchTo = (next: AuthMode) => {
    setShowErrors(false)
    setProblem(null)
    setToken(null)
    setResetKey((k) => k + 1)
    onMode(next)
  }

  const bad: SignUpField | null = showErrors && mode === 'signup' ? signUpProblem(input) : null
  const fieldError = (field: SignUpField) => (bad === field ? t(`signIn.signUpErrors.${field}`, { count: MIN_PASSWORD }) : undefined)
  const captchaOnLogIn = BRAND.store.captchaOnSignIn

  async function google() {
    if (leaving) return
    setProblem(null)
    setLeaving(true)
    const result = await signInWithGoogle()
    // 'leaving': the page is on its way to Google; anything else, it stayed.
    if (result !== 'leaving') {
      setLeaving(false)
      setProblem(result === 'offline' ? t('signIn.problem.offline') : t('signIn.googleFailed'))
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (sending) return
    if (mode === 'signup') {
      if (!IN_APP_ACCOUNT_FORMS) {
        window.open(ACCOUNT_PAGE_URL, '_blank', 'noopener')
        return
      }
      setShowErrors(true)
      const first = signUpProblem(input)
      if (first) {
        document.getElementById(`wob-${first}`)?.focus()
        return
      }
      if (!token) return
      setSending(true)
      const result = await registerStoreAccount(input, token, fetch, formLang(i18n.language))
      setSending(false)
      setResetKey((k) => k + 1)
      if (result.ok) {
        rememberSignUp(input.email)
        setSent(result.message ?? t('signIn.signUpSent'))
        onMode('sent')
        return
      }
      setProblem(result.offline ? t('signIn.problem.offline') : (result.message ?? t('signIn.signUpFailed', { store })))
      return
    }
    if (mode === 'recover') {
      if (!validEmail(input.email)) {
        setProblem(t('signIn.signUpErrors.email'))
        return
      }
      if (!token) return
      setSending(true)
      const result = await recoverStorePassword(input.email, token, fetch, formLang(i18n.language))
      setSending(false)
      setResetKey((k) => k + 1)
      if (result.ok) {
        setSent(t('signIn.recoverSent'))
        onMode('sent')
        return
      }
      setProblem(result.offline ? t('signIn.problem.offline') : (result.message ?? t('signIn.recoverFailed')))
      return
    }
    if (!input.email.trim() || !input.password || (captchaOnLogIn && !token)) return
    setSending(true)
    const result = await signInStore(input.email, input.password, captchaOnLogIn ? (token ?? undefined) : undefined)
    setSending(false)
    if (captchaOnLogIn && result !== 'ok') setResetKey((k) => k + 1)
    // On 'ok' the app moves on by itself (the customer changed).
    if (result !== 'ok') setProblem(t(`signIn.problem.${result}`, { store }))
  }

  if (mode === 'sent') {
    return (
      <>
        <div className="grab" />
        <div className="sent">
          <MailCheck />
          <p>{sent}</p>
        </div>
        <button type="button" className="btn primary" onClick={() => switchTo('login')}>
          {W.auth.logIn}
        </button>
      </>
    )
  }

  if (mode === 'recover') {
    return (
      <>
        <div className="grab" />
        <h2>{t('signIn.titles.recover')}</h2>
        <p className="s">{t('signIn.subtitles.recover')}</p>
        <form onSubmit={(e) => void submit(e)} noValidate>
          <input
            className="field"
            type="email"
            placeholder={W.auth.email}
            aria-label={W.auth.email}
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            maxLength={254}
            value={input.email}
            onChange={(e) => set('email', e.target.value)}
          />
          <div className="captcha">
            <TurnstileWidget action="recover" onToken={setToken} resetKey={resetKey} />
          </div>
          {problem && <p className="problem">{problem}</p>}
          <button className="btn primary" type="submit" disabled={sending || !token}>
            {sending && <Loader2 className="spin" />}
            {sending ? t('signIn.recoverSending') : t('signIn.recoverSubmit')}
          </button>
        </form>
        <button type="button" className="link" onClick={() => switchTo('login')}>
          {t('signIn.backToSignIn')}
        </button>
      </>
    )
  }

  const signup = mode === 'signup'
  // Without the in-app forms (no Turnstile key), "Create account" opens the store's website instead.
  const signUpFields = signup && IN_APP_ACCOUNT_FORMS
  return (
    <>
      <div className="grab" />
      <h2>{signup ? W.auth.signUpTitle : W.auth.logInTitle}</h2>
      <p className="s">{signup ? W.auth.signUpSub : W.auth.logInSub}</p>
      <div className="perks">
        <span>
          <Wallet />
          {W.auth.perks[0]}
        </span>
        <span>
          <Truck />
          {W.auth.perks[1]}
        </span>
        <span>
          <BadgePercent />
          {W.auth.perks[2]}
        </span>
      </div>
      <button type="button" className="btn gbtn" onClick={() => void google()} disabled={leaving}>
        {leaving ? <Loader2 className="spin" /> : <GoogleMark />}
        {W.auth.google}
      </button>
      <div className="or">{W.auth.or}</div>
      <form onSubmit={(e) => void submit(e)} noValidate>
        {signUpFields && (
          <>
            <input
              id="wob-fullName"
              className="field"
              placeholder={t('signIn.fullName')}
              aria-label={t('signIn.fullName')}
              autoComplete="name"
              maxLength={100}
              value={input.fullName}
              aria-invalid={bad === 'fullName' || undefined}
              onChange={(e) => set('fullName', e.target.value)}
            />
            {fieldError('fullName') && <p className="err">{fieldError('fullName')}</p>}
          </>
        )}
        <input
          id="wob-email"
          className="field"
          type="email"
          placeholder={W.auth.email}
          aria-label={W.auth.email}
          required
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          maxLength={254}
          value={input.email}
          aria-invalid={bad === 'email' || undefined}
          onChange={(e) => set('email', e.target.value)}
        />
        {fieldError('email') && <p className="err">{fieldError('email')}</p>}
        <input
          id="wob-password"
          className="field"
          type="password"
          placeholder={W.auth.password}
          aria-label={W.auth.password}
          required
          autoComplete={signup ? 'new-password' : 'current-password'}
          maxLength={200}
          value={input.password}
          aria-invalid={bad === 'password' || undefined}
          onChange={(e) => set('password', e.target.value)}
        />
        {signUpFields && (fieldError('password') ? <p className="err">{fieldError('password')}</p> : <p className="hint">{t('signIn.passwordHint', { count: MIN_PASSWORD })}</p>)}
        {signUpFields && (
          <>
            <input
              id="wob-confirm"
              className="field"
              type="password"
              placeholder={t('signIn.confirmPassword')}
              aria-label={t('signIn.confirmPassword')}
              autoComplete="new-password"
              maxLength={200}
              value={input.confirm}
              aria-invalid={bad === 'confirm' || undefined}
              onChange={(e) => set('confirm', e.target.value)}
            />
            {fieldError('confirm') && <p className="err">{fieldError('confirm')}</p>}
            <label className="ack">
              <input id="wob-ack" type="checkbox" checked={input.ack} aria-invalid={bad === 'ack' || undefined} onChange={(e) => set('ack', e.target.checked)} />
              <span>{t('signIn.ack')}</span>
            </label>
            {fieldError('ack') && <p className="err">{fieldError('ack')}</p>}
            <div className="captcha">
              <TurnstileWidget action="signup" onToken={setToken} resetKey={resetKey} />
            </div>
          </>
        )}
        {!signup && captchaOnLogIn && (
          <div className="captcha">
            <TurnstileWidget action="login" onToken={setToken} resetKey={resetKey} />
          </div>
        )}
        {problem && <p className="problem">{problem}</p>}
        <button className="btn primary" type="submit" disabled={sending || (signup ? IN_APP_ACCOUNT_FORMS && !token : captchaOnLogIn && !token)}>
          {sending && <Loader2 className="spin" />}
          {sending ? (signup ? t('signIn.creating') : t('signIn.sending')) : signup ? W.auth.createAccount : W.auth.logIn}
        </button>
      </form>
      {!signup && IN_APP_ACCOUNT_FORMS && (
        <button type="button" className="link" onClick={() => switchTo('recover')}>
          {t('signIn.forgot')}
        </button>
      )}
      <div className="switch" role="button" tabIndex={0} onClick={() => switchTo(signup ? 'login' : 'signup')} onKeyDown={(e) => e.key === 'Enter' && switchTo(signup ? 'login' : 'signup')}>
        {signup ? W.auth.toLogIn[0] : W.auth.toSignUp[0]}
        <b>{signup ? W.auth.toLogIn[1] : W.auth.toSignUp[1]}</b>
      </div>
    </>
  )
}

/** The welcome screen: the customer's store credit (the welcome gift), read from the store's rewards. */
function Done({ onContinue }: { onContinue: () => void }) {
  // The store's figure as it reads right after sign-up (at most a few seconds' wait), then fixed, so the card
  // doesn't change under the customer.
  const [credit, setCredit] = useState<number | null>(null)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    const customer = currentStoreCustomer()
    const read = customer ? refreshStoreRewards({ force: true, customer }) : Promise.resolve()
    const wait = new Promise<void>((resolve) => setTimeout(resolve, CREDIT_WAIT_MS))
    void Promise.race([read, wait]).then(() => {
      if (live) setCredit(storeRewardsNow().account?.creditUsd ?? 0)
    })
    return () => {
      live = false
    }
  }, [])

  const shown = credit !== null
  useLayoutEffect(() => {
    if (!shown || !card.current) return
    const ctx = gsap.context(() => {
      gsap.from(card.current, { y: 120, rotateX: 60, scale: 0.6, opacity: 0, duration: 1.2, ease: 'expo.out' })
    })
    return () => ctx.revert()
  }, [shown])

  if (credit === null) return <div className="done" />
  const [dollars, cents] = credit.toFixed(2).split('.')
  return (
    <div className="done">
      <div className="card" ref={card}>
        {credit > 0 ? (
          <>
            <Lbl icon={Gift}>{W.done.gift}</Lbl>
            <div className="big">
              ${dollars}
              <span style={{ fontSize: 26 }}>.{cents}</span>
            </div>
            <div style={{ color: 'var(--acc)', fontWeight: 700, fontStyle: 'italic' }}>{W.done.creditAdded}</div>
          </>
        ) : (
          <div className="big" style={{ fontSize: 36 }}>
            {W.done.welcome}
          </div>
        )}
        <button type="button" className="pill" onClick={onContinue}>
          <ShoppingBag />
          <span>{W.done.start}</span>
          <span className="go">
            <ChevronRight />
          </span>
        </button>
      </div>
    </div>
  )
}

export default function WelcomeOnboarding({ mode, onContinue, googleProblem }: WelcomeOnboardingProps) {
  const root = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  // Back from Google with a problem: the log-in sheet, open, saying so.
  const [authMode, setAuthMode] = useState<AuthMode>(googleProblem ? 'login' : 'signup')
  const [authOpen, setAuthOpen] = useState(Boolean(googleProblem))
  // The welcome screen, once any open sheet has gone (as the designs' finish()).
  const showDone = mode === 'greeting' && !authOpen
  const go = useRef<(n: number) => void>(() => {})
  const current = useRef(-1)
  const busy = useRef(false)
  const N = 4

  // The slides: fit, enter animations, counters and moving between them, as the designs' script.
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    // From the start each time (React may run this twice in development, reverting the first run's animations).
    current.current = -1
    busy.current = false
    const ctx = gsap.context(() => {
      const slides = [...el.querySelectorAll<HTMLElement>('.slide')]
      const fit = () => {
        el.querySelectorAll<HTMLElement>('.scene').forEach((scene) => {
          const box = scene.querySelector<HTMLElement>('.box')
          if (!box) return
          const k = Math.min(scene.clientWidth / 342, scene.clientHeight / 390, window.matchMedia(LARGER).matches ? 1.6 : 1.25)
          box.style.transform = `scale(${k})`
        })
      }
      fit()
      window.addEventListener('resize', fit)

      const counts = (slide: HTMLElement) => {
        slide.querySelectorAll<HTMLElement>('.count').forEach((count) => {
          const o = { v: 0 }
          gsap.to(o, { v: Number(count.dataset.to), duration: 1.4, delay: 0.45, ease: 'power3.out', onUpdate: () => void (count.textContent = String(Math.round(o.v))) })
        })
      }
      const enter = (slide: HTMLElement) => {
        const tl = gsap.timeline()
        const cards = slide.querySelectorAll('.card.a,.heroLogo.a')
        const chips = slide.querySelectorAll('.chip.a')
        const copy = slide.querySelector('.copy')
        tl.fromTo(cards, { y: 90, rotateX: 55, z: -200, opacity: 0, scale: 0.85 }, { y: 0, rotateX: 0, z: 0, opacity: 1, scale: 1, duration: 1.1, ease: 'expo.out', stagger: 0.12 })
          .fromTo(chips, { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.7, ease: 'back.out(2.5)', stagger: 0.1 }, '-=.6')
          .fromTo(copy ? [...copy.children] : [], { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: 'power3.out', stagger: 0.08 }, '-=.9')
        const bar = slide.querySelector('[data-bar]')
        if (bar) tl.fromTo(bar, { width: '0%' }, { width: '100%', duration: 1.4, ease: 'power2.inOut' }, 0.4)
        counts(slide)
      }
      go.current = (target: number) => {
        const n = Math.max(0, Math.min(N - 1, target))
        if ((n === current.current && current.current !== -1) || busy.current) return
        busy.current = true
        gsap.to(el.querySelector('.slides'), { xPercent: -100 * n, duration: 0.75, ease: 'power4.inOut', onComplete: () => void (busy.current = false) })
        current.current = n
        setIndex(n)
        gsap.to(el.querySelector('.g1'), { x: n * 40, y: n * 30, duration: 1.2, ease: 'power2.out' })
        const slide = slides[n]
        if (slide) enter(slide)
      }

      // First load.
      gsap.set(slides, { xPercent: 0 })
      gsap.set(el.querySelectorAll('.card.a,.heroLogo.a,.chip.a,.copy>*'), { opacity: 0 })
      gsap.from(el.querySelector('.bottom'), { y: 60, opacity: 0, duration: 0.9, ease: 'expo.out', delay: 0.3 })
      go.current(0)
      return () => window.removeEventListener('resize', fit)
    }, el)
    return () => ctx.revert()
  }, [])

  const openAuth = useCallback((next: AuthMode) => {
    setAuthMode(next)
    setAuthOpen(true)
  }, [])

  // The sheet: in from the bottom (on a wider screen, the dialog rises and fades in), its contents after it, again
  // whenever it switches between sign-up and log-in.
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !authOpen) return
    const ctx = gsap.context(() => {
      gsap.set(el.querySelector('.auth'), { visibility: 'visible' })
      gsap.fromTo(el.querySelector('.shade'), { opacity: 0 }, { opacity: 1, duration: 0.35 })
      const sheet = el.querySelector('.sheet')
      if (window.matchMedia(DIALOG).matches) {
        gsap.fromTo(sheet, { y: 40, scale: 0.96, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.6, ease: 'expo.out' })
      } else {
        gsap.fromTo(sheet, { yPercent: 100 }, { yPercent: 0, duration: 0.6, ease: 'expo.out' })
      }
      gsap.from(el.querySelectorAll('.sheet > *'), { y: 20, opacity: 0, stagger: 0.04, duration: 0.5, delay: 0.15, ease: 'power3.out' })
    }, el)
    return () => ctx.revert()
  }, [authOpen, authMode])

  const closeAuth = useCallback((then?: () => void) => {
    const el = root.current
    if (!el) return
    const done = () => {
      setAuthOpen(false)
      then?.()
    }
    gsap.to(el.querySelector('.shade'), { opacity: 0, duration: 0.3 })
    const sheet = el.querySelector('.sheet')
    if (window.matchMedia(DIALOG).matches) {
      gsap.to(sheet, { y: 30, scale: 0.97, opacity: 0, duration: 0.3, ease: 'power3.in', onComplete: done })
    } else {
      gsap.to(sheet, { yPercent: 100, duration: 0.4, ease: 'power3.in', onComplete: done })
    }
  }, [])

  // On a computer: the arrow keys move between slides, Escape closes the sheet.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mode === 'greeting') return
      if (authOpen) {
        if (e.key === 'Escape') closeAuth()
        return
      }
      if (e.key === 'ArrowRight') go.current(current.current + 1)
      else if (e.key === 'ArrowLeft') go.current(current.current - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, authOpen, closeAuth])

  // A sign-up that just worked: the sheet goes, then the welcome screen.
  useEffect(() => {
    if (mode === 'greeting' && authOpen) closeAuth()
  }, [mode, authOpen, closeAuth])

  // Swipe between slides (not inside the sheet).
  const x0 = useRef<number | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0]
    if (touch && !(e.target as HTMLElement).closest('.auth')) x0.current = touch.clientX
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const touch = e.changedTouches[0]
    if (x0.current === null || !touch) return
    const d = touch.clientX - x0.current
    if (Math.abs(d) > 50) go.current(current.current + (d < 0 ? 1 : -1))
    x0.current = null
  }

  return (
    <div className="wob" data-brand={BRAND.id} ref={root}>
      <div className="wob-app" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="glow g1" />
        <div className="glow g2" />
        <div className={`top${index > 0 ? ' show' : ''}`}>
          <img src={WELCOME_LOGO.src} alt={WELCOME_LOGO.alt} />
          <button type="button" className="skip" onClick={() => openAuth('signup')}>
            {W.skip}
          </button>
        </div>
        <div className="slides">
          <Slides />
        </div>
        <div className="bottom">
          <div className="dots">
            {Array.from({ length: N }, (_, k) => (
              <button
                type="button"
                key={k}
                className={k === index ? 'on' : undefined}
                aria-label={`${k + 1} / ${N}`}
                aria-current={k === index || undefined}
                onClick={() => go.current(k)}
              />
            ))}
          </div>
          <button type="button" className="btn primary" onClick={() => (index < N - 1 ? go.current(index + 1) : openAuth('signup'))}>
            {index === N - 1 ? W.getStarted : W.next}
          </button>
          <button type="button" className="btn ghost" onClick={() => openAuth('login')}>
            {W.haveAccount}
          </button>
          <div className="fine">{W.fine}</div>
        </div>
        <div className="auth" aria-hidden={!authOpen}>
          <div className="shade" onClick={() => closeAuth()} />
          <div className="sheet" role="dialog" aria-modal="true">
            {authOpen && <AuthSheet mode={authMode} onMode={setAuthMode} googleProblem={googleProblem} />}
          </div>
        </div>
        {showDone && <Done onContinue={onContinue} />}
      </div>
    </div>
  )
}

import { Check, CircleAlert, ExternalLink, Loader2, MessageCircle, Trash2, UserRound } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BRAND } from '@/brand'
import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/button-variants'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Stepper } from '@/components/ui/stepper'
import { Switch } from '@/components/ui/switch'
import { MAX_LINE_QTY, viewCart, type CartSource } from '../../lib/shop/cart'
import { formatPrice, type ShopProduct } from '../../lib/shop/catalogue'
import {
  accountKey,
  markPaymentSent,
  paymentLinkFresh,
  paymentSentFor,
  arriveByDate,
  cleanPromoCode,
  emptyCheckoutForm,
  firstInvalidField,
  forgetSavedCustomer,
  loadSavedCustomer,
  paidOnStorePage,
  paymentMethodsFor,
  placeOrder,
  quoteCart,
  quoteOrder,
  saveCustomer,
  savePlacedOrder,
  type CheckoutField,
  type CheckoutForm,
  type OrderDiscount,
  type OrderTotals,
  type PlacedOrder,
  type PromoAnswer,
  type QuoteAnswer,
  type QuoteRefusal,
} from '../../lib/shop/checkout'
import { paidUsd, useOrderPaid } from '../../lib/shop/useOrderPaid'
import { useStoreAccount, type StoreAccount } from '../../lib/store/account'
import { canSpendPoints, pointsEarnedFor } from '../../lib/store/loyaltyView'
import { redeemFor, rewardPointsFor, spendEstimate, type SpendChoice } from '../../lib/store/spend'
import { currentReferral } from '../../lib/store/referral'
import { refreshStoreRewards } from '../../lib/store/storeRewards'
import { cn } from '@/lib/utils'
import { refreshStoreSession, storeAccessToken, STORE_SIGN_IN, useStoreCustomer } from '../../lib/store/session'
import type { Locale } from '../../lib/units'
import { FreshPayLink } from './FreshPayLink'
import { PaymentFrame } from './PaymentFrame'
import { StoreAccountForms, type AccountMode } from './StoreSignIn'

type Step = 'cart' | 'confirm' | 'details' | 'result'

/**
 * Both stores quote an order before it's placed (their `dryRun`: Peptides CR's, and UPD's from 18 December 2026), so
 * the checkout shows the real total, with the deal, volume discount, promo code and rewards, above Place order.
 */
const QUOTES = true
/**
 * Peptides CR's quote also takes the cart alone (its developer, 18 December 2026), so the cart shows its real total,
 * with the deal, where the estimated subtotal was.
 */
const CART_QUOTES = BRAND.id === 'pcr'
/** How long the details must rest before the quote is asked for (typing an address doesn't ask at every key). */
const QUOTE_WAIT_MS = 700

type Quote = { status: 'loading' } | { status: 'refused'; message: string } | { status: 'ready'; totals: OrderTotals; promo?: PromoAnswer } | null

/**
 * The store's quote for the order described by `key` (null: none to ask for), asked a moment after `key` last
 * changed. A quote for an earlier `key` is never shown.
 */
function useOrderQuote(key: string | null, ask: (signal: AbortSignal) => Promise<QuoteAnswer | QuoteRefusal | null>): Quote {
  const [answer, setAnswer] = useState<{ key: string; quote: QuoteAnswer | QuoteRefusal | null } | null>(null)
  const askRef = useRef(ask)
  useEffect(() => {
    askRef.current = ask
  })
  useEffect(() => {
    if (key === null) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void askRef.current(controller.signal).then((quote) => {
        if (!controller.signal.aborted) setAnswer({ key, quote })
      })
    }, QUOTE_WAIT_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key])
  if (key === null) return null
  if (answer?.key !== key) return { status: 'loading' }
  if (!answer.quote) return null
  return 'refused' in answer.quote ? { status: 'refused', message: answer.quote.refused } : { status: 'ready', ...answer.quote }
}

/** Both stores refuse app orders from customers who aren't signed in (guest orders are blocked from the app). */
const SIGN_IN_TO_ORDER = true

/** What went wrong with the last attempt, shown above the button. */
type Problem = { kind: 'refused'; message?: string } | { kind: 'notSent' } | { kind: 'off' } | { kind: 'invalid' } | { kind: 'unauthorized' }

/**
 * The cart, the customer's details and the placed order, in one sheet (guest
 * checkout, Part B phase B1). The order goes to the store through
 * /api/orders; a card is paid on the store's own payment page, opened from the
 * result by the customer's own tap.
 *
 * Two ways in. From the Shop (`variant` 'cart') it starts at the cart. A reorder
 * from Home (`variant` 'reorder') starts at "Confirm reorder" when the phone
 * remembers the customer's details from an earlier order, and at the details
 * form when it doesn't. Details are remembered after every order; the research-use
 * confirmation never is. The sheet keeps its state while mounted, so a parent
 * that reopens it for a new order gives it a new `key`.
 */
export function CheckoutSheet({
  open,
  onOpenChange,
  products,
  locale,
  cart,
  variant = 'cart',
  order,
  onPlaced,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  products: ShopProduct[]
  locale: Locale
  cart: CartSource
  variant?: 'cart' | 'reorder'
  /** The order placed from this sheet, shown on the result step. */
  order: PlacedOrder | null
  onPlaced: (order: PlacedOrder) => void
}) {
  const { t } = useTranslation()
  const view = viewCart(cart.lines, products)
  const [saved, setSaved] = useState(() => loadSavedCustomer(BRAND.id))
  const [step, setStep] = useState<Step>(variant === 'reorder' ? (saved ? 'confirm' : 'details') : 'cart')
  // Signed in with the store account: the order goes with it, and its email starts the form.
  const customer = useStoreCustomer()
  const [accountMode, setAccountMode] = useState<AccountMode>('signin')
  const [form, setForm] = useState<CheckoutForm>(() => {
    const start = { ...emptyCheckoutForm(BRAND.id), ...(saved ?? {}), researchUseAck: false }
    return start.email || !customer ? start : { ...start, email: customer.email }
  })
  // A promo code (UPD): never remembered, checked by the store when the order is placed.
  const [promo, setPromo] = useState('')
  const [promoError, setPromoError] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const sendingRef = useRef(false)
  // Opened again after an order (closed by Done, a swipe, or the close button): a fresh start at the cart, never the
  // last order's result and its Pay now. (A reorder sheet gets a new key each time, so it starts afresh anyway.)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open && step === 'result') {
      setStep('cart')
      setUnconfirmed(false)
    }
  }
  // Spending rewards (the developer's choice, 19 November 2026): a switch for the credit, a switch for the points and
  // a box per fixed reward, all off until turned on. The store uses only what the order needs; `applied` is our
  // estimate of it, and the store's own total is what's charged.
  const account = useStoreAccount()
  const spendable = account?.enabled && view.subtotal?.currency === 'USD' ? account : null
  const [useCredit, setUseCredit] = useState(false)
  const [usePoints, setUsePoints] = useState(false)
  const [chosenRewards, setChosenRewards] = useState<string[]>([])
  const spend = spendEstimate(spendable, view.subtotal?.amount ?? 0, { useCredit, usePoints, rewards: chosenRewards })
  const applied = spend.creditUsd + spend.pointsUsd

  // Signed in: the order goes under the account's email, the only one UPD gives rewards to.
  const effective = customer ? { ...form, email: customer.email } : form
  const invalid = showErrors ? firstInvalidField(effective, BRAND.id) : null

  // The store's own total, asked for once the details are complete (the research box aside) and again when anything
  // that could change the answer does: the products, payment, points and credit, or the customer's details.
  const quoteRedeem = spendable ? redeemFor(spendable, { useCredit, usePoints, rewards: chosenRewards }) : undefined
  // The promo code, once it's a well-formed code (the store checks it; one it refuses shows its message, see promoAnswer).
  const quotePromo = PROMO_ENABLED ? (cleanPromoCode(promo) ?? '') : ''
  const quoteKey =
    QUOTES && (step === 'details' || step === 'confirm') && !(SIGN_IN_TO_ORDER && !customer) && view.lines.length > 0 && !firstInvalidField({ ...effective, researchUseAck: true }, BRAND.id)
      ? JSON.stringify([
          view.lines.map(({ line }) => [line.ref, line.qty]),
          effective.paymentMethod,
          quoteRedeem ?? null,
          quotePromo,
          // The store checks these too, so a refusal about one of them goes once it's fixed.
          [effective.name, effective.phone, effective.email, effective.idNumber].map((v) => v.trim()),
          [effective.line1, effective.line2, effective.city, effective.region, effective.postalCode].map((v) => v.trim()),
          locale,
        ])
      : null
  // On the cart (Peptides CR): the products alone.
  const cartQuoteKey =
    CART_QUOTES && step === 'cart' && customer && view.lines.length > 0 ? JSON.stringify(['cart', view.lines.map(({ line }) => [line.ref, line.qty]), locale]) : null
  const quote = useOrderQuote(quoteKey ?? cartQuoteKey, async (signal) => {
    const lines = view.lines.map(({ line }) => line)
    const accessToken = await storeAccessToken()
    if (!quoteKey) return quoteCart(lines, locale, fetch, accessToken, signal)
    return quoteOrder(
      lines,
      effective,
      locale,
      fetch,
      { ref: currentReferral(), accessToken, ...(quoteRedeem ? { redeem: quoteRedeem } : {}), ...(quotePromo ? { promoCode: quotePromo } : {}) },
      signal,
    )
  })
  const quotedTotal = quote?.status === 'ready' ? formatPrice({ currency: quote.totals.currency, amount: quote.totals.total }, locale) : null
  // The store won't take the order as it is: its message shows straight away, not only after Place order. What went
  // wrong with Place order itself comes first, until the customer changes something.
  const shownProblem: Problem | null = problem ?? (quote?.status === 'refused' ? { kind: 'refused', message: quote.message } : null)
  const choices = JSON.stringify([view.lines.map(({ line }) => [line.ref, line.qty]), useCredit, usePoints, chosenRewards, promo])
  const [problemChoices, setProblemChoices] = useState(choices)
  if (choices !== problemChoices) {
    setProblemChoices(choices)
    setProblem(null)
  }
  // What the store said about the code, under the code box, a moment after it's typed: refused (the store's message;
  // the total shown is then without the code), or not used because the store's deal saves more (Peptides CR's rule).
  const promoAnswer = quote?.status === 'ready' && quotePromo ? quote.promo : undefined
  const promoMessage = promoError
    ? t('checkout.errors.promo')
    : promoAnswer?.status === 'refused'
      ? (promoAnswer.message ?? t('checkout.promoRefused', { store: BRAND.store.name }))
      : undefined
  const promoNote =
    promoAnswer?.status === 'deal-better' ? (promoAnswer.deal ? t('checkout.promoDealBetter', { deal: promoAnswer.deal }) : t('checkout.promoDealBetterUnnamed')) : undefined
  const update = <K extends keyof CheckoutForm>(key: K, value: CheckoutForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setProblem(null)
  }

  async function submit() {
    if (sendingRef.current) return
    setShowErrors(true)
    const bad = firstInvalidField(effective, BRAND.id)
    if (bad) {
      document.getElementById(`checkout-${bad}`)?.focus()
      return
    }
    const promoCode = PROMO_ENABLED ? cleanPromoCode(promo) : ''
    if (promoCode === null) {
      setPromoError(true)
      document.getElementById('checkout-promo')?.focus()
      return
    }
    // The store already refused this code (its message is under the box): no order is sent with it.
    if (promoAnswer?.status === 'refused') {
      document.getElementById('checkout-promo')?.focus()
      return
    }
    sendingRef.current = true
    setSending(true)
    setProblem(null)
    const lines = view.lines.map(({ line }) => line)
    const sent = effective
    const store = spendable !== null
    const extras = {
      promoCode,
      ref: currentReferral(),
      // What the customer chose to spend, for the store to check and use as needed.
      ...(spendable ? { redeem: redeemFor(spendable, { useCredit, usePoints, rewards: chosenRewards }) } : {}),
    }
    let accessToken = await storeAccessToken()
    let result = await placeOrder(lines, sent, locale, fetch, { ...extras, accessToken })
    if (result.kind === 'unauthorized' && accessToken) {
      // UPD refused the token (expired): no order was made. Refresh the session and send once more, as UPD asks.
      accessToken = await refreshStoreSession()
      if (accessToken) result = await placeOrder(lines, sent, locale, fetch, { ...extras, accessToken })
    }
    sendingRef.current = false
    setSending(false)
    if (result.kind === 'placed') {
      const placed: PlacedOrder = {
        orderNumber: result.orderNumber,
        placedAt: new Date().toISOString(),
        paymentMethod: form.paymentMethod,
        paymentUrl: result.paymentUrl,
        ...(result.embedUrl ? { embedUrl: result.embedUrl } : {}),
        ...(result.paymentUrl && !result.paymentTracked ? { untracked: true } : {}),
        totals: result.totals,
        lines,
        ...(accountKey(customer?.email) ? { account: accountKey(customer?.email) } : {}),
      }
      // The store's balance changed (points and credit spent): read it again.
      if (store) void refreshStoreRewards({ force: true, customer })
      setPromo('')
      setUseCredit(false)
      setUsePoints(false)
      setChosenRewards([])
      // Peptides CR's links run out (card 30 minutes, SINPE or bank 7 days) and its developer asked that they aren't
      // kept: the phone keeps the order without it, and a fresh one is asked for whenever the order is opened again.
      // The link that just came back is still used straight away (`placed`, kept in memory).
      savePlacedOrder(BRAND.id === 'pcr' ? { ...placed, paymentUrl: undefined } : placed)
      saveCustomer(sent)
      setSaved(loadSavedCustomer(BRAND.id))
      cart.clear()
      onPlaced(placed)
      setStep('result')
      return
    }
    if (result.kind === 'unconfirmed') {
      // The order may exist: no retry button, and the cart stays as it was.
      setUnconfirmed(true)
      setStep('result')
      return
    }
    // A refusal can be the store saying the balance moved since it was read (PCR's redeem_changed): read it again.
    if (result.kind === 'refused' && store) void refreshStoreRewards({ force: true, customer })
    setProblem(result.kind === 'refused' ? { kind: 'refused', message: result.message } : { kind: result.kind })
  }

  // Both stores take app orders from signed-in customers only: before the details, the customer signs in (or
  // creates an account) right here.
  const signInFirst = SIGN_IN_TO_ORDER && !customer && (step === 'confirm' || step === 'details')

  const title = signInFirst
    ? t('checkout.signInTitle')
    : step === 'cart'
      ? t('checkout.cartTitle')
      : step === 'confirm'
        ? t('checkout.confirmTitle')
        : step === 'details'
          ? t('checkout.detailsTitle')
          : t('checkout.resultTitle')

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (sending) return
        onOpenChange(next)
      }}
    >
      <SheetContent>
        <SheetHeader className="pr-14">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className={step === 'details' || signInFirst ? undefined : 'sr-only'}>
            {signInFirst
              ? t('checkout.signInSubtitle', { store: BRAND.store.name })
              : step === 'details'
                ? t('checkout.detailsSubtitle', { store: BRAND.store.name })
                : title}
          </SheetDescription>
        </SheetHeader>

        {signInFirst && (
          <SheetBody>
            {STORE_SIGN_IN ? (
              <StoreAccountForms mode={accountMode} onMode={setAccountMode} onSignedIn={() => setAccountMode('signin')} />
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('checkout.signInUnavailable', { store: BRAND.store.name })}</p>
            )}
          </SheetBody>
        )}

        {step === 'cart' && (
          <>
            <SheetBody className="flex flex-col gap-3">
              {view.lines.length === 0 && view.unavailable.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">{t('checkout.empty')}</p>
              )}
              <ul className="flex flex-col divide-y divide-border">
                {view.lines.map(({ line, product }) => (
                  <li key={line.ref} className="flex items-center gap-3 py-3">
                    <Thumb product={product} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">{product.name}</span>
                      {product.price && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {t('checkout.each', { price: formatPrice(product.price, locale) })}
                        </span>
                      )}
                    </div>
                    <Stepper
                      value={line.qty}
                      min={0}
                      max={Math.min(MAX_LINE_QTY, product.stock && product.stock > 0 ? product.stock : MAX_LINE_QTY)}
                      onChange={(qty) => cart.setQuantity(line.ref, qty)}
                      decrementLabel={t('checkout.fewer', { product: product.name })}
                      incrementLabel={t('checkout.more', { product: product.name })}
                    />
                  </li>
                ))}
                {view.unavailable.map(({ line, product }) => (
                  <li key={line.ref} className="flex items-center gap-3 py-3">
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="line-clamp-2 text-sm font-semibold leading-snug text-muted-foreground">
                        {product?.name ?? t('checkout.goneProduct')}
                      </span>
                      <span className="text-xs text-muted-foreground">{t('checkout.unavailable')}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => cart.setQuantity(line.ref, 0)}
                      aria-label={t('checkout.remove', { product: product?.name ?? t('checkout.goneProduct') })}
                      className="flex size-11 items-center justify-center rounded-xl text-muted-foreground outline-none active:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
              {quote?.status === 'ready' ? (
                <TotalsList totals={quote.totals} locale={locale} />
              ) : (
                view.subtotal && (
                  <div className="flex items-baseline justify-between border-t border-border pt-3">
                    <span className="text-sm text-muted-foreground">{t('checkout.estimatedSubtotal')}</span>
                    <span className="font-display text-lg font-bold tabular-nums text-foreground">{formatPrice(view.subtotal, locale)}</span>
                  </div>
                )
              )}
              {quote?.status === 'loading' && <QuoteLoading />}
              {view.lines.length > 0 && <p className="text-xs leading-relaxed text-muted-foreground">{t('checkout.storePrices', { store: BRAND.store.name })}</p>}
            </SheetBody>
            <Footer>
              <ProblemNote problem={quote?.status === 'refused' ? { kind: 'refused', message: quote.message } : null} />
              <Button fullWidth disabled={view.lines.length === 0} onClick={() => setStep('details')}>
                {t('checkout.continue')}
              </Button>
            </Footer>
          </>
        )}

        {step === 'confirm' && !signInFirst &&
          (sending ? (
            <SheetBody className="flex min-h-72 flex-col items-center justify-center gap-4">
              <Loader2 aria-hidden className="size-10 animate-spin text-primary" />
              <p role="status" className="text-sm text-muted-foreground">
                {t('checkout.placing')}
              </p>
            </SheetBody>
          ) : (
            <>
              <SheetBody className="flex flex-col gap-4">
                <ul className="flex flex-col text-sm">
                  {view.lines.map(({ line, product }) => (
                    <li key={line.ref} className="flex items-baseline justify-between gap-3 py-1.5">
                      <span className="min-w-0 text-foreground">
                        {product.name} × {line.qty}
                      </span>
                      {product.price && (
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">
                          {formatPrice({ currency: product.price.currency, amount: Math.round(product.price.amount * line.qty * 100) / 100 }, locale)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {view.unavailable.length > 0 && <p className="text-xs text-muted-foreground">{t('checkout.someUnavailable', { count: view.unavailable.length })}</p>}
                {quote?.status === 'ready' ? (
                  <TotalsList totals={quote.totals} locale={locale} />
                ) : (
                  <>
                    {applied > 0 && view.subtotal && (
                      <div className="flex items-baseline justify-between gap-3 text-sm text-positive">
                        <span>{t('checkout.balanceApplied')}</span>
                        <span className="font-semibold tabular-nums">−{formatPrice({ currency: view.subtotal.currency, amount: applied }, locale)}</span>
                      </div>
                    )}
                    {view.subtotal && (
                      <div className="flex items-baseline justify-between border-t border-border pt-3">
                        <span className="font-display font-bold text-foreground">{t('checkout.estimatedTotal')}</span>
                        <span className="font-display text-[1.375rem] font-bold tabular-nums text-foreground">{formatPrice(estimate(view.subtotal, applied), locale)}</span>
                      </div>
                    )}
                    {quote?.status === 'loading' && <QuoteLoading />}
                  </>
                )}
                <p className="text-xs leading-relaxed text-muted-foreground">{t('checkout.storePrices', { store: BRAND.store.name })}</p>
                {customer && <SignedInNote email={customer.email} />}
                {PROMO_ENABLED && (
                  <PromoField
                    value={promo}
                    error={promoMessage}
                    note={promoNote}
                    onChange={(value) => {
                      setPromo(value)
                      setPromoError(false)
                      setProblem(null)
                    }}
                  />
                )}
                {spendable && (
                  <SpendRows
                    account={spendable}
                    choice={{ useCredit, usePoints, rewards: chosenRewards }}
                    onCredit={setUseCredit}
                    onPoints={setUsePoints}
                    onRewards={setChosenRewards}
                    locale={locale}
                  />
                )}

                <div className="grid grid-cols-2 gap-2 text-[13px]">
                  <div className="min-w-0 rounded-xl bg-secondary px-3 py-2.5">
                    <div className="text-muted-foreground">{t('checkout.shipTo')}</div>
                    <div className="line-clamp-2 font-semibold leading-snug text-foreground">{[form.line1, form.city].filter(Boolean).join(', ')}</div>
                  </div>
                  <div className="min-w-0 rounded-xl bg-secondary px-3 py-2.5">
                    {BRAND.shippingDays !== undefined ? (
                      <>
                        <div className="text-muted-foreground">{t('checkout.arrives')}</div>
                        <div className="line-clamp-2 font-semibold leading-snug text-foreground">
                          {t('checkout.arrivesBy', {
                            date: new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(
                              arriveByDate(new Date(), BRAND.shippingDays),
                            ),
                          })}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-muted-foreground">{t('checkout.payWith')}</div>
                        <div className="line-clamp-2 font-semibold leading-snug text-foreground">{t(`checkout.method.${form.paymentMethod}`)}</div>
                      </>
                    )}
                  </div>
                </div>

                <label className="flex min-h-11 shrink-0 items-start gap-3 rounded-xl bg-secondary p-3">
                  <input
                    id="checkout-researchUseAck"
                    type="checkbox"
                    checked={form.researchUseAck}
                    onChange={(e) => update('researchUseAck', e.target.checked)}
                    aria-invalid={invalid === 'researchUseAck' || undefined}
                    aria-describedby={invalid === 'researchUseAck' ? 'checkout-researchUseAck-error' : undefined}
                    className="mt-0.5 size-5 shrink-0 accent-primary"
                  />
                  <span className="text-sm leading-snug text-foreground">{t('checkout.researchAck')}</span>
                </label>
                {invalid === 'researchUseAck' && (
                  <p id="checkout-researchUseAck-error" className="-mt-2 text-sm text-destructive">
                    {t('checkout.errors.researchAck')}
                  </p>
                )}
                <ConsentBoxes form={form} update={update} />
              </SheetBody>
              <Footer>
                <ProblemNote problem={shownProblem} />
                <Button fullWidth disabled={view.lines.length === 0} onClick={() => void submit()}>
                  {quotedTotal
                    ? t('checkout.placeOrderPrice', { price: quotedTotal })
                    : view.subtotal
                      ? t('checkout.placeOrderPrice', { price: formatPrice(estimate(view.subtotal, applied), locale) })
                      : t('checkout.placeOrder')}
                </Button>
                <div className="flex flex-wrap justify-center gap-x-2">
                  <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                    {t('checkout.editOrder')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setStep('details')}>
                    {t('checkout.changeDetails')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      forgetSavedCustomer()
                      setSaved(null)
                      setForm(emptyCheckoutForm(BRAND.id))
                      setStep('details')
                    }}
                  >
                    {t('checkout.forgetDetails')}
                  </Button>
                </div>
              </Footer>
            </>
          ))}

        {step === 'details' && !signInFirst && (
          <>
            <SheetBody className="flex flex-col gap-4">
              {customer && <SignedInNote email={customer.email} />}
              <Field id="name" label={t('checkout.name')} error={invalid === 'name' ? t('checkout.errors.name') : undefined}>
                <Input id="checkout-name" autoComplete="name" value={form.name} maxLength={100} onChange={(e) => update('name', e.target.value)} />
              </Field>
              <Field
                id="phone"
                label={t('checkout.phone')}
                hint={BRAND.id === 'pcr' ? t('checkout.phoneHintIntl') : undefined}
                error={invalid === 'phone' ? t(BRAND.id === 'pcr' ? 'checkout.errors.phoneIntl' : 'checkout.errors.phone') : undefined}
              >
                <Input id="checkout-phone" type="tel" autoComplete="tel" inputMode="tel" value={form.phone} maxLength={25} onChange={(e) => update('phone', e.target.value)} />
              </Field>
              <Field
                id="email"
                label={t('checkout.email')}
                hint={customer ? t('checkout.emailLocked', { store: BRAND.store.name }) : t('checkout.emailHint')}
                error={invalid === 'email' ? t('checkout.errors.email') : undefined}
              >
                {/* Signed in: the account's email, fixed, because UPD gives rewards only to orders under it. */}
                <Input
                  id="checkout-email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={customer ? customer.email : form.email}
                  readOnly={customer !== null}
                  aria-readonly={customer !== null || undefined}
                  className={customer ? 'bg-secondary text-muted-foreground' : undefined}
                  maxLength={254}
                  onChange={(e) => update('email', e.target.value)}
                />
              </Field>
              {BRAND.id === 'pcr' && (
                <Field id="idNumber" label={t('checkout.idNumber')} hint={t('checkout.idNumberHint')} error={invalid === 'idNumber' ? t('checkout.errors.idNumber') : undefined}>
                  <Input
                    id="checkout-idNumber"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={form.idNumber}
                    maxLength={30}
                    onChange={(e) => update('idNumber', e.target.value)}
                  />
                </Field>
              )}
              <Field id="line1" label={t('checkout.line1')} error={invalid === 'line1' ? t('checkout.errors.required') : undefined}>
                <Input
                  id="checkout-line1"
                  autoComplete="address-line1"
                  placeholder={BRAND.id === 'pcr' ? t('checkout.line1PlaceholderCr') : undefined}
                  value={form.line1}
                  maxLength={200}
                  onChange={(e) => update('line1', e.target.value)}
                />
              </Field>
              <Field id="line2" label={t('checkout.line2')}>
                <Input id="checkout-line2" autoComplete="address-line2" value={form.line2} maxLength={200} onChange={(e) => update('line2', e.target.value)} />
              </Field>
              <Field id="city" label={t('checkout.city')} error={invalid === 'city' ? t('checkout.errors.required') : undefined}>
                <Input id="checkout-city" autoComplete="address-level2" value={form.city} maxLength={100} onChange={(e) => update('city', e.target.value)} />
              </Field>
              {BRAND.id === 'upd' ? (
                <div className="grid grid-cols-2 gap-3">
                  <Field id="region" label={t('checkout.state')} error={invalid === 'region' ? t('checkout.errors.state') : undefined}>
                    <Input
                      id="checkout-region"
                      autoComplete="address-level1"
                      autoCapitalize="characters"
                      value={form.region}
                      maxLength={2}
                      onChange={(e) => update('region', e.target.value.toUpperCase())}
                    />
                  </Field>
                  <Field id="postalCode" label={t('checkout.zip')} error={invalid === 'postalCode' ? t('checkout.errors.zip') : undefined}>
                    <Input
                      id="checkout-postalCode"
                      autoComplete="postal-code"
                      inputMode="numeric"
                      value={form.postalCode}
                      maxLength={10}
                      onChange={(e) => update('postalCode', e.target.value)}
                    />
                  </Field>
                </div>
              ) : (
                <Field id="region" label={t('checkout.province')}>
                  <Input id="checkout-region" autoComplete="address-level1" value={form.region} maxLength={60} onChange={(e) => update('region', e.target.value)} />
                </Field>
              )}

              {paymentMethodsFor(BRAND.id).length > 1 && (
                <div className="flex flex-col gap-2">
                  <span className="font-display text-sm font-semibold text-foreground">{t('checkout.payWith')}</span>
                  <Segmented
                    ariaLabel={t('checkout.payWith')}
                    value={form.paymentMethod}
                    onChange={(value) => update('paymentMethod', value)}
                    options={paymentMethodsFor(BRAND.id).map((m) => ({ value: m, label: t(`checkout.method.${m}`) }))}
                    // Four (PCR) in two rows, so "Transferencia" fits a 320px phone.
                    className={paymentMethodsFor(BRAND.id).length > 3 ? 'grid grid-cols-2' : undefined}
                  />
                </div>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                {form.paymentMethod === 'card'
                  ? t('checkout.cardNote', { store: BRAND.store.name })
                  : form.paymentMethod === 'whatsapp'
                    ? t('checkout.whatsappNote')
                    : t('checkout.bankNote', { store: BRAND.store.name })}
              </p>

              <label className="flex min-h-11 shrink-0 items-start gap-3 rounded-xl bg-secondary p-3">
                <input
                  id="checkout-researchUseAck"
                  type="checkbox"
                  checked={form.researchUseAck}
                  onChange={(e) => update('researchUseAck', e.target.checked)}
                  aria-invalid={invalid === 'researchUseAck' || undefined}
                  aria-describedby={invalid === 'researchUseAck' ? 'checkout-researchUseAck-error' : undefined}
                  className="mt-0.5 size-5 shrink-0 accent-primary"
                />
                <span className="text-sm leading-snug text-foreground">{t('checkout.researchAck')}</span>
              </label>
              {invalid === 'researchUseAck' && (
                <p id="checkout-researchUseAck-error" className="-mt-2 text-sm text-destructive">
                  {t('checkout.errors.researchAck')}
                </p>
              )}
              <ConsentBoxes form={form} update={update} />
              {PROMO_ENABLED && (
                <PromoField
                  value={promo}
                  error={promoMessage}
                  note={promoNote}
                  onChange={(value) => {
                    setPromo(value)
                    setPromoError(false)
                    setProblem(null)
                  }}
                />
              )}
              {spendable && (
                <SpendRows
                  account={spendable}
                  choice={{ useCredit, usePoints, rewards: chosenRewards }}
                  onCredit={setUseCredit}
                  onPoints={setUsePoints}
                  onRewards={setChosenRewards}
                  locale={locale}
                />
              )}
              {quote?.status === 'ready' && <TotalsList totals={quote.totals} locale={locale} />}
              {quote?.status === 'loading' && <QuoteLoading />}
            </SheetBody>
            <Footer>
              <ProblemNote problem={shownProblem} />
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={sending}
                  onClick={() => (variant === 'reorder' ? (saved ? setStep('confirm') : onOpenChange(false)) : setStep('cart'))}
                >
                  {t('checkout.back')}
                </Button>
                <Button fullWidth disabled={sending || view.lines.length === 0} onClick={() => void submit()}>
                  {sending && <Loader2 className="animate-spin" />}
                  {sending ? t('checkout.placing') : quotedTotal ? t('checkout.placeOrderPrice', { price: quotedTotal }) : t('checkout.placeOrder')}
                </Button>
              </div>
            </Footer>
          </>
        )}

        {step === 'result' && (unconfirmed ? <Unconfirmed /> : order ? <OrderResult order={order} locale={locale} onDone={() => onOpenChange(false)} /> : null)}
      </SheetContent>
    </Sheet>
  )
}

/** The shelf-price estimate after the points and credit applied; the store's own total is what's charged. */
function estimate(subtotal: { currency: OrderTotals['currency']; amount: number }, applied: number) {
  return { currency: subtotal.currency, amount: Math.max(0, Math.round((subtotal.amount - applied) * 100) / 100) }
}

/**
 * Spending at checkout (the developer's choice, 19 November 2026): a switch for the credit, a switch for the
 * points, and a box for each fixed reward the points can pay for. The store uses only what the order needs.
 */
function SpendRows({
  account,
  choice,
  onCredit,
  onPoints,
  onRewards,
  locale,
}: {
  account: StoreAccount
  choice: SpendChoice
  onCredit: (on: boolean) => void
  onPoints: (on: boolean) => void
  onRewards: (ids: string[]) => void
  locale: Locale
}) {
  const { t } = useTranslation()
  const usd = (amount: number) => formatPrice({ currency: 'USD', amount }, locale)
  const pointsOk = canSpendPoints(account)
  if (account.creditUsd <= 0 && account.points <= 0) return null
  const ticked = rewardPointsFor(account, choice.rewards)
  return (
    <fieldset className="flex shrink-0 flex-col gap-3 rounded-xl border border-border/60 bg-card p-3">
      <legend className="sr-only">{t('checkout.spendLegend')}</legend>
      {account.creditUsd > 0 && (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="checkout-use-credit" className="min-w-0 text-sm leading-snug text-foreground">
            <span className="block font-semibold">{t('checkout.useCredit')}</span>
            <span className="block text-xs text-muted-foreground">{t('checkout.creditAvailable', { amount: usd(account.creditUsd) })}</span>
          </label>
          <Switch id="checkout-use-credit" checked={choice.useCredit} onCheckedChange={onCredit} />
        </div>
      )}
      {account.points > 0 && (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="checkout-use-points" className="min-w-0 text-sm leading-snug text-foreground">
            <span className="block font-semibold">{t('checkout.usePoints')}</span>
            <span className="block text-xs text-muted-foreground">
              {pointsOk
                ? t('checkout.pointsAvailable', { count: account.points, points: account.points.toLocaleString(locale), amount: usd(account.pointsValueUsd) })
                : t('checkout.pointsFrom', { minimum: account.rules.minimumRedeem.toLocaleString(locale) })}
            </span>
          </label>
          <Switch id="checkout-use-points" checked={choice.usePoints && pointsOk} disabled={!pointsOk} onCheckedChange={onPoints} />
        </div>
      )}
      {account.rewards.map((reward) => {
        const on = choice.rewards.includes(reward.id)
        const affordable = on || (reward.available !== false && ticked + reward.points <= account.points)
        return (
          <label key={reward.id} className={cn('flex min-h-11 shrink-0 items-center gap-3', !affordable && 'opacity-60')}>
            <input
              type="checkbox"
              checked={on}
              disabled={!affordable}
              onChange={(e) => onRewards(e.target.checked ? [...choice.rewards, reward.id] : choice.rewards.filter((id) => id !== reward.id))}
              className="size-5 shrink-0 accent-primary"
            />
            <span className="min-w-0 text-sm leading-snug text-foreground">
              {t(`rewards.fixed.${reward.id}`, { defaultValue: reward.name ?? reward.id })}
              <span className="block text-xs text-muted-foreground">
                {reward.available === false ? t('rewards.fixedUnavailable') : t('rewards.fixedCost', { count: reward.points, points: reward.points.toLocaleString(locale) })}
              </span>
            </span>
          </label>
        )
      })}
      <p className="text-xs leading-snug text-muted-foreground">{t('checkout.spendNote', { store: BRAND.store.name })}</p>
    </fieldset>
  )
}

/** The promo code box: both stores take one (UPD's `promoCode`; Peptides CR's `promo_code` since 18 December 2026). */
const PROMO_ENABLED = true

/** `error`: what's wrong with the code (its form, or the store refused it); `note`: why the store didn't use it. */
function PromoField({ value, error, note, onChange }: { value: string; error?: string; note?: string; onChange: (value: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="checkout-promo" className="font-display text-sm font-semibold text-foreground">
        {t('checkout.promo')}
      </label>
      <Input
        id="checkout-promo"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={value}
        maxLength={40}
        placeholder={t('checkout.promoPlaceholder')}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'checkout-promo-error' : 'checkout-promo-hint'}
        onChange={(e) => onChange(e.target.value)}
      />
      {/* The store's answer comes a moment after typing: read out when it does. */}
      <div aria-live="polite">
        {error ? (
          <p id="checkout-promo-error" className="text-sm text-destructive">
            {error}
          </p>
        ) : (
          <p id="checkout-promo-hint" className="text-xs text-muted-foreground">
            {note ?? t('checkout.promoHint', { store: BRAND.store.name })}
          </p>
        )}
      </div>
    </div>
  )
}

/** "Ordering as jane@…: it shows in your USA Peptide Depot account." */
function SignedInNote({ email }: { email: string }) {
  const { t } = useTranslation()
  return (
    <p className="flex items-start gap-2 rounded-xl bg-tint px-3 py-2.5 text-[13px] leading-snug text-foreground">
      <UserRound aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
      <span className="min-w-0 break-words">{t('checkout.signedInAs', { email, store: BRAND.store.name })}</span>
    </p>
  )
}

/**
 * The contact permissions the store's order takes, unticked unless the customer
 * ticks them and never remembered: UPD's order takes texts and calls
 * separately. Peptides CR's app order takes none, so it shows no boxes.
 */
function ConsentBoxes({ form, update }: { form: CheckoutForm; update: <K extends keyof CheckoutForm>(key: K, value: CheckoutForm[K]) => void }) {
  const { t } = useTranslation()
  if (BRAND.id === 'pcr') return null
  const boxes: { key: 'smsConsent' | 'callConsent'; label: string }[] = [
    { key: 'smsConsent', label: t('checkout.consentSms', { store: BRAND.store.name }) },
    { key: 'callConsent', label: t('checkout.consentCall', { store: BRAND.store.name }) },
  ]
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="sr-only">{t('checkout.consentLegend')}</legend>
      {boxes.map((box) => (
        <label key={box.key} className="flex min-h-11 shrink-0 items-start gap-3 py-1.5">
          <input
            type="checkbox"
            checked={form[box.key]}
            onChange={(e) => update(box.key, e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span className="text-[13px] leading-snug text-muted-foreground">{box.label}</span>
        </label>
      ))}
    </fieldset>
  )
}

/** Why the order can't go ahead, above the button. */
function ProblemNote({ problem }: { problem: Problem | null }) {
  const { t } = useTranslation()
  if (!problem) return null
  return (
    <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{(problem.kind === 'refused' && problem.message) || t(`checkout.problem.${problem.kind}`)}</span>
    </p>
  )
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="flex shrink-0 flex-col gap-3 border-t border-border/60 px-5 pb-5 pt-3">{children}</div>
}

function Field({ id, label, hint, error, children }: { id: CheckoutField | 'line2'; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2" aria-invalid={error ? true : undefined}>
      <label htmlFor={`checkout-${id}`} className="font-display text-sm font-semibold text-foreground">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`checkout-${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

export function Thumb({ product, className = 'size-12 rounded-lg' }: { product: ShopProduct; className?: string }) {
  const [failed, setFailed] = useState(false)
  const src = product.thumbnailUrl ?? product.imageUrl
  return (
    <div className={`${className} shrink-0 overflow-hidden bg-secondary`}>
      {src && !failed && <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-contain" />}
    </div>
  )
}

function TotalsList({ totals, locale }: { totals: OrderTotals; locale: Locale }) {
  const { t } = useTranslation()
  const row = (label: string, amount: number, strong = false, key?: string) => (
    <div key={key} className="flex items-baseline justify-between">
      <dt className={strong ? 'font-semibold text-foreground' : 'text-muted-foreground'}>{label}</dt>
      <dd className={`tabular-nums ${strong ? 'font-display text-lg font-bold text-foreground' : 'text-foreground'}`}>
        {formatPrice({ currency: totals.currency, amount }, locale)}
      </dd>
    </div>
  )
  return (
    <dl className="flex flex-col gap-1 rounded-xl bg-secondary p-3 text-sm">
      {totals.goods !== undefined && row(t('checkout.goods'), totals.goods)}
      {totals.discounts?.map((d, i) => row(discountLabel(d, t), -d.amount, false, `discount-${i}`))}
      {totals.discount ? row(t('checkout.discount'), -totals.discount) : null}
      {totals.shipping !== undefined && row(t('checkout.shipping'), totals.shipping)}
      {totals.cardFee ? row(t('checkout.cardFee'), totals.cardFee) : null}
      {row(t('checkout.total'), totals.total, true)}
      {totals.rewards && <RewardsAppliedNote applied={totals.rewards} locale={locale} />}
    </dl>
  )
}

/** A store discount's line: the deal by its name ("Deal of the Week"), the volume discount with its percentage. */
function discountLabel(d: OrderDiscount, t: (key: string, options?: Record<string, unknown>) => string): string {
  if (d.kind === 'deal') return d.name ?? t('checkout.dealDiscount')
  if (d.kind === 'volume') return d.percent ? t('checkout.volumeDiscountPercent', { percent: d.percent }) : t('checkout.volumeDiscount')
  if (d.kind === 'promo') return d.name ? t('checkout.promoDiscountCode', { code: d.name }) : t('checkout.promo')
  return t('checkout.discount')
}

/** While the store's quote is on its way. */
function QuoteLoading() {
  const { t } = useTranslation()
  return (
    <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      <Loader2 aria-hidden className="size-3.5 animate-spin" />
      {t('checkout.quoting', { store: BRAND.store.name })}
    </p>
  )
}

/** "Includes 300 points, $25 credit, 5% tier discount, Free delivery": what the store took from the rewards. */
function RewardsAppliedNote({ applied, locale }: { applied: NonNullable<OrderTotals['rewards']>; locale: Locale }) {
  const { t } = useTranslation()
  const parts = [
    applied.pointsUsed ? t('checkout.appliedPoints', { count: applied.pointsUsed, points: applied.pointsUsed.toLocaleString(locale) }) : null,
    applied.creditUsd ? t('checkout.appliedCredit', { amount: formatPrice({ currency: 'USD', amount: applied.creditUsd }, locale) }) : null,
    applied.tierDiscountUsd ? t('checkout.appliedTier', { amount: formatPrice({ currency: 'USD', amount: applied.tierDiscountUsd }, locale) }) : null,
    // Free delivery from the tier is named once here; bought with points it's among the rewards below.
    applied.freeDeliveryBy === 'tier' && !applied.rewards?.includes('free_delivery') ? t('checkout.appliedFreeDeliveryTier') : null,
    ...(applied.rewards ?? []).map((id) => t(`rewards.fixed.${id}`, { defaultValue: id })),
  ].filter((p): p is string => p !== null)
  if (parts.length === 0) return null
  return <p className="pt-1 text-xs text-muted-foreground">{t('checkout.appliedRewards', { list: parts.join(', ') })}</p>
}

/**
 * The placed order, as the approved design's "Order placed": a big check, the
 * order number and when it should arrive, then what happens next (pay on the
 * store's page, or wait for the store's WhatsApp message) and Done.
 */
export function OrderResult({ order, locale, onDone }: { order: PlacedOrder; locale: Locale; onDone: () => void }) {
  const { t } = useTranslation()
  const paid = useOrderPaid(order)
  const account = useStoreAccount()
  // The store earns points when the order is delivered, so this is only what it should earn then.
  const pointsToCome = account?.enabled && paidUsd(order) !== undefined ? pointsEarnedFor(paidUsd(order)!, account) : 0
  // Paid on the store's page: a card, or (PCR) SINPE or a bank transfer. WhatsApp orders are settled by message.
  const payOnPage = paidOnStorePage(order.paymentMethod)
  const bank = order.paymentMethod === 'sinpe' || order.paymentMethod === 'bank_transfer'
  // The in-app payment form, and what it came back with (paid, or cancelled).
  const [paying, setPaying] = useState(false)
  // Read afresh each time the order opens: a payment sent earlier is still being confirmed.
  const [returned, setReturned] = useState<'success' | 'cancel' | null>(() => (order.paymentSent || paymentSentFor(order.orderNumber) ? 'success' : null))
  // A payment can be made from the store's link or ChargX's form shown inside the app (either one is enough).
  const hasPaymentLink = order.paymentUrl !== undefined || order.embedUrl !== undefined
  const needsPayment = payOnPage && hasPaymentLink && !paid
  // The payment form said it went through: confirming it now, so no "Pay now" (nor "Pay now to confirm it").
  const sent = needsPayment && returned === 'success'
  // A link the store said has expired (UPD live: 30 minutes) isn't offered; the customer is told to contact the store.
  const linkFresh = paymentLinkFresh(order, BRAND.id, import.meta.env.VITE_APP_ENV)
  // The store's total is 0 only when its rewards covered the whole order (it then asks for no payment).
  const nothingToPay = order.totals?.total === 0
  // Peptides CR: without the link that just came back with the order, ask PCR for a fresh one (its links aren't kept).
  const askPcr = BRAND.id === 'pcr' && payOnPage && !paid && !nothingToPay && returned !== 'success' && !(hasPaymentLink && linkFresh)
  const expired = needsPayment && !sent && !linkFresh && !askPcr
  const offerPay = needsPayment && !sent && linkFresh
  // Waiting for the payment only where this site hears of it (a card, with its webhook set up).
  const waiting = needsPayment && order.paymentMethod === 'card' && !order.untracked && !expired && !askPcr
  const arrives =
    BRAND.shippingDays !== undefined
      ? new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(arriveByDate(new Date(order.placedAt), BRAND.shippingDays))
      : null
  return (
    <>
      <SheetBody className="flex flex-col gap-4">
        <div className="flex flex-col items-center pt-1 text-center">
          <span aria-hidden className="flex size-[4.75rem] items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-9" strokeWidth={3} />
          </span>
          <p className="mt-3.5 font-display text-[1.375rem] font-bold text-foreground">{t('checkout.orderPlaced')}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {arrives ? t('checkout.orderLine', { number: order.orderNumber, date: arrives }) : order.orderNumber}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t('checkout.keepNumber')}</p>
        </div>
        {order.totals && <TotalsList totals={order.totals} locale={locale} />}
        <p aria-live="polite" className="text-sm leading-relaxed text-foreground empty:hidden">
          {nothingToPay
            ? t('checkout.nothingToPay', { store: BRAND.store.name })
            : askPcr
            ? null
            : !payOnPage
            ? t('checkout.whatsappNext')
            : paid
              ? t('checkout.paid', { store: BRAND.store.name })
              : sent
                ? // Waiting: the spinner line below says "Payment sent. Confirming it…"; else the store emails.
                  waiting
                  ? null
                  : t('checkout.paymentSent', { store: BRAND.store.name })
              : expired
                ? t('checkout.linkExpired', { store: BRAND.store.name })
              : hasPaymentLink
                ? t(bank ? 'checkout.bankNext' : 'checkout.payNext', { store: BRAND.store.name })
                : t('checkout.noPaymentLink', { store: BRAND.store.name })}
        </p>
        {askPcr && <FreshPayLink orderNumber={order.orderNumber} method={order.paymentMethod} />}
        {pointsToCome > 0 && (
          <p className="rounded-xl bg-tint px-3.5 py-2.5 text-sm text-foreground">{t('checkout.pointsOnDelivery', { count: pointsToCome })}</p>
        )}
        {waiting && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {returned === 'success' ? t('checkout.confirmingPayment') : t('checkout.waitingForPayment')}
          </p>
        )}
        {needsPayment && returned === 'cancel' && <p className="text-sm text-muted-foreground">{t('checkout.paymentCancelled')}</p>}
      </SheetBody>
      <Footer>
        {offerPay &&
          (order.embedUrl ? (
            <Button fullWidth onClick={() => setPaying(true)}>
              {t('checkout.payNow')}
            </Button>
          ) : (
            <a href={order.paymentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ fullWidth: true })}>
              <ExternalLink />
              {t('checkout.payNow')}
            </a>
          ))}
        <Button fullWidth variant={offerPay ? 'ghost' : 'primary'} onClick={onDone}>
          {t('checkout.done')}
        </Button>
      </Footer>
      {order.embedUrl && (
        <PaymentFrame
          open={paying}
          url={order.embedUrl}
          fallbackUrl={order.paymentUrl ?? order.embedUrl}
          orderNumber={order.orderNumber}
          onOpenChange={setPaying}
          onReturn={(result) => {
            setPaying(false)
            setReturned(result)
            if (result === 'success') markPaymentSent(order.orderNumber)
          }}
        />
      )}
    </>
  )
}

/** The store couldn't be heard from: the order may exist, so no retry, and a way to ask. */
function Unconfirmed() {
  const { t } = useTranslation()
  const whatsapp = BRAND.contact.whatsapp
  return (
    <>
      <SheetBody className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <CircleAlert className="mt-0.5 size-6 shrink-0 text-brand-warn" />
          <p className="font-display text-lg font-semibold text-foreground">{t('checkout.unconfirmedTitle')}</p>
        </div>
        <p className="text-sm leading-relaxed text-foreground">{t('checkout.unconfirmedBody', { store: BRAND.store.name })}</p>
      </SheetBody>
      {whatsapp && (
        <Footer>
          <a
            href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(t('checkout.unconfirmedWhatsapp'))}`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'secondary', fullWidth: true })}
          >
            <MessageCircle />
            {t('checkout.askStore')}
          </a>
        </Footer>
      )}
    </>
  )
}

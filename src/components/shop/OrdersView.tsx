import { ChevronRight, ExternalLink, Loader2, Package } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BRAND } from '@/brand'
import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/button-variants'
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { EmptyState } from '../EmptyState'
import { FreshPayLink } from './FreshPayLink'
import { PaymentFrame } from './PaymentFrame'
import { formatPrice } from '../../lib/shop/catalogue'
import { loadOrderHistoryFor, markPaymentSent, paidOnStorePage, paymentLinkFresh, paymentSentFor, type PlacedOrder } from '../../lib/shop/checkout'
import { useStoreOrders, type StoreOrder } from '../../lib/shop/storeOrders'
import { useStoreCustomer } from '../../lib/store/session'
import type { Locale } from '../../lib/units'

/** The store's statuses the app has words for (UPD's admin list, November 2026); any other is shown as sent. */
const KNOWN_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded']

/**
 * A store order still waiting for payment ("pending") that was placed from this phone: the order as the phone kept
 * it, with the payment link the store gave then. Only the store's status says it's unpaid; the phone's copy says
 * where to pay. Orders placed on the website or another phone have no link here.
 */
function payableOrder(order: StoreOrder, local: PlacedOrder[]): PlacedOrder | undefined {
  if (BRAND.id === 'pcr' || order.status !== 'pending') return undefined
  const mine = local.find((o) => o.orderNumber === order.orderNumber)
  if (!mine || mine.paid || !paidOnStorePage(mine.paymentMethod)) return undefined
  return mine.paymentUrl !== undefined || mine.embedUrl !== undefined ? mine : undefined
}

/** Statuses after which nothing is left to pay; PCR's own words for what its order statuses are aren't known. */
const SETTLED = ['paid', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded']

/**
 * Peptides CR: any of the customer's orders not yet settled, except WhatsApp ones, asks PCR for a fresh payment link
 * as its details open (PCR's /api/orders/pay; website orders too, since it works for all of the customer's own
 * orders). PCR answers already_paid when there's nothing to pay, and the sheet then shows nothing.
 */
function pcrMayPay(order: StoreOrder): boolean {
  return BRAND.id === 'pcr' && order.status !== undefined && !SETTLED.includes(order.status) && order.paymentMethod !== 'whatsapp'
}

/**
 * The Shop's Orders view: the customer's past orders, newest first. The store's own list when the app can read it
 * (from the store's Supabase with the customer's session: website orders too, with real statuses and tracking; see
 * src/lib/shop/storeOrders.ts), else the orders placed in the app on this phone. A phone order opens
 * the same "Order placed" sheet as after checkout (pay, or its status); a store order opens its details.
 *
 * `version` changes when an order is placed, so a new one shows straight away.
 */
export function OrdersView({ locale, version, onOpenOrder }: { locale: Locale; version: number; onOpenOrder: (order: PlacedOrder) => void }) {
  const { t } = useTranslation()
  const store = useStoreOrders()
  const email = useStoreCustomer()?.email
  // The signed-in customer's own orders from this phone, read again whenever an order is placed (version).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const local = useMemo(() => loadOrderHistoryFor(email), [version, email])
  const [openStore, setOpenStore] = useState<StoreOrder | null>(null)
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso))

  if (store.status === 'loading') {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {t('orders.loading')}
      </p>
    )
  }

  if (store.status === 'ready') {
    if (store.orders.length === 0) return <EmptyState title={t('orders.emptyTitle')} body={t('orders.emptyStoreBody')} />
    return (
      <>
        <ul className="flex flex-col gap-2">
          {store.orders.map((order) => {
            const payable = payableOrder(order, local)
            return (
              <li key={order.orderNumber}>
                <Row
                  title={t('checkout.orderShort', { number: order.orderNumber })}
                  detail={[date(order.date), t('orders.items', { count: order.items.reduce((n, i) => n + i.qty, 0) })].join(' · ')}
                  status={payable ? t('checkout.statusWaiting') : statusLabel(order.status, t)}
                  warn={payable !== undefined || (pcrMayPay(order) && order.status === 'pending')}
                  amount={order.total !== undefined ? formatPrice({ currency: order.currency, amount: order.total }, locale) : undefined}
                  onOpen={() => setOpenStore(order)}
                />
              </li>
            )
          })}
        </ul>
        <StoreOrderSheet order={openStore} payable={openStore ? payableOrder(openStore, local) : undefined} locale={locale} onClose={() => setOpenStore(null)} />
      </>
    )
  }

  if (local.length === 0) return <EmptyState title={t('orders.emptyTitle')} body={t('orders.emptyBody')} />
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {local.map((order) => {
          const waiting = order.paymentMethod === 'card' && order.paymentUrl !== undefined && !order.untracked && !order.paid
          return (
            <li key={order.orderNumber}>
              <Row
                title={t('checkout.orderShort', { number: order.orderNumber })}
                detail={[date(order.placedAt), order.lines ? t('orders.items', { count: order.lines.reduce((n, l) => n + l.qty, 0) }) : null].filter(Boolean).join(' · ')}
                status={
                  order.paid
                    ? t('checkout.statusPaid')
                    : order.paymentMethod === 'whatsapp'
                      ? t('checkout.statusWhatsapp')
                      : waiting
                        ? t('checkout.statusWaiting')
                        : t('checkout.statusPlaced')
                }
                warn={waiting}
                amount={order.totals ? formatPrice({ currency: order.totals.currency, amount: order.totals.total }, locale) : undefined}
                onOpen={() => onOpenOrder(order)}
              />
            </li>
          )
        })}
      </ul>
      <p className="px-1 text-xs leading-relaxed text-muted-foreground">{t('orders.localNote')}</p>
    </div>
  )
}

function statusLabel(status: string | undefined, t: (key: string, options?: Record<string, unknown>) => string): string | undefined {
  if (!status) return undefined
  if (KNOWN_STATUSES.includes(status)) return t(`orders.status.${status}`)
  return status.charAt(0).toUpperCase() + status.slice(1)
}

function Row({ title, detail, status, warn = false, amount, onOpen }: { title: string; detail: string; status?: string; warn?: boolean; amount?: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left shadow-card outline-none active:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Package aria-hidden className="size-5 shrink-0 text-primary" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold text-foreground">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
        {status && <span className={`text-xs ${warn ? 'font-semibold text-brand-warn' : 'text-muted-foreground'}`}>{status}</span>}
      </span>
      {amount && <span className="shrink-0 font-display font-bold tabular-nums text-foreground">{amount}</span>}
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </button>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words font-semibold text-foreground">{value}</dd>
    </div>
  )
}

/**
 * A store order's lines, status, total, tracking number, payment method and delivery address; Pay now while it waits
 * for payment and this phone has its link (see payableOrder).
 */
function StoreOrderSheet({ order, payable, locale, onClose }: { order: StoreOrder | null; payable?: PlacedOrder; locale: Locale; onClose: () => void }) {
  const { t } = useTranslation()
  const money = (amount: number) => formatPrice({ currency: order?.currency ?? 'USD', amount }, locale)
  return (
    <Sheet open={order !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader className="pr-14">
          <SheetTitle>{order ? t('checkout.orderShort', { number: order.orderNumber }) : ''}</SheetTitle>
          <SheetDescription>
            {order ? [new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(order.date)), statusLabel(order.status, t)].filter(Boolean).join(' · ') : ''}
          </SheetDescription>
        </SheetHeader>
        {order && (
          <SheetBody className="flex flex-col gap-3 pb-6">
            <ul className="flex flex-col text-sm">
              {order.items.map((item, i) => (
                <li key={`${item.name}-${i}`} className="flex items-baseline justify-between gap-3 py-1.5">
                  <span className="min-w-0 text-foreground">
                    {item.name} × {item.qty}
                  </span>
                  {item.price !== undefined && <span className="shrink-0 tabular-nums text-foreground">{money(Math.round(item.price * item.qty * 100) / 100)}</span>}
                </li>
              ))}
            </ul>
            {order.total !== undefined && (
              <div className="flex items-baseline justify-between border-t border-border pt-3">
                <span className="font-semibold text-foreground">{t('checkout.total')}</span>
                <span className="font-display text-lg font-bold tabular-nums text-foreground">{money(order.total)}</span>
              </div>
            )}
            <dl className="flex flex-col gap-2 rounded-xl bg-secondary p-3 text-sm empty:hidden">
              {order.trackingNumber && <Detail label={t('orders.tracking')} value={order.trackingNumber} />}
              {order.paymentMethod && (
                <Detail label={t('checkout.payWith')} value={t(`checkout.method.${order.paymentMethod}`, { defaultValue: order.paymentMethod })} />
              )}
              {order.shippingAddress && <Detail label={t('checkout.shipTo')} value={order.shippingAddress} />}
            </dl>
          </SheetBody>
        )}
        {/* A new key per order: what the payment form said belongs to that order only. */}
        {order && payable && <PayPending key={payable.orderNumber} order={payable} />}
        {order && pcrMayPay(order) && (
          <div className="flex shrink-0 flex-col gap-3 border-t border-border/60 px-5 pb-5 pt-3 empty:hidden">
            <FreshPayLink key={order.orderNumber} orderNumber={order.orderNumber} method={order.paymentMethod} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

/**
 * Pay now for an order still waiting for payment: the store's link saved when the order was placed (ChargX's form
 * inside the app when there is one). Not offered once the payment form said it went through, nor when the store said
 * the link has expired (paymentLinkFresh): then the customer is told to contact the store.
 */
function PayPending({ order }: { order: PlacedOrder }) {
  const { t } = useTranslation()
  const [paying, setPaying] = useState(false)
  const [sent, setSent] = useState(() => order.paymentSent === true || paymentSentFor(order.orderNumber))
  const fresh = paymentLinkFresh(order, BRAND.id, import.meta.env.VITE_APP_ENV)
  const bank = order.paymentMethod === 'sinpe' || order.paymentMethod === 'bank_transfer'
  const store = BRAND.store.name
  return (
    <div className="flex shrink-0 flex-col gap-3 border-t border-border/60 px-5 pb-5 pt-3">
      <p aria-live="polite" className="text-sm leading-relaxed text-foreground">
        {sent
          ? t('checkout.paymentSent', { store })
          : fresh
            ? t(bank ? 'checkout.bankNext' : 'checkout.payNext', { store })
            : t('checkout.linkExpired', { store })}
      </p>
      {!sent &&
        fresh &&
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
      {order.embedUrl && (
        <PaymentFrame
          open={paying}
          url={order.embedUrl}
          fallbackUrl={order.paymentUrl ?? order.embedUrl}
          orderNumber={order.orderNumber}
          onOpenChange={setPaying}
          onReturn={(result) => {
            setPaying(false)
            if (result === 'success') {
              markPaymentSent(order.orderNumber)
              setSent(true)
            }
          }}
        />
      )}
    </div>
  )
}

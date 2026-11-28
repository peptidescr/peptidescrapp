import { ChevronRight, Loader2, Package } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { EmptyState } from '../EmptyState'
import { formatPrice } from '../../lib/shop/catalogue'
import { loadOrderHistoryFor, type PlacedOrder } from '../../lib/shop/checkout'
import { useStoreOrders, type StoreOrder } from '../../lib/shop/storeOrders'
import { useStoreCustomer } from '../../lib/store/session'
import type { Locale } from '../../lib/units'

/** The store's statuses the app has words for (UPD's admin list, November 2026); any other is shown as sent. */
const KNOWN_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded']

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
          {store.orders.map((order) => (
            <li key={order.orderNumber}>
              <Row
                title={t('checkout.orderShort', { number: order.orderNumber })}
                detail={[date(order.date), t('orders.items', { count: order.items.reduce((n, i) => n + i.qty, 0) })].join(' · ')}
                status={statusLabel(order.status, t)}
                amount={order.total !== undefined ? formatPrice({ currency: order.currency, amount: order.total }, locale) : undefined}
                onOpen={() => setOpenStore(order)}
              />
            </li>
          ))}
        </ul>
        <StoreOrderSheet order={openStore} locale={locale} onClose={() => setOpenStore(null)} />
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

/** A store order's lines, status, total, tracking number, payment method and delivery address. */
function StoreOrderSheet({ order, locale, onClose }: { order: StoreOrder | null; locale: Locale; onClose: () => void }) {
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
      </SheetContent>
    </Sheet>
  )
}

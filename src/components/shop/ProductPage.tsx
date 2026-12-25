import { ExternalLink, FileCheck2, MessageCircle, ShoppingCart } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { BRAND } from '@/brand'
import { buttonVariants } from '@/components/ui/button-variants'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { Stepper } from '@/components/ui/stepper'
import { addToCart, MAX_LINE_QTY } from '../../lib/shop/cart'
import { descriptionFor, formatPrice, LOW_STOCK, lotsFor, relatedTo, type ShopProduct, type ShopPromotion } from '../../lib/shop/catalogue'
import type { Locale } from '../../lib/units'
import { PriceLine, ProductCard, ProductImage } from './ProductCard'

/**
 * One product's page in the Shop, laid out like the stores' own product pages (asked for by the owner, 24 December
 * 2026): photo, price and stock, how many vials, then what the store says about it. A section the store sends
 * nothing for isn't shown. Every number is the store's.
 */
export function ProductPage({
  product,
  products,
  volumeTiers,
  locale,
  canOrder,
  cartCount,
  onOpenCart,
  onOpenProduct,
}: {
  product: ShopProduct
  products: readonly ShopProduct[]
  volumeTiers: ShopPromotion['volumeTiers']
  locale: Locale
  canOrder: boolean
  cartCount: number
  onOpenCart: () => void
  onOpenProduct: (slug: string) => void
}) {
  const { t } = useTranslation()
  const [qty, setQty] = useState(1)
  const spanish = locale === 'es-CR'
  const description = descriptionFor(product, locale)
  const specs = (spanish ? product.specsEs : undefined) ?? product.specs
  const storage = (spanish ? product.storageEs : undefined) ?? product.storage
  const related = relatedTo(product, products)
  const orderable = canOrder && product.orderRef !== undefined
  const maxQty = Math.min(MAX_LINE_QTY, product.stock && product.stock > 0 ? product.stock : MAX_LINE_QTY)
  const lots = lotsFor(product, volumeTiers)

  function add() {
    if (!product.orderRef) return
    if (addToCart(product.orderRef, qty)) {
      toast.success(t('checkout.added', { count: qty, product: product.name }))
      setQty(1)
    } else {
      toast.error(t('checkout.cartFull'))
    }
  }

  return (
    <article className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <ProductImage product={{ ...product, thumbnailUrl: undefined }} className="mx-auto aspect-square w-full max-w-sm" />

      <header className="flex flex-col gap-2">
        <div>
          <h1 className="font-display text-[1.375rem] font-bold leading-tight text-foreground">{product.name}</h1>
          {product.category && <p className="mt-1 text-sm text-muted-foreground">{product.category}</p>}
        </div>
        <PriceLine product={product} locale={locale} />
        {product.inStock ? (
          <p className="text-sm font-semibold text-positive">
            {product.stock !== undefined && product.stock <= LOW_STOCK ? t('shop.lowStock', { count: product.stock }) : t('shop.inStock')}
          </p>
        ) : (
          <p className="text-sm font-semibold text-muted-foreground">{t('shop.outOfStock')}</p>
        )}
      </header>

      {orderable && product.inStock && (
        <Section title={t('shop.howMany')}>
          {lots.length > 0 && (
            <ul className="grid grid-cols-2 gap-2">
              {lots.map((lot) => (
                <li key={lot.units} className="last:odd:col-span-2">
                  <button
                    type="button"
                    aria-pressed={qty === lot.units}
                    disabled={lot.units > maxQty}
                    onClick={() => setQty(lot.units)}
                    className={`flex h-full w-full flex-col gap-0.5 rounded-2xl border p-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                      qty === lot.units ? 'border-primary bg-accent' : 'border-border bg-card shadow-card'
                    }`}
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className="text-sm font-semibold text-foreground">{t('shop.vials', { count: lot.units })}</span>
                      {lot.percent !== undefined && <span className="text-xs font-semibold text-positive">{t('shop.savePercent', { percent: lot.percent })}</span>}
                    </span>
                    <span className="font-display font-bold tabular-nums text-foreground">{formatPrice(lot.total, locale)}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{t('shop.perVial', { price: formatPrice(lot.each, locale) })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Stepper
            value={qty}
            min={1}
            max={maxQty}
            onChange={setQty}
            decrementLabel={t('checkout.fewer', { product: product.name })}
            incrementLabel={t('checkout.more', { product: product.name })}
            className="self-start"
          />
        </Section>
      )}

      {description && (
        <Section title={t('shop.overview')}>
          <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{description}</p>
        </Section>
      )}

      {specs && (
        <Section title={t('shop.specs')}>
          <dl className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
            {specs.map((spec, i) => (
              <div key={i} className="flex justify-between gap-4 py-2.5 text-sm">
                <dt className="shrink-0 text-muted-foreground">{spec.title}</dt>
                <dd className="min-w-0 break-words text-right font-semibold text-foreground">{spec.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      {storage && (
        <Section title={t('shop.storage')}>
          <p className="text-sm leading-relaxed text-foreground">{storage}</p>
        </Section>
      )}

      {product.coaUrl && (
        <Section title={t('shop.labReport')}>
          <a href={product.coaUrl} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-primary">
            <FileCheck2 className="size-4" />
            {t('shop.coa')}
          </a>
        </Section>
      )}

      <p className="text-xs text-muted-foreground">{t('shop.researchUse')}</p>

      {related.length > 0 && (
        <Section title={t('shop.related')}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {related.map((p) => (
              <li key={p.slug}>
                <ProductCard product={p} locale={locale} onOpen={() => onOpenProduct(p.slug)} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Always in reach, above the tab bar (3.5rem), like the list's cart button. */}
      <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.75rem)] z-10 flex items-center gap-2 rounded-2xl border border-border bg-card p-2 shadow-card">
        <div className="min-w-0 flex-1">
          <MainButton product={product} orderable={orderable} onAdd={add} />
        </div>
        {canOrder && cartCount > 0 && (
          <button
            type="button"
            onClick={onOpenCart}
            aria-label={t('checkout.viewCart', { count: cartCount })}
            className="relative flex size-12 shrink-0 items-center justify-center rounded-xl bg-tint text-primary outline-none active:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ShoppingCart className="size-5" />
            <span aria-hidden className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold tabular-nums text-primary-foreground">
              {cartCount}
            </span>
          </button>
        )}
      </div>
    </article>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>{title}</SectionLabel>
      {children}
    </section>
  )
}

/** Add to cart; or the product on the store's site (or WhatsApp) when the app doesn't take orders for it. */
function MainButton({ product, orderable, onAdd }: { product: ShopProduct; orderable: boolean; onAdd: () => void }) {
  const { t } = useTranslation()
  const whatsapp = BRAND.contact.whatsapp
  if (orderable) {
    return product.inStock ? (
      <Button fullWidth onClick={onAdd}>
        <ShoppingCart />
        {t('checkout.addToCart')}
      </Button>
    ) : (
      <Button fullWidth variant="locked" disabled>
        {t('shop.outOfStock')}
      </Button>
    )
  }
  if (product.url) {
    return (
      <a href={product.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ fullWidth: true })}>
        <ExternalLink />
        {t('shop.viewOnStore', { store: BRAND.store.name })}
      </a>
    )
  }
  if (!whatsapp) return null
  return (
    <a
      href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(t('shop.whatsappText', { product: product.name }))}`}
      target="_blank"
      rel="noopener noreferrer"
      className={buttonVariants({ fullWidth: true })}
    >
      <MessageCircle />
      {t('shop.askWhatsapp')}
    </a>
  )
}

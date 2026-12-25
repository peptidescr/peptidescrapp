import { FlaskConical } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { formatPrice, LOW_STOCK, type ShopProduct } from '../../lib/shop/catalogue'
import type { Locale } from '../../lib/units'

export function ProductImage({ product, className }: { product: ShopProduct; className?: string }) {
  const [failed, setFailed] = useState(false)
  const src = product.thumbnailUrl ?? product.imageUrl
  return (
    <div className={`flex items-center justify-center overflow-hidden rounded-xl bg-secondary ${className ?? ''}`}>
      {src && !failed ? (
        // The store's own link, loaded from there (both stores ask that images aren't copied).
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-contain" />
      ) : (
        <FlaskConical aria-hidden className="size-8 text-muted-foreground" />
      )}
    </div>
  )
}

export function PriceLine({ product, locale }: { product: ShopProduct; locale: Locale }) {
  const { t } = useTranslation()
  if (!product.price) return null
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-display font-bold tabular-nums text-foreground">{formatPrice(product.price, locale)}</span>
      {product.regularPrice && (
        <span className="text-xs text-muted-foreground line-through">
          <span className="sr-only">{t('shop.was')} </span>
          {formatPrice(product.regularPrice, locale)}
        </span>
      )}
      {product.lowPrice && (
        <span className="basis-full text-xs font-semibold tabular-nums text-positive">{t('shop.asLowAs', { price: formatPrice(product.lowPrice, locale) })}</span>
      )}
      {product.altPrice && <span className="basis-full text-xs tabular-nums text-muted-foreground">{formatPrice(product.altPrice, locale)}</span>}
    </p>
  )
}

function StockLine({ product }: { product: ShopProduct }) {
  const { t } = useTranslation()
  if (!product.inStock) return <Badge variant="outline">{t('shop.outOfStock')}</Badge>
  if (product.stock !== undefined && product.stock > 0 && product.stock <= LOW_STOCK) {
    return <span className="text-xs font-semibold text-brand-warn">{t('shop.lowStock', { count: product.stock })}</span>
  }
  return null
}

export function ProductCard({ product, locale, onOpen }: { product: ShopProduct; locale: Locale; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full w-full flex-col gap-2 rounded-2xl border border-border bg-card p-2.5 text-left shadow-card outline-none active:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ProductImage product={product} className={`aspect-square w-full ${product.inStock ? '' : 'opacity-60'}`} />
      <span className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">{product.name}</span>
      <span className="mt-auto flex flex-col gap-1">
        <PriceLine product={product} locale={locale} />
        <StockLine product={product} />
      </span>
    </button>
  )
}

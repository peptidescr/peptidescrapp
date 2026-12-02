import { ExternalLink, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { BRAND } from '@/brand'
import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/button-variants'
import type { PaymentMethod } from '../../lib/shop/checkout'
import { usePayLink } from '../../lib/shop/payLink'

/**
 * Pay now for an unpaid Peptides CR order, with a link asked of PCR as it opens (src/lib/shop/payLink.ts): what to do
 * next and the button, or PCR's own message when it can't be paid (nothing at all when it's already paid).
 */
export function FreshPayLink({ orderNumber, method }: { orderNumber: string; method: PaymentMethod | string | undefined }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'es-CR' ? 'es' : 'en'
  const { state, retry } = usePayLink(orderNumber, lang)
  const store = BRAND.store.name
  if (!state) return null
  if (state.status === 'loading') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {t('checkout.payLinkLoading')}
      </p>
    )
  }
  if (state.status === 'ready') {
    const bank = method === 'sinpe' || method === 'bank_transfer'
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm leading-relaxed text-foreground">{t(bank ? 'checkout.bankNext' : 'checkout.payNext', { store })}</p>
        <a href={state.paymentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ fullWidth: true })}>
          <ExternalLink />
          {t('checkout.payNow')}
        </a>
      </div>
    )
  }
  if (state.status === 'refused') {
    // Already paid: no button and nothing to say (PCR's developer: "hide the button").
    if (state.code === 'already_paid') return null
    return <p className="text-sm leading-relaxed text-foreground">{state.message ?? t('checkout.payLinkRefused', { store })}</p>
  }
  if (state.status === 'signedOut') return <p className="text-sm leading-relaxed text-foreground">{t('checkout.payLinkSignIn', { store })}</p>
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-foreground">{t('checkout.payLinkFailed')}</p>
      <Button fullWidth variant="secondary" onClick={retry}>
        {t('checkout.payLinkRetry')}
      </Button>
    </div>
  )
}

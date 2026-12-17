import { useTranslation } from 'react-i18next'
import { BRAND } from '@/brand'
import { Switch } from '@/components/ui/switch'
import { ACCOUNT_SYNC_AVAILABLE, setAccountSyncOn, useAccountSyncOn } from '@/lib/store/accountSync'

/**
 * "Save my data to my account" (src/lib/store/accountSync.ts): on unless turned off, shown on the sign-in form and in
 * Settings' account card. Hidden on builds that can't save to the account.
 */
export function AccountSyncSwitch() {
  const { t } = useTranslation()
  const on = useAccountSyncOn()
  if (!ACCOUNT_SYNC_AVAILABLE) return null
  return (
    <label className="flex min-h-11 items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-semibold text-foreground">{t('account.sync')}</span>
        <span className="text-xs text-muted-foreground">{t('account.syncHint', { store: BRAND.store.name })}</span>
      </span>
      <Switch id="account-sync" checked={on} onCheckedChange={setAccountSyncOn} />
    </label>
  )
}

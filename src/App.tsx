import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AnimatePresence, motion } from 'motion/react'
import { Loader2 } from 'lucide-react'
import { APP_BAR_HEIGHT, AppBar } from './components/AppBar'
import { BootSplash } from './components/BootSplash'
import { TabBar } from './components/TabBar'
import { Toaster } from './components/ui/sonner'
import { LEGAL_VERSION } from './content/legal'
import { BRAND } from './brand'
import { lazyScreen } from './lib/lazyScreen'
import { maybeCreateDailySnapshot } from './lib/backup'
import { backStack } from './lib/backStack'
import { pageForTarget, takeOpenTarget } from './lib/deepLinks'
import {
  HOME,
  popPage,
  pushPage,
  reachablePage,
  replacePage,
  segmentOf,
  tabOf,
  tabPage,
  trackPage,
  visibleTabs,
  type Page,
  type Tab,
  type TrackSegment,
} from './lib/pages'
import { db, ensureCompoundsSeeded, ensureSettingsRow, SETTINGS_ID, type Settings } from './lib/db'
import { migrateLegacySyringeData } from './lib/migrations'
import { useCustomCompoundsLoaded } from './lib/customCompounds'
import { checkLastOrderPaid } from './lib/shop/useOrderPaid'
import {
  currentStoreCustomer,
  finishGoogleSignIn,
  forgetJustSignedUp,
  justSignedUp,
  startStoreSession,
  STORE_SIGN_IN,
  useStoreCustomer,
} from './lib/store/session'
import { accountSyncSettled, setAccountSyncConsent, startAccountSync } from './lib/store/accountSync'
import { refreshStoreRewards, startStoreRewards } from './lib/store/storeRewards'
import { startStoreCatalogueRefresh, syncStoreCatalogue, useStoreCompoundsLoaded } from './lib/storeCatalogue'
import { DEFAULT_LOCALE, toSupportedLocale } from './i18n'
import { scheduleUpcomingReminders, startReminderLoop } from './lib/notifications'
import { startPushSignUp } from './lib/push'
import { THEME_SWITCHING_ENABLED } from './lib/theme'
import { useTheme } from './lib/useTheme'
import { updateSettings, useSettings } from './lib/useSettings'
import { HomeScreen } from './screens/HomeScreen'
import { TodayView } from './screens/TodayView'
import { ToolsScreen } from './screens/ToolsScreen'
import { TrackScreen } from './screens/TrackScreen'

/**
 * 'signin': signed out, so the sign-in onboarding (src/components/welcome). 'greeting': the welcome screen after a
 * sign-up. 'syncing': just signed in, the account's data coming down before deciding what's next.
 */
type Gate = 'loading' | 'signin' | 'greeting' | 'syncing' | 'onboarding' | 'legalReaccept' | 'app'

const STORE_ENABLED = BRAND.features.store

/**
 * The whole app is behind the store sign-in (December 2026) wherever the build can sign in. The onboarding is loaded
 * on its own, so its animation library and fonts never weigh on the app.
 */
const SIGN_IN_REQUIRED = STORE_SIGN_IN
const WelcomeOnboarding = lazyScreen(() => import('./components/welcome/WelcomeOnboarding').then((m) => m.default))

/**
 * Every screen but Home and Today (what most visits open) loads on its own, so the app starts sooner. The rest are
 * fetched once the phone is idle, and the service worker keeps them all for offline use.
 */
const CalculatorScreen = lazyScreen(() => import('./screens/CalculatorScreen').then((m) => m.CalculatorScreen))
const ProtocolsScreen = lazyScreen(() => import('./screens/ProtocolsScreen').then((m) => m.ProtocolsScreen))
const HistoryScreen = lazyScreen(() => import('./screens/HistoryScreen').then((m) => m.HistoryScreen))
const ProgressScreen = lazyScreen(() => import('./screens/ProgressScreen').then((m) => m.ProgressScreen))
const ReferScreen = lazyScreen(() => import('./screens/ReferScreen').then((m) => m.ReferScreen))
const RewardsScreen = lazyScreen(() => import('./screens/RewardsScreen').then((m) => m.RewardsScreen))
const SettingsScreen = lazyScreen(() => import('./screens/SettingsScreen').then((m) => m.SettingsScreen))
const ShopScreen = lazyScreen(() => import('./screens/ShopScreen').then((m) => m.ShopScreen))
const OnboardingScreen = lazyScreen(() => import('./screens/OnboardingScreen').then((m) => m.OnboardingScreen))
const LegalGate = lazyScreen(() => import('./screens/OnboardingScreen').then((m) => m.LegalGate))
const TAB_SCREENS = [CalculatorScreen, ProtocolsScreen, HistoryScreen, ProgressScreen, ReferScreen, RewardsScreen, SettingsScreen, ShopScreen]
const PRELOAD_AFTER_MS = 1_500

const BLANK_PAGE = <div className="min-h-dvh bg-background" />

/** After a sign-in, how long to wait for the account's data before going on with the phone's. */
const SYNC_WAIT_MS = 10_000

/**
 * Where the settings send someone: the setup wizard (never finished on this phone), re-accepting changed terms, or
 * the app. Two separate questions used to be conflated into one comparison (`legalAcceptedVersion !== LEGAL_VERSION`,
 * treated as "needs onboarding"): whether onboarding has ever finished, and whether the accepted legal version is
 * current. Bumping LEGAL_VERSION for a wording fix shouldn't re-run the whole wizard for someone who already did it;
 * it should just ask them to re-accept. `onboardingCompletedAt` (set once, by the wizard's own completion) answers the
 * first question; `legalAcceptedVersion` only the second.
 */
function gateFor(settings: Settings): 'onboarding' | 'legalReaccept' | 'app' {
  const alreadyOnboardedBeforeThisFlagExisted = !settings.onboardingCompletedAt && settings.legalAcceptedVersion === LEGAL_VERSION
  if (alreadyOnboardedBeforeThisFlagExisted) {
    // Backfill so this branch is only ever taken once per install.
    void updateSettings({ onboardingCompletedAt: new Date().toISOString() })
    return 'app'
  }
  if (!settings.onboardingCompletedAt) return 'onboarding'
  if (settings.legalAcceptedVersion !== LEGAL_VERSION) return 'legalReaccept'
  return 'app'
}

/**
 * The pages to start on. Normally just Home; a cold start from a tapped
 * notification carries `?open=<target>` (public/shared/sw-notifications.js), and
 * then that page sits on top of Home, so back still goes Home.
 */
function initialPages(): Page[] {
  if (typeof window === 'undefined') return [HOME]
  const target = pageForTarget(takeOpenTarget(window.location.search).target)
  return target ? [HOME, reachablePage(target, STORE_ENABLED)] : [HOME]
}

function App() {
  const { t, i18n } = useTranslation()
  const settings = useSettings()

  // Every page visited, newest last; the last one is what's showing. Back
  // (the app bar's arrow, or the phone's or browser's own back, through
  // backStack) returns to the one before. See src/lib/pages.ts.
  const [pages, setPages] = useState<Page[]>(initialPages)
  const page = pages[pages.length - 1]!
  const tab = tabOf(page)

  // Where each page in the history was scrolled to when it was left, so back
  // returns to the same spot. Indexed like `pages`.
  const scrollMemory = useRef<number[]>([])
  const lastMove = useRef<'push' | 'pop' | null>(null)
  // The segment Track was last left on, so the Track tab returns to it.
  const trackSegment = useRef<TrackSegment>('today')
  const currentSegment = segmentOf(page)
  useEffect(() => {
    if (currentSegment) trackSegment.current = currentSegment
  }, [currentSegment])

  const navigate = useCallback(
    (next: Page, leaving?: (page: Page) => boolean) => {
      scrollMemory.current[pages.length - 1] = window.scrollY
      lastMove.current = 'push'
      setPages((current) => pushPage(current, reachablePage(next, STORE_ENABLED), leaving))
    },
    [pages.length],
  )

  /** Switching segment inside Track swaps the page instead of adding one, so back leaves Track. */
  function selectSegment(segment: TrackSegment) {
    lastMove.current = 'push'
    setPages((current) => replacePage(current, trackPage(segment)))
  }

  const goBack = useCallback((skipping?: (page: Page) => boolean) => {
    lastMove.current = 'pop'
    setPages((current) => popPage(current, skipping))
  }, [])

  const canGoBack = pages.length > 1
  useEffect(() => {
    backStack.setPageBack(canGoBack ? () => goBack() : null)
  }, [canGoBack, goBack])

  // Tapping a notification while the app is already open: the service worker
  // sends a message naming where to go (see src/lib/deepLinks.ts). The cold-start
  // case rides in the URL and is handled by initialPages, which this tidies up.
  useEffect(() => {
    const { remaining } = takeOpenTarget(window.location.search)
    if (remaining !== window.location.search) {
      window.history.replaceState(window.history.state, '', window.location.pathname + remaining + window.location.hash)
    }
    if (!('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'open') return
      const target = pageForTarget(event.data.target)
      if (target) navigate(target)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [navigate])

  // A new page starts at the top; going back restores where that page was
  // left. Its content loads a beat after it mounts, so the restore retries for
  // a few frames until the page is tall enough to scroll that far.
  useLayoutEffect(() => {
    const move = lastMove.current
    lastMove.current = null
    if (move === 'push') window.scrollTo(0, 0)
    if (move !== 'pop') return
    const target = scrollMemory.current[pages.length - 1] ?? 0
    let frames = 0
    let raf = 0
    const tryScroll = () => {
      window.scrollTo(0, target)
      if (Math.abs(window.scrollY - target) > 1 && ++frames < 30) raf = requestAnimationFrame(tryScroll)
    }
    tryScroll()
    return () => cancelAnimationFrame(raf)
  }, [pages])

  /** "Next step: reconstitute" — open the calculator prefilled for a protocol. */
  function openCalculatorFor(protocolId: string, leaving?: (page: Page) => boolean) {
    navigate({ tab: 'tools', tool: 'calculator', protocolId }, leaving)
  }

  /** Tapping a protocol on Home or in History — straight to that protocol's own edit page. */
  function openProtocolEditor(protocolId: string) {
    navigate({ tab: 'track', segment: 'protocols', view: { kind: 'form', protocolId } })
  }

  /**
   * A tab-bar tap. Tapping the tab already showing returns to the top of it, or
   * from a sub-page of the tab (Refer & earn, under Rewards; a product, in the Shop) to the tab itself.
   */
  function goToTab(next: Tab) {
    if (tab === next) {
      if ((page.tab === 'rewards' && page.view) || (page.tab === 'shop' && page.product)) navigate(tabPage(next))
      else window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    navigate(tabPage(next, trackSegment.current))
  }

  // The gate (see gateFor) is deliberately NOT recomputed from `settings` on
  // every render — the wizard writes `legalAcceptedVersion` partway through
  // (the disclaimer step), and a live derivation would flip the gate and
  // unmount the wizard before the remaining steps ran. Computed once from the
  // first settings load (or after a sign-in), then only ever changed by an
  // explicit callback below.
  //
  // Also waits for the user's custom compounds and the last-synced store
  // catalogue to load into memory (src/lib/customCompounds.ts,
  // src/lib/storeCatalogue.ts), so no screen ever renders a compound by its
  // id, or flashes a built-in name before the store's; and, when the app
  // opens from Google's sign-in, for that sign-in to finish.
  const customCompoundsLoaded = useCustomCompoundsLoaded()
  const storeCompoundsLoaded = useStoreCompoundsLoaded()
  const customer = useStoreCustomer()
  const [googleWaiting, setGoogleWaiting] = useState(() => SIGN_IN_REQUIRED && finishGoogleSignIn() !== null)
  const [googleProblem, setGoogleProblem] = useState<string | null>(null)
  const [gate, setGate] = useState<Gate>('loading')
  if (settings && customCompoundsLoaded && storeCompoundsLoaded && !googleWaiting && gate === 'loading') {
    // Signed out: the sign-in onboarding. Back from Google signed in counts as a sign-in (handled below).
    setGate(SIGN_IN_REQUIRED && (!customer || finishGoogleSignIn() !== null) ? 'signin' : gateFor(settings))
  }

  // Back from Google's sign-in: the code is swapped for a session (src/lib/store/session.ts).
  useEffect(() => {
    const pending = SIGN_IN_REQUIRED ? finishGoogleSignIn() : null
    if (!pending) return
    let live = true
    void pending.then((result) => {
      if (!live) return
      if (result === 'failed') setGoogleProblem(t('signIn.googleFailed'))
      else if (result === 'offline') setGoogleProblem(t('signIn.problem.offline'))
      setGoogleWaiting(false)
    })
    return () => {
      live = false
    }
  }, [t])

  // Signing in moves on: the welcome screen after a sign-up, otherwise the account's data first. Signing out (here or
  // elsewhere, such as a changed password) goes back to the sign-in onboarding.
  const [toShop, setToShop] = useState(false)
  if (SIGN_IN_REQUIRED && gate === 'signin' && customer) {
    setGate(justSignedUp() ? 'greeting' : 'syncing')
  } else if (SIGN_IN_REQUIRED && !customer && gate !== 'loading' && gate !== 'signin') {
    setToShop(false)
    setPages([HOME])
    setGate('signin')
  }
  // The welcome screen shows once per sign-up.
  useEffect(() => {
    if (gate === 'greeting') forgetJustSignedUp()
  }, [gate])

  // The other tabs' code, once the first screen has settled, so opening one is instant.
  useEffect(() => {
    if (gate !== 'app') return
    const timer = setTimeout(() => {
      for (const screen of TAB_SCREENS) void screen.preload()
    }, PRELOAD_AFTER_MS)
    return () => clearTimeout(timer)
  }, [gate])

  // Just signed in: wait (a few seconds at most) for the account's data to come down, so a new phone gets the
  // customer's settings and protocols back and skips the setup wizard, then decide from the settings as they are now.
  useEffect(() => {
    if (gate !== 'syncing') return
    let live = true
    void accountSyncSettled(SYNC_WAIT_MS)
      .then(() => db.settings.get(SETTINGS_ID))
      .then((row) => {
        if (!live) return
        const next = row ? gateFor(row) : 'onboarding'
        // From the welcome screen's "Start shopping": the shop, when nothing needs setting up first.
        if (next === 'app' && toShop) setPages([HOME, reachablePage(tabPage('shop'), STORE_ENABLED)])
        setToShop(false)
        setGate(next)
      })
    return () => {
      live = false
    }
  }, [gate, toShop])

  // Runs once per app open: seed the built-in compound catalogue, then
  // refresh the brand's store catalogue over it (after, so the seed can't
  // race the store's renames; see db.ts), and again whenever the app comes
  // back to the foreground (at most hourly — storeCatalogue.ts throttles);
  // create the singleton settings row on first run, ask the platform to
  // persist storage (protects against iOS Safari's 7-day IndexedDB eviction;
  // harmless no-op once installed), take today's snapshot if one hasn't run
  // yet, and best-effort schedule any Chromium Notification Triggers for the
  // next couple of days (silently does nothing where unsupported — see
  // notifications.ts).
  useEffect(() => {
    void migrateLegacySyringeData()
    void ensureCompoundsSeeded().then(() => syncStoreCatalogue())
    void ensureSettingsRow({ locale: DEFAULT_LOCALE, syringeType: 'U-100' })
    if (navigator.storage?.persist) {
      void navigator.storage.persist()
    }
    void maybeCreateDailySnapshot()
    void db.protocols.toArray().then((protocols) => scheduleUpcomingReminders(protocols))
    if (STORE_ENABLED) {
      // A store sign-in kept on this phone is refreshed (src/lib/store/session.ts), and its rewards read
      // (src/lib/store/storeRewards.ts), now and at each sign-in; before the gate opens, since signing in comes first.
      startStoreSession()
      startStoreRewards(currentStoreCustomer())
    }
    return startStoreCatalogueRefresh()
  }, [])

  // While signed in, the phone's tracking data is kept in the store account (src/lib/store/accountSync.ts). Started
  // once the settings have loaded, so it knows whether the current terms (which say so) have been accepted on this
  // phone; until they are, the account's data can come down but nothing goes up.
  const termsAccepted = settings ? settings.legalAcceptedVersion === LEGAL_VERSION : null
  useEffect(() => {
    if (termsAccepted === null || !STORE_ENABLED) return
    setAccountSyncConsent(termsAccepted)
    startAccountSync()
  }, [termsAccepted])

  // Dose reminders: checks on a timer and whenever the app comes back to the
  // foreground, and fires a notification for anything that has just come due.
  // Only runs once the gate is open — during onboarding nobody has a protocol
  // and the permission prompt hasn't been reached yet.
  const appOpen = gate === 'app'
  useEffect(() => {
    if (!appOpen) return
    return startReminderLoop()
  }, [appOpen])

  // A phone that allowed notifications signs up with the push server as soon as the app opens, before the sign-in and
  // the terms: every such phone counts for promotions (src/lib/push.ts).
  useEffect(() => startPushSignUp(), [])

  // A card order paid late, or in another tab, shows as Paid (and earns its points) the next time the app opens or
  // comes back, wherever the order appears; see src/lib/shop/useOrderPaid.ts.
  useEffect(() => {
    if (!appOpen || !STORE_ENABLED) return
    // The rewards are read again each time the app comes back.
    void checkLastOrderPaid()
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      void checkLastOrderPaid()
      void refreshStoreRewards({ customer: currentStoreCustomer() })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [appOpen])

  // toSupportedLocale: a settings row (or an imported backup) can carry a
  // language this build doesn't offer — e.g. 'es-CR' on the English-only
  // brand — so that falls back to the build's default instead.
  // The correction is also saved, not just applied: the service worker reads
  // `settings.locale` directly to word closed-app reminders, and would
  // otherwise keep sending them in the language this build doesn't offer.
  useEffect(() => {
    if (!settings) return
    const locale = toSupportedLocale(settings.locale)
    if (locale !== settings.locale) void updateSettings({ locale })
    if (locale !== i18n.language) {
      void i18n.changeLanguage(locale)
    }
  }, [settings, i18n])

  // 'system' (the default) follows the device; the quick toggle in the app bar
  // flips between light and dark. See src/lib/useTheme.ts.
  const resolvedTheme = useTheme(settings ? (settings.theme ?? 'system') : undefined)
  const toggleTheme = THEME_SWITCHING_ENABLED
    ? () => void updateSettings({ theme: resolvedTheme === 'light' ? 'dark' : 'light' })
    : undefined

  const labels: Record<Tab, string> = {
    home: t('nav.home'),
    track: t('nav.track'),
    shop: t('nav.shop'),
    rewards: t('nav.rewards'),
    tools: t('nav.tools'),
  }

  if (gate === 'loading') {
    return <BootSplash />
  }

  if (gate === 'syncing') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background" role="status" aria-label={t('common.loading')}>
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (gate === 'signin' || gate === 'greeting') {
    return (
      <Suspense fallback={BLANK_PAGE}>
        <WelcomeOnboarding
          mode={gate === 'greeting' ? 'greeting' : 'intro'}
          googleProblem={googleProblem}
          onContinue={() => {
            setToShop(true)
            setGate('syncing')
          }}
        />
      </Suspense>
    )
  }

  if (gate === 'onboarding') {
    return (
      <Suspense fallback={BLANK_PAGE}>
        <OnboardingScreen
          onComplete={(protocolId) => {
            setGate('app')
            if (protocolId) openCalculatorFor(protocolId)
          }}
        />
      </Suspense>
    )
  }

  if (gate === 'legalReaccept') {
    return (
      <Suspense fallback={BLANK_PAGE}>
        <LegalGate onAccept={() => setGate('app')} />
      </Suspense>
    )
  }

  // Home's hero band carries the back arrow, the bell and Settings itself, and
  // Rewards has its own band with the title, so the app bar is everywhere else
  // (Refer & earn included, for its back arrow).
  const showAppBar = page.tab !== 'home' && !(page.tab === 'rewards' && !page.view)
  const backArrow = canGoBack ? () => backStack.back() : undefined

  // What animates between pages: a tab, or a segment inside Track, or the tool open.
  const pageKey =
    page.tab === 'track'
      ? `track:${page.segment}`
      : page.tab === 'tools'
        ? `tools:${page.tool}:${page.protocolId ?? ''}`
        : page.tab === 'rewards'
          ? `rewards:${page.view ?? ''}`
          : page.tab

  return (
    <div
      className="min-h-dvh bg-background pb-[calc(3.5rem+env(safe-area-inset-bottom)+1rem)]"
      style={{ paddingTop: showAppBar ? `calc(env(safe-area-inset-top) + ${APP_BAR_HEIGHT})` : undefined }}
    >
      <Toaster />
      {showAppBar && (
        <AppBar
          onBack={backArrow}
          showActions={page.tab !== 'settings'}
          resolvedTheme={resolvedTheme}
          onToggleTheme={toggleTheme}
          onOpenSettings={() => navigate(tabPage('settings'))}
        />
      )}
      <AnimatePresence mode="wait">
        <motion.div
          key={pageKey}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15 }}
        >
          <Suspense fallback={BLANK_PAGE}>
            {page.tab === 'home' && (
              <HomeScreen
                onBack={backArrow}
                onNavigateToSettings={() => navigate(tabPage('settings'))}
                onNavigateToProtocols={() => navigate(trackPage('protocols'))}
                onNavigateToCalculator={() => navigate(tabPage('tools'))}
                onNavigateToProgress={() => navigate(trackPage('progress'))}
                onNavigateToRewards={() => navigate(tabPage('rewards'))}
                onNavigateToRefer={() => navigate({ tab: 'rewards', view: 'refer' })}
                onOpenProtocol={openProtocolEditor}
                onToggleTheme={toggleTheme}
                resolvedTheme={resolvedTheme}
              />
            )}
            {page.tab === 'track' && (
              <TrackScreen page={page} onSelectSegment={selectSegment}>
                {page.segment === 'today' && (
                  <div className="px-4 pb-6">
                    <TodayView
                      onNavigateToProtocols={() => selectSegment('protocols')}
                      onNavigateToHistory={() => selectSegment('history')}
                      onNavigateToProgress={() => selectSegment('progress')}
                      onOpenProtocol={openProtocolEditor}
                    />
                  </div>
                )}
                {page.segment === 'protocols' && (
                  <ProtocolsScreen
                    view={page.view}
                    onNavigate={(view, leaving) => navigate({ tab: 'track', segment: 'protocols', view }, leaving)}
                    onBack={goBack}
                    onReconstitute={openCalculatorFor}
                  />
                )}
                {page.segment === 'history' && (
                  <HistoryScreen
                    editingId={page.editLogId}
                    onEditLog={(editLogId) => navigate({ tab: 'track', segment: 'history', editLogId })}
                    onBack={() => goBack()}
                    onOpenProtocol={openProtocolEditor}
                  />
                )}
                {page.segment === 'progress' && <ProgressScreen />}
              </TrackScreen>
            )}
            {page.tab === 'tools' && (
              <ToolsScreen tool={page.tool} onSelectTool={(tool) => navigate({ tab: 'tools', tool })}>
                <CalculatorScreen
                  protocolId={page.protocolId}
                  onCreateProtocol={(compoundId) =>
                    navigate({ tab: 'track', segment: 'protocols', view: { kind: 'form', compoundId } })
                  }
                  // Only the new-protocol flow (save, then reconstitute) ends at Home,
                  // with its pages dropped so back doesn't return into it; opening the
                  // calculator on its own stays where the user put it.
                  onSavedToProtocol={page.protocolId ? () => navigate(HOME, (p) => p.tab !== 'home') : undefined}
                />
              </ToolsScreen>
            )}
            {page.tab === 'shop' && <ShopScreen productSlug={page.product} onOpenProduct={(product) => navigate({ tab: 'shop', product })} />}
            {page.tab === 'rewards' &&
              (page.view === 'refer' ? (
                <ReferScreen onUseCredit={() => navigate(HOME)} />
              ) : (
                <RewardsScreen onOpenRefer={() => navigate({ tab: 'rewards', view: 'refer' })} />
              ))}
            {page.tab === 'settings' && <SettingsScreen />}
          </Suspense>
        </motion.div>
      </AnimatePresence>
      <TabBar
        tabs={visibleTabs(STORE_ENABLED)}
        active={tab}
        onChange={goToTab}
        labels={labels}
        navLabel={t('nav.ariaLabel')}
      />
    </div>
  )
}

export default App

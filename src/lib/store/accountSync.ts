/**
 * Saving the customer's tracking data to their store account, and getting it back (December 2026).
 *
 * While a customer is signed in and "Save my data to my account" is on (on by default; Settings and the sign-in form),
 * the phone and the account hold the same data. The rules (the user, 10 and 11 December 2026):
 *
 * - **Signing in on a phone that has never matched this account** (a new or wiped phone, or another customer's): the
 *   account comes first. If it holds tracking data, that data replaces the phone's, so the customer gets everything
 *   back. If it holds none, the phone's data is saved to it.
 * - **After that**, each change on the phone is saved to the account a few seconds later.
 * - **Each time the app opens or comes back, or the same customer signs in again on this phone**, the account is read
 *   again. Whichever side changed since they last matched wins: an edit made on another phone comes down; an edit
 *   made here while offline (or signed out) goes up. When both changed, the newer one wins (the phone's last change
 *   against the time the account was last saved), and the account wins a tie or when the phone's time isn't known.
 * - **Until the current terms are accepted on this phone** (they're what say the data is saved), nothing goes up; the
 *   account's data can still come down, since it is the customer's own.
 *
 * Nothing is merged: one side's whole data replaces the other's. Before the phone's data is ever replaced, it's kept
 * as a local snapshot (the same snapshots as the daily ones, src/lib/backup.ts), so it isn't lost outright.
 *
 * What travels is the user's own data, in the shape given to the store's developer (src/lib/store/accountData.ts).
 * Incoming data is checked by the same rules as a backup file (parseBackup) before anything on the phone is replaced;
 * when it fails them, or the account can't be read, the phone is left alone and nothing is saved over the account.
 *
 * The decisions live in `createAccountSync`, with the phone, the account and storage passed in, so they're tested
 * without a browser; `startAccountSync` wires it to Dexie and the store session.
 */
import Dexie, { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import { BRAND } from '@/brand'
import { BACKUP_VERSION } from '../backupValidation'
import { backupToJson, buildBackupPayload, importBackupPayload } from '../backup'
import { db, SETTINGS_ID, type Settings } from '../db'
import {
  recordId,
  supabaseAccountRemote,
  type AccountData,
  type AccountRemote,
  type AccountSaved,
  type SyncedSettings,
} from './accountData'
import { currentStoreCustomer, onStoreCustomerChange, STORE_SIGN_IN, type StoreCustomer } from './session'

/** How long after the last change the data is saved (a burst of edits goes up once). */
export const PUSH_DELAY_MS = 3000
/** Coming back to the app reads the account at most this often. */
export const RECHECK_MS = 60_000

// ---------------------------------------------------------------------------------------------------------------
// The switch: "Save my data to my account", per phone, on unless turned off.

const PREF_KEY = `${BRAND.id}-account-sync`
const prefListeners = new Set<() => void>()

/** Whether this build can save data to the account at all (store sign-in set up). */
export const ACCOUNT_SYNC_AVAILABLE = STORE_SIGN_IN

export function accountSyncOn(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setAccountSyncOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(PREF_KEY)
    else localStorage.setItem(PREF_KEY, 'off')
  } catch {
    // Storage unavailable: the switch can't be kept; it stays on.
  }
  for (const listener of prefListeners) listener()
}

export function useAccountSyncOn(): boolean {
  return useSyncExternalStore(
    (listener) => {
      prefListeners.add(listener)
      return () => prefListeners.delete(listener)
    },
    accountSyncOn,
  )
}

// ---------------------------------------------------------------------------------------------------------------
// The decisions.

/**
 * What's remembered per phone once the two sides matched: whose account, and fingerprints of the data on each side at
 * that moment (kept apart because the account's copy can differ slightly after the backup checks tidy it).
 */
export interface SyncState {
  email: string
  phone: string
  account: string
}

export interface SyncDeps {
  remote: AccountRemote
  /** The phone's data now. */
  load(): Promise<AccountData>
  /** Replaces the phone's data with the account's (keeping a snapshot first; throws when it fails the backup checks). */
  restore(saved: AccountSaved): Promise<void>
  /** Calls back with the phone's data now and after every change; returns a stop function. */
  watch(onData: (data: AccountData) => void): () => void
  /** When the phone's data last changed (ISO), if known. */
  phoneChangedAt(): string | null
  getState(): SyncState | null
  setState(state: SyncState | null): void
  customer(): StoreCustomer | null
  enabled(): boolean
  /** Whether the phone may save to the account yet (the current terms accepted on this phone). */
  canUpload(): boolean
  now(): number
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
}

/** Whether there's any tracking data (settings alone don't count: every phone has them). */
export function hasTrackingData(data: AccountData): boolean {
  return (
    data.protocols.length > 0 ||
    data.doseLogs.length > 0 ||
    data.vials.length > 0 ||
    data.weights.length > 0 ||
    data.checkIns.length > 0 ||
    data.userTemplates.length > 0 ||
    data.customCompounds.length > 0
  )
}

/** JSON with every object's keys in order, so the same data always reads the same (the database reorders keys). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : canonical(v))).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** A short fingerprint of the data, to tell whether it changed (cyrb53 over its canonical JSON). */
export function fingerprint(data: AccountData): string {
  // Lists in id order, so the phone's copy and the account's (rows come back in any order) read the same.
  const ordered: Record<string, unknown> = { settings: data.settings }
  for (const key of ['protocols', 'doseLogs', 'vials', 'weights', 'checkIns', 'userTemplates', 'customCompounds'] as const) {
    ordered[key] = [...(data[key] as unknown[])].sort((a, b) => {
      const x = recordId(key, a) ?? ''
      const y = recordId(key, b) ?? ''
      return x < y ? -1 : x > y ? 1 : 0
    })
  }
  const text = canonical(ordered)
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${text.length}-${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`
}

function time(iso: string | null): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

export type StartReason = 'sign-in' | 'open' | 'back'

export function createAccountSync(deps: SyncDeps) {
  let stopWatching: (() => void) | null = null
  let timer: unknown = null
  let latest: AccountData | null = null
  let pushing: Promise<void> | null = null
  let lastCheck = -Infinity
  let running: Promise<void> = Promise.resolve()
  /** Bumped on every start/stop, so work begun for an earlier customer (or before a sign-out) drops its result. */
  let generation = 0

  function active(email: string, gen: number): boolean {
    return gen === generation && deps.enabled() && deps.customer()?.email === email
  }

  /** Saves the phone's data over the account's; true when it worked (and the two now match). */
  async function write(email: string, gen: number, data: AccountData): Promise<boolean> {
    if (!deps.canUpload()) return false
    const savedAt = deps.phoneChangedAt() ?? new Date(deps.now()).toISOString()
    const ok = await deps.remote.write(data, savedAt).catch(() => false)
    if (!ok || !active(email, gen)) return false
    const print = fingerprint(data)
    deps.setState({ email, phone: print, account: print })
    return true
  }

  async function push(email: string, gen: number): Promise<void> {
    if (pushing) await pushing
    if (!active(email, gen) || !latest) return
    const data = latest
    if (deps.getState()?.phone === fingerprint(data)) return
    pushing = write(email, gen, data).then(() => undefined)
    try {
      await pushing
    } finally {
      pushing = null
    }
  }

  function schedule(email: string, gen: number): void {
    if (timer !== null) deps.clearTimer(timer)
    timer = deps.setTimer(() => {
      timer = null
      void push(email, gen)
    }, PUSH_DELAY_MS)
  }

  function watchFor(email: string, gen: number): void {
    stopWatching?.()
    stopWatching = deps.watch((data) => {
      if (!active(email, gen)) return
      latest = data
      if (deps.getState()?.phone !== fingerprint(data)) schedule(email, gen)
    })
  }

  /** The account's data onto the phone; true when it worked. */
  async function restore(email: string, gen: number, saved: AccountSaved): Promise<boolean> {
    try {
      await deps.restore(saved)
    } catch {
      // The account's data didn't pass the backup checks: keep the phone as it is, and don't save over the account.
      return false
    }
    if (!active(email, gen)) return false
    deps.setState({ email, phone: fingerprint(await deps.load()), account: fingerprint(saved.data) })
    return true
  }

  /** Brings the phone and the account into line (see the header for the rules); false when it couldn't. */
  async function reconcile(email: string, gen: number): Promise<boolean> {
    const saved = await deps.remote.read().catch(() => 'failed' as const)
    if (saved === 'failed' || !active(email, gen)) return false
    const phone = await deps.load()
    if (!active(email, gen)) return false
    const phonePrint = fingerprint(phone)

    // Nothing in the account yet: the phone's data goes up.
    if (!saved || !hasTrackingData(saved.data)) {
      if (hasTrackingData(phone)) return write(email, gen, phone)
      deps.setState({ email, phone: phonePrint, account: saved ? fingerprint(saved.data) : phonePrint })
      return true
    }

    const accountPrint = fingerprint(saved.data)
    if (accountPrint === phonePrint) {
      deps.setState({ email, phone: phonePrint, account: accountPrint })
      return true
    }

    const state = deps.getState()
    const known = state?.email === email ? state : null
    // This phone has never matched this account (a new or wiped phone, or another account): the account comes first.
    if (!known) return restore(email, gen, saved)

    const phoneChanged = phonePrint !== known.phone
    const accountChanged = accountPrint !== known.account
    if (!accountChanged && !phoneChanged) return true
    if (!accountChanged) return write(email, gen, phone)
    if (!phoneChanged) return restore(email, gen, saved)
    // Both changed: the newer wins; the account wins a tie, or when the phone's time isn't known.
    const phoneAt = time(deps.phoneChangedAt())
    const accountAt = time(saved.savedAt)
    if (phoneAt !== null && (accountAt === null || phoneAt > accountAt)) return write(email, gen, phone)
    return restore(email, gen, saved)
  }

  return {
    /**
     * Starts (or restarts) for whoever is signed in now; stops when no one is, or the switch is off. 'back' (the app
     * coming back, or back online) reads the account at most every RECHECK_MS while all is well.
     */
    start(reason: StartReason): Promise<void> {
      if (reason === 'back' && stopWatching !== null && deps.now() - lastCheck < RECHECK_MS) return running
      running = run()
      return running
    },
    /** Resolves once the latest start has finished (worked or not). */
    settled(): Promise<void> {
      return running
    },
    /** Signed out or switched off: stop. */
    stop,
    /** Saves now anything still waiting (the app going to the background). */
    flush,
  }

  async function run(): Promise<void> {
    const gen = ++generation
    stopWatching?.()
    stopWatching = null
    if (timer !== null) deps.clearTimer(timer)
    timer = null
    latest = null
    const customer = deps.customer()
    if (!customer || !deps.enabled()) return
    const state = deps.getState()
    if (state && state.email !== customer.email) deps.setState(null)
    lastCheck = deps.now()
    if (!(await reconcile(customer.email, gen))) return
    if (active(customer.email, gen)) watchFor(customer.email, gen)
  }

  /**
   * Signed out or switched off: stop. The last match is kept, so the same customer signing in again on this phone
   * gets the side that changed (not the account outright); another customer starts over.
   */
  function stop(): void {
    generation++
    stopWatching?.()
    stopWatching = null
    if (timer !== null) deps.clearTimer(timer)
    timer = null
    latest = null
  }

  async function flush(): Promise<void> {
    const customer = deps.customer()
    if (!customer || !latest || timer === null) return
    deps.clearTimer(timer)
    timer = null
    await push(customer.email, generation)
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The phone's side: Dexie.

/** The settings that travel: everything but the row's key and when this phone last backed up. */
function syncedSettings(row: Settings | undefined): SyncedSettings | null {
  if (!row) return null
  const rest: Partial<Settings> = { ...row }
  delete rest.id
  delete rest.lastBackupAt
  return rest as SyncedSettings
}

export async function loadAccountData(): Promise<AccountData> {
  const [protocols, doseLogs, vials, weights, checkIns, userTemplates, customCompounds, settings] = await Promise.all([
    db.protocols.toArray(),
    db.doseLogs.toArray(),
    db.vials.toArray(),
    db.weights.toArray(),
    db.checkIns.toArray(),
    db.userTemplates.toArray(),
    db.compounds.filter((c) => c.isCustom === true).toArray(),
    db.settings.get(SETTINGS_ID),
  ])
  return { protocols, doseLogs, vials, weights, checkIns, userTemplates, customCompounds, settings: syncedSettings(settings) }
}

// When the phone's data last changed, kept per phone. Store catalogue refreshes (compounds) don't count, so a custom
// compound edit alone isn't timed; the fingerprint still notices it.
const CHANGED_KEY = `${BRAND.id}-data-changed-at`
const TIMED_TABLES = new RegExp(`^idb://${db.name}/(protocols|doseLogs|vials|weights|checkIns|userTemplates|settings)/`)
/** Writes made by a restore (and the moment after, as their notice can come late) aren't the user's changes. */
let restoringUntil = 0

function phoneChangedAt(): string | null {
  try {
    return localStorage.getItem(CHANGED_KEY)
  } catch {
    return null
  }
}

function setPhoneChangedAt(iso: string): void {
  try {
    localStorage.setItem(CHANGED_KEY, iso)
  } catch {
    // Storage unavailable: the account wins when both sides changed.
  }
}

let timing = false

function startTimingChanges(): void {
  if (timing) return
  timing = true
  Dexie.on('storagemutated', (parts) => {
    if (Date.now() < restoringUntil) return
    if (Object.keys(parts).some((part) => TIMED_TABLES.test(part))) setPhoneChangedAt(new Date().toISOString())
  })
}

/** The account's data onto the phone, through the backup import so it gets the same checks as a backup file. */
async function restoreAccountData({ data, savedAt }: AccountSaved): Promise<void> {
  const local = await db.settings.get(SETTINGS_ID)
  const payload = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    protocols: data.protocols,
    doseLogs: data.doseLogs,
    vials: data.vials,
    weights: data.weights,
    checkIns: data.checkIns,
    userTemplates: data.userTemplates,
    customCompounds: data.customCompounds,
    storeCompounds: [],
    // The account's settings, keeping when this phone last backed up.
    settings: data.settings ? { ...data.settings, id: SETTINGS_ID, ...(local?.lastBackupAt ? { lastBackupAt: local.lastBackupAt } : {}) } : local,
  }
  // Keep what the phone had first (when it had anything), alongside the daily snapshots.
  const current = await buildBackupPayload()
  if (hasTrackingData({ ...current, settings: null })) {
    await db.snapshots.add({ createdAt: new Date().toISOString(), json: backupToJson(current) })
  }
  restoringUntil = Date.now() + 2000
  await importBackupPayload(payload)
  restoringUntil = Date.now() + 2000
  setPhoneChangedAt(savedAt ?? new Date().toISOString())
}

const STATE_KEY = `${BRAND.id}-account-sync-state`

function readState(): SyncState | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return null
    const { email, phone, account } = raw as Record<string, unknown>
    if (typeof email !== 'string' || typeof phone !== 'string' || typeof account !== 'string') return null
    return { email, phone, account }
  } catch {
    return null
  }
}

function writeState(state: SyncState | null): void {
  try {
    if (state) localStorage.setItem(STATE_KEY, JSON.stringify(state))
    else localStorage.removeItem(STATE_KEY)
  } catch {
    // Storage unavailable: the next start treats it as a sign-in (the account comes first).
  }
}

let sync: ReturnType<typeof createAccountSync> | null = null

/**
 * Whether the current terms have been accepted on this phone (from App, whenever the settings change). Until they
 * are, the phone never saves to the account (the terms are what say it does); the account can still be restored onto
 * a new phone, since that is the customer's own data coming back.
 */
let consent = false

export function setAccountSyncConsent(accepted: boolean): void {
  if (accepted === consent) return
  consent = accepted
  if (accepted && sync) void sync.start('open')
}

/** Resolves once the sync's latest start (after a sign-in, say) has finished, or after `timeoutMs`. */
export function accountSyncSettled(timeoutMs: number): Promise<void> {
  if (!sync) return Promise.resolve()
  return Promise.race([sync.settled(), new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))])
}

/**
 * From App once the settings have loaded (store builds), before the sign-in onboarding, so a sign-in there brings the
 * account's data down before the app decides what to show: keeps the phone and the account in line.
 */
export function startAccountSync(): void {
  if (!ACCOUNT_SYNC_AVAILABLE || sync) return
  startTimingChanges()
  const engine = createAccountSync({
    remote: supabaseAccountRemote,
    load: loadAccountData,
    restore: restoreAccountData,
    watch(onData) {
      const subscription = liveQuery(loadAccountData).subscribe({ next: onData, error: () => {} })
      return () => subscription.unsubscribe()
    },
    phoneChangedAt,
    getState: readState,
    setState: writeState,
    customer: currentStoreCustomer,
    enabled: accountSyncOn,
    canUpload: () => consent,
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  })
  sync = engine

  onStoreCustomerChange((customer) => {
    if (customer) void engine.start('sign-in')
    else engine.stop()
  })
  prefListeners.add(() => {
    if (accountSyncOn()) void engine.start('sign-in')
    else engine.stop()
  })
  // Leaving the app saves what's waiting; coming back (or back online) reads the account again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void engine.start('back')
    else void engine.flush()
  })
  window.addEventListener('online', () => void engine.start('back'))

  void engine.start('open')
}

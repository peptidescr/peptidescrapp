/**
 * The customer's tracking data in the store's Supabase (December 2026): the shape given to the store's developer,
 * and reading and writing it with the customer's own session (row-level security limits them to their own rows).
 *
 * The table `app_user_data`, found on 10 December 2026 with the public key (which can't read it; the column names come
 * from Supabase's errors): `id`, `user_id` (uuid), `collection` (text, required), `data` (json), `created_at`,
 * `updated_at` and `deleted_at`. One row per customer per collection, holding that collection's JSON: the list itself,
 * or the settings object.
 *
 * ASSUMED, not confirmed: the collection names are the keys of the JSON given to the store's developer
 * (COLLECTIONS below). `updated_at` is set to when the phone's data last changed, and the account's copy counts as
 * saved at its newest row's `updated_at`. A row with `deleted_at` set counts as none.
 *
 * Writing sends only the collections that changed. It uses one upsert on (user_id, collection); when the table has no
 * unique constraint for that, it updates each live row and inserts the missing ones instead.
 */
import type { Compound } from '@/content/compounds'
import type { DoseLog, Protocol, Settings, UserTemplate, Vial } from '../db'
import type { CheckIn, WeightEntry } from '../results'
import { storeClient } from './session'

/** The settings that travel: everything but the row's key and when this phone last backed up. */
export type SyncedSettings = Omit<Settings, 'id' | 'lastBackupAt'>

export interface AccountData {
  protocols: Protocol[]
  doseLogs: DoseLog[]
  vials: Vial[]
  weights: WeightEntry[]
  checkIns: CheckIn[]
  userTemplates: UserTemplate[]
  customCompounds: Compound[]
  settings: SyncedSettings | null
}

/** The account's copy, and when it was last saved (ISO; null when the account doesn't say). */
export interface AccountSaved {
  data: AccountData
  savedAt: string | null
}

export interface AccountRemote {
  /** The account's copy; null when it has none yet; 'failed' when it couldn't be read. */
  read(): Promise<AccountSaved | null | 'failed'>
  /** Saves the phone's data over the account's, with when the phone's data last changed; false when it couldn't. */
  write(data: AccountData, savedAt: string): Promise<boolean>
}

const TABLE = 'app_user_data'

const LIST_COLLECTIONS = ['protocols', 'doseLogs', 'vials', 'weights', 'checkIns', 'userTemplates', 'customCompounds'] as const
/** The `collection` values: the JSON's keys. */
export const COLLECTIONS = [...LIST_COLLECTIONS, 'settings'] as const
type Collection = (typeof COLLECTIONS)[number]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function time(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

/**
 * The account's rows as AccountSaved; null when there are none. Only the outline is checked here (lists are lists);
 * every record is checked by the backup rules before it reaches the phone (restoreAccountData in accountSync.ts).
 * Should a collection have more than one live row, the newest counts.
 */
export function accountSavedFromRows(rows: unknown): AccountSaved | null {
  if (!Array.isArray(rows)) return null
  const newest = new Map<Collection, { data: unknown; at: number | null; updatedAt: string | null }>()
  for (const row of rows) {
    if (!isRecord(row) || !(COLLECTIONS as readonly unknown[]).includes(row.collection)) continue
    const collection = row.collection as Collection
    const at = time(row.updated_at)
    const kept = newest.get(collection)
    if (kept && (kept.at ?? -Infinity) >= (at ?? -Infinity)) continue
    newest.set(collection, { data: row.data, at, updatedAt: at === null ? null : (row.updated_at as string) })
  }
  if (newest.size === 0) return null
  const lists = Object.fromEntries(
    LIST_COLLECTIONS.map((key) => {
      const value = newest.get(key)?.data
      return [key, Array.isArray(value) ? value : []]
    }),
  ) as Pick<AccountData, (typeof LIST_COLLECTIONS)[number]>
  const settings = newest.get('settings')?.data
  let savedAt: string | null = null
  for (const { at, updatedAt } of newest.values()) {
    if (at !== null && (savedAt === null || at > Date.parse(savedAt))) savedAt = updatedAt
  }
  return { data: { ...lists, settings: isRecord(settings) ? (settings as SyncedSettings) : null }, savedAt }
}

/** What each collection held when last read or written, per customer, so a save sends only what changed. */
const known = new Map<string, Map<Collection, string>>()

function prints(data: Partial<Record<Collection, unknown>>): Map<Collection, string> {
  return new Map(COLLECTIONS.map((c) => [c, JSON.stringify(data[c] ?? null)]))
}

/** False once the table has turned out to have no unique (user_id, collection): rows are then updated one by one. */
let upsertWorks = true

async function signedIn() {
  const client = await storeClient()
  if (!client) return null
  const { data } = await client.auth.getSession()
  const userId = data.session?.user.id
  return userId ? { client, userId } : null
}

export const supabaseAccountRemote: AccountRemote = {
  async read() {
    const session = await signedIn()
    if (!session) return 'failed'
    const { data, error } = await session.client
      .from(TABLE)
      .select('collection,data,updated_at')
      .eq('user_id', session.userId)
      .is('deleted_at', null)
    if (error) return 'failed'
    const saved = accountSavedFromRows(data)
    if (saved) known.set(session.userId, prints(saved.data))
    else known.delete(session.userId)
    return saved
  },
  async write(account, savedAt) {
    const session = await signedIn()
    if (!session) return false
    const { client, userId } = session
    const before = known.get(userId)
    const after = prints(account)
    const changed = COLLECTIONS.filter((c) => before?.get(c) !== after.get(c))
    if (changed.length === 0) return true
    const rows = changed.map((collection) => ({ user_id: userId, collection, data: account[collection], updated_at: savedAt, deleted_at: null }))

    let ok = false
    if (upsertWorks) {
      const { error } = await client.from(TABLE).upsert(rows, { onConflict: 'user_id,collection' })
      // 42P10: no unique constraint matches (user_id, collection).
      if (error?.code === '42P10') upsertWorks = false
      else ok = !error
    }
    if (!upsertWorks) {
      ok = true
      for (const row of rows) {
        const updated = await client
          .from(TABLE)
          .update({ data: row.data, updated_at: row.updated_at })
          .eq('user_id', userId)
          .eq('collection', row.collection)
          .is('deleted_at', null)
          .select('id')
        if (updated.error) {
          ok = false
          break
        }
        if (updated.data.length > 0) continue
        const inserted = await client.from(TABLE).insert(row)
        if (inserted.error) {
          ok = false
          break
        }
      }
    }
    // After a failure some rows may have gone up and some not: forget what's known, so the next save sends them all.
    if (ok) known.set(userId, after)
    else known.delete(userId)
    return ok
  },
}

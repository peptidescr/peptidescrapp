/**
 * The customer's tracking data in the store's Supabase (December 2026): the shape given to the store's developer,
 * and reading and writing it with the customer's own session (row-level security limits them to their own rows).
 *
 * The table `app_user_data`, in both stores' projects. What's known (10 December 2026, found with the public key,
 * which can't read or write it, from Supabase's error replies):
 * - columns `id` (text, required, no default), `user_id` (uuid), `collection` (text, required), `data` (json),
 *   `created_at`, `updated_at`, `deleted_at` (timestamps);
 * - the unique key is (`user_id`, `collection`, `id`): one row per record;
 * - SELECT, INSERT and UPDATE are the privileges in play (no sign of DELETE), so a record deleted on the phone gets
 *   `deleted_at` set, and a row with `deleted_at` set counts as gone.
 *
 * So each record is a row: `collection` names its list, `id` is the record's own id (made on the phone), and `data` is
 * the record. Check-ins have no id: their date is the id. Settings are one row with the id SETTINGS_ID.
 * ASSUMED, not confirmed with the store's developer: the collection names (the keys of the JSON they were given) and
 * the settings row's id.
 *
 * `updated_at` is set to when the phone's data last changed; the account's copy counts as saved at its newest row's
 * `updated_at`, deleted rows included. A save sends only the records that changed since the account was last read or
 * written.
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
type ListCollection = (typeof LIST_COLLECTIONS)[number]
/** The `collection` values: the JSON's keys. */
export const COLLECTIONS = [...LIST_COLLECTIONS, 'settings'] as const
type Collection = (typeof COLLECTIONS)[number]
/** The settings row's id. */
export const SETTINGS_ROW_ID = 'settings'

/** Rows per request: Supabase returns at most 1000 per read; saves are kept smaller. */
const PAGE = 1000
const SAVE_BATCH = 500
const DELETE_BATCH = 100

/** A record's id in its list: check-ins are keyed by their date. */
export function recordId(collection: ListCollection, record: unknown): string | null {
  if (typeof record !== 'object' || record === null) return null
  const value = (record as Record<string, unknown>)[collection === 'checkIns' ? 'date' : 'id']
  return typeof value === 'string' && value.length > 0 ? value : null
}

export interface Row {
  collection: Collection
  id: string
  data: unknown
}

/** The phone's data as rows, one per record (and one for the settings). */
export function rowsFromAccountData(data: AccountData): Row[] {
  const rows: Row[] = []
  for (const collection of LIST_COLLECTIONS) {
    for (const record of data[collection] as unknown[]) {
      const id = recordId(collection, record)
      if (id) rows.push({ collection, id, data: record })
    }
  }
  if (data.settings) rows.push({ collection: 'settings', id: SETTINGS_ROW_ID, data: data.settings })
  return rows
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function time(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

/**
 * The account's rows as AccountSaved; null when it has no live rows. Only the outline is checked here; every record
 * is checked by the backup rules before it reaches the phone (restoreAccountData in accountSync.ts). Lists are in id
 * order, as the phone keeps them.
 */
export function accountSavedFromRows(rows: unknown): AccountSaved | null {
  if (!Array.isArray(rows)) return null
  const lists = Object.fromEntries(LIST_COLLECTIONS.map((c) => [c, [] as { id: string; data: unknown }[]])) as Record<
    ListCollection,
    { id: string; data: unknown }[]
  >
  let settings: SyncedSettings | null = null
  let live = 0
  let newest: number | null = null
  let savedAt: string | null = null
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string' || !(COLLECTIONS as readonly unknown[]).includes(row.collection)) continue
    const at = time(row.updated_at)
    if (at !== null && (newest === null || at > newest)) {
      newest = at
      savedAt = row.updated_at as string
    }
    if (row.deleted_at !== null && row.deleted_at !== undefined) continue
    const collection = row.collection as Collection
    if (collection === 'settings') {
      if (isRecord(row.data)) {
        settings = row.data as SyncedSettings
        live++
      }
      continue
    }
    if (!isRecord(row.data)) continue
    lists[collection].push({ id: row.id, data: row.data })
    live++
  }
  if (live === 0) return null
  const sorted = Object.fromEntries(
    LIST_COLLECTIONS.map((c) => [c, lists[c].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((r) => r.data)]),
  ) as Pick<AccountData, ListCollection>
  return { data: { ...sorted, settings }, savedAt }
}

const rowKey = (collection: string, id: string) => `${collection}\u0000${id}`

/** What each live row held when last read or written, per customer, so a save sends only what changed. */
const known = new Map<string, Map<string, string>>()

/**
 * The live rows a save compares against. Only the app's own collections: a row it doesn't know (another collection,
 * written by something else) is never marked deleted.
 */
export function rememberRows(rows: unknown[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string' || !(COLLECTIONS as readonly unknown[]).includes(row.collection)) continue
    if (typeof row.collection !== 'string') continue
    if (row.deleted_at !== null && row.deleted_at !== undefined) continue
    map.set(rowKey(row.collection, row.id), JSON.stringify(row.data))
  }
  return map
}

async function signedIn() {
  const client = await storeClient()
  if (!client) return null
  const { data } = await client.auth.getSession()
  const userId = data.session?.user.id
  return userId ? { client, userId } : null
}

type Session = NonNullable<Awaited<ReturnType<typeof signedIn>>>

/** Every row of the customer's (deleted ones too), a page at a time; null when it couldn't be read. */
async function allRows({ client, userId }: Session): Promise<unknown[] | null> {
  const rows: unknown[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from(TABLE)
      .select('collection,id,data,updated_at,deleted_at')
      .eq('user_id', userId)
      .order('collection')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) return null
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

export const supabaseAccountRemote: AccountRemote = {
  async read() {
    const session = await signedIn()
    if (!session) return 'failed'
    const rows = await allRows(session)
    if (!rows) return 'failed'
    known.set(session.userId, rememberRows(rows))
    return accountSavedFromRows(rows)
  },
  async write(account, savedAt) {
    const session = await signedIn()
    if (!session) return false
    const { client, userId } = session
    let before = known.get(userId)
    if (!before) {
      // Not read yet in this session: read first, so records gone from the phone can be marked deleted.
      const rows = await allRows(session)
      if (!rows) return false
      before = rememberRows(rows)
    }
    const rows = rowsFromAccountData(account)
    const after = new Map(rows.map((r) => [rowKey(r.collection, r.id), JSON.stringify(r.data)]))
    const changed = rows.filter((r) => before.get(rowKey(r.collection, r.id)) !== after.get(rowKey(r.collection, r.id)))
    const gone = new Map<Collection, string[]>()
    for (const key of before.keys()) {
      if (after.has(key)) continue
      const [collection, id] = key.split('\u0000') as [Collection, string]
      gone.set(collection, [...(gone.get(collection) ?? []), id])
    }

    let ok = true
    for (let i = 0; ok && i < changed.length; i += SAVE_BATCH) {
      const batch = changed.slice(i, i + SAVE_BATCH).map((r) => ({ user_id: userId, collection: r.collection, id: r.id, data: r.data, updated_at: savedAt, deleted_at: null }))
      const { error } = await client.from(TABLE).upsert(batch, { onConflict: 'user_id,collection,id' })
      ok = !error
    }
    const deletedAt = new Date().toISOString()
    for (const [collection, ids] of gone) {
      for (let i = 0; ok && i < ids.length; i += DELETE_BATCH) {
        const { error } = await client
          .from(TABLE)
          .update({ deleted_at: deletedAt, updated_at: savedAt })
          .eq('user_id', userId)
          .eq('collection', collection)
          .in('id', ids.slice(i, i + DELETE_BATCH))
        ok = !error
      }
    }
    // After a failure some rows may have gone up and some not: forget what's known, so the next save reads again.
    if (ok) known.set(userId, after)
    else known.delete(userId)
    return ok
  },
}

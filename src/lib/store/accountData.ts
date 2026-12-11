/**
 * The customer's tracking data in the store's Supabase (December 2026): the shape given to the store's developer,
 * and reading and writing it with the customer's own session (row-level security limits them to their own row).
 *
 * The table, found on 10 December 2026 in the Supabase project the local UPD build uses (column names only; the
 * public role can't read the table):
 * `app_user_data` with `id`, `user_id`, `data`, `created_at`, `updated_at` and `deleted_at`. The whole AccountData
 * object goes in `data`, plus `savedAt`: when the phone's data last changed, which the app compares to decide which
 * side is newer (`updated_at` is the fallback for a copy without it). A row with `deleted_at` set counts as none.
 *
 * Not confirmed (they need a signed-in customer): that the customer may insert and update their own row, whether
 * `user_id` is unique, and whether `data` is jsonb (a text column is read back too). Writing works either way: it
 * updates the customer's live row and inserts one only when there's none.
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

const LIST_KEYS = ['protocols', 'doseLogs', 'vials', 'weights', 'checkIns', 'userTemplates', 'customCompounds'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isoOrNull(value: unknown): string | null {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null
}

/**
 * The account's row as AccountSaved; null when it holds nothing usable. Only the outline is checked here (lists are
 * lists); every record is checked by the backup rules before it reaches the phone (restoreAccountData in
 * accountSync.ts).
 */
export function accountSavedFromRow(row: unknown): AccountSaved | null {
  if (!isRecord(row)) return null
  let data: unknown = row.data
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (!isRecord(data)) return null
  const source = data
  const lists = Object.fromEntries(LIST_KEYS.map((key) => [key, Array.isArray(source[key]) ? source[key] : []])) as Pick<
    AccountData,
    (typeof LIST_KEYS)[number]
  >
  return {
    data: { ...lists, settings: isRecord(source.settings) ? (source.settings as SyncedSettings) : null },
    savedAt: isoOrNull(source.savedAt) ?? isoOrNull(row.updated_at),
  }
}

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
      .select('data,updated_at')
      .eq('user_id', session.userId)
      .is('deleted_at', null)
      .order('updated_at', { ascending: false })
      .limit(1)
    if (error) return 'failed'
    return accountSavedFromRow(data?.[0])
  },
  async write(account, savedAt) {
    const session = await signedIn()
    if (!session) return false
    const data = { ...account, savedAt }
    const updated = await session.client
      .from(TABLE)
      .update({ data, updated_at: new Date().toISOString() })
      .eq('user_id', session.userId)
      .is('deleted_at', null)
      .select('id')
    if (updated.error) return false
    if (updated.data.length > 0) return true
    const inserted = await session.client.from(TABLE).insert({ user_id: session.userId, data })
    return !inserted.error
  },
}

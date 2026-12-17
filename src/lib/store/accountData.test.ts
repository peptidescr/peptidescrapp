import { describe, expect, it } from 'vitest'
import type { AccountData } from './accountData'
import { accountSavedFromRows, COLLECTIONS, recordId, rememberRows, rowsFromAccountData, SETTINGS_ROW_ID } from './accountData'
import { fingerprint } from './accountSync'

const w1 = { id: 'w1', measuredAt: '2026-12-08T13:00:00.000Z', grams: 92400, createdAt: '2026-12-08T13:00:00.000Z' }
const w2 = { id: 'w2', measuredAt: '2026-12-09T13:00:00.000Z', grams: 92000, createdAt: '2026-12-09T13:00:00.000Z' }
const checkIn = { date: '2026-12-08', energy: 4, updatedAt: '2026-12-08T21:00:00.000Z' }
const settings = { locale: 'en', syringeType: 'U-100' }

const DATA = {
  protocols: [],
  doseLogs: [],
  vials: [],
  weights: [w1, w2],
  checkIns: [checkIn],
  userTemplates: [],
  customCompounds: [],
  settings,
} as unknown as AccountData

describe('rows', () => {
  it('uses the JSON keys as collection names', () => {
    expect(COLLECTIONS).toEqual(['protocols', 'doseLogs', 'vials', 'weights', 'checkIns', 'userTemplates', 'customCompounds', 'settings'])
  })

  it('makes one row per record: check-ins by date, settings as one row', () => {
    expect(recordId('checkIns', checkIn)).toBe('2026-12-08')
    expect(recordId('weights', w1)).toBe('w1')
    expect(recordId('weights', {})).toBeNull()
    expect(rowsFromAccountData(DATA)).toEqual([
      { collection: 'weights', id: 'w1', data: w1 },
      { collection: 'weights', id: 'w2', data: w2 },
      { collection: 'checkIns', id: '2026-12-08', data: checkIn },
      { collection: 'settings', id: SETTINGS_ROW_ID, data: settings },
    ])
  })

  it('reads the rows back into the same data, whatever their order', () => {
    const rows = [
      { collection: 'settings', id: 'settings', data: settings, updated_at: '2026-12-10T08:00:00+00:00', deleted_at: null },
      { collection: 'weights', id: 'w2', data: w2, updated_at: '2026-12-10T09:00:00+00:00', deleted_at: null },
      { collection: 'checkIns', id: '2026-12-08', data: checkIn, updated_at: '2026-12-10T08:00:00+00:00', deleted_at: null },
      { collection: 'weights', id: 'w1', data: w1, updated_at: '2026-12-10T08:00:00+00:00', deleted_at: null },
    ]
    const saved = accountSavedFromRows(rows)
    expect(saved?.data).toEqual(DATA)
    expect(saved?.savedAt).toBe('2026-12-10T09:00:00+00:00')
    expect(fingerprint(saved!.data)).toBe(fingerprint(DATA))
  })

  it('leaves out deleted rows, but counts their time', () => {
    const rows = [
      { collection: 'weights', id: 'w1', data: w1, updated_at: '2026-12-10T08:00:00Z', deleted_at: null },
      { collection: 'weights', id: 'w2', data: w2, updated_at: '2026-12-10T11:00:00Z', deleted_at: '2026-12-10T11:00:05Z' },
    ]
    const saved = accountSavedFromRows(rows)
    expect(saved?.data.weights).toEqual([w1])
    expect(saved?.savedAt).toBe('2026-12-10T11:00:00Z')
  })

  it('is null without live rows; unknown collections and bad shapes are skipped', () => {
    expect(accountSavedFromRows([])).toBeNull()
    expect(accountSavedFromRows(null)).toBeNull()
    expect(accountSavedFromRows([{ collection: 'weights', id: 'w1', data: w1, deleted_at: '2026-12-10T00:00:00Z' }])).toBeNull()
    expect(accountSavedFromRows([{ collection: 'nope', id: 'x', data: {} }, { collection: 'weights', id: 'w1', data: 'x' }])).toBeNull()
  })

  it("compares saves only against the app's own live rows, so it never deletes another collection's rows", () => {
    const remembered = rememberRows([
      { collection: 'weights', id: 'w1', data: w1, deleted_at: null },
      { collection: 'weights', id: 'w2', data: w2, deleted_at: '2026-12-10T00:00:00Z' },
      { collection: 'notes', id: 'n1', data: { text: 'kept' }, deleted_at: null },
    ])
    expect([...remembered.keys()]).toEqual(['weights\u0000w1'])
  })
})

import { describe, expect, it } from 'vitest'
import { accountSavedFromRows, COLLECTIONS } from './accountData'

const weight = { id: 'w1', measuredAt: '2026-12-08T13:00:00.000Z', grams: 92400, createdAt: '2026-12-08T13:00:00.000Z' }

describe('accountSavedFromRows', () => {
  it('uses the JSON keys as collection names', () => {
    expect(COLLECTIONS).toEqual(['protocols', 'doseLogs', 'vials', 'weights', 'checkIns', 'userTemplates', 'customCompounds', 'settings'])
  })

  it('builds the data from one row per collection, saved at the newest row', () => {
    const rows = [
      { collection: 'weights', data: [weight], updated_at: '2026-12-10T09:00:00+00:00' },
      { collection: 'settings', data: { locale: 'en', syringeType: 'U-100' }, updated_at: '2026-12-10T10:00:00+00:00' },
    ]
    expect(accountSavedFromRows(rows)).toEqual({
      data: {
        protocols: [],
        doseLogs: [],
        vials: [],
        weights: [weight],
        checkIns: [],
        userTemplates: [],
        customCompounds: [],
        settings: { locale: 'en', syringeType: 'U-100' },
      },
      savedAt: '2026-12-10T10:00:00+00:00',
    })
  })

  it('takes the newest row when a collection has two, and ignores unknown collections and bad shapes', () => {
    const rows = [
      { collection: 'weights', data: [], updated_at: '2026-12-09T00:00:00Z' },
      { collection: 'weights', data: [weight], updated_at: '2026-12-10T00:00:00Z' },
      { collection: 'somethingElse', data: [1], updated_at: '2026-12-11T00:00:00Z' },
      { collection: 'protocols', data: 'x', updated_at: null },
    ]
    const saved = accountSavedFromRows(rows)
    expect(saved?.data.weights).toEqual([weight])
    expect(saved?.data.protocols).toEqual([])
    expect(saved?.savedAt).toBe('2026-12-10T00:00:00Z')
  })

  it('is null without rows', () => {
    expect(accountSavedFromRows([])).toBeNull()
    expect(accountSavedFromRows(null)).toBeNull()
    expect(accountSavedFromRows([{ collection: 'nope', data: [] }])).toBeNull()
  })
})

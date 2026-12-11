import { describe, expect, it } from 'vitest'
import { accountSavedFromRow } from './accountData'

const weight = { id: 'w1', measuredAt: '2026-12-08T13:00:00.000Z', grams: 92400, createdAt: '2026-12-08T13:00:00.000Z' }

describe('accountSavedFromRow', () => {
  it('reads the data column, and its savedAt', () => {
    const row = { data: { weights: [weight], settings: { locale: 'en', syringeType: 'U-100' }, savedAt: '2026-12-10T09:00:00.000Z' }, updated_at: '2026-12-10T10:00:00+00:00' }
    expect(accountSavedFromRow(row)).toEqual({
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
      savedAt: '2026-12-10T09:00:00.000Z',
    })
  })

  it('falls back to updated_at, and reads a data column kept as text', () => {
    const saved = accountSavedFromRow({ data: JSON.stringify({ weights: [weight] }), updated_at: '2026-12-10T10:00:00+00:00' })
    expect(saved?.data.weights).toEqual([weight])
    expect(saved?.data.settings).toBeNull()
    expect(saved?.savedAt).toBe('2026-12-10T10:00:00+00:00')
  })

  it('is null without a row or usable data; a non-list becomes empty', () => {
    expect(accountSavedFromRow(undefined)).toBeNull()
    expect(accountSavedFromRow({ data: null })).toBeNull()
    expect(accountSavedFromRow({ data: 'not json' })).toBeNull()
    expect(accountSavedFromRow({ data: { protocols: 'x' } })?.data.protocols).toEqual([])
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { currentReferral, refFromSearch } from './referral'

afterEach(() => vi.unstubAllGlobals())

describe('referral codes', () => {
  it('reads a ?ref= code as UPD\'s website does (4–32 letters, digits, dashes)', () => {
    expect(refFromSearch('?ref=jane20', 'upd')).toBe('JANE20')
    expect(refFromSearch('?utm_source=x&ref=AB-12', 'upd')).toBe('AB-12')
    expect(refFromSearch('?ref=abc', 'upd')).toBeUndefined()
    expect(refFromSearch('?ref=<script>', 'upd')).toBeUndefined()
    expect(refFromSearch('', 'upd')).toBeUndefined()
  })

  it("reads Peptides CR's ?invite= code, and leaves its ?ref= (ad tracking) alone", () => {
    expect(refFromSearch('?invite=abcd2345', 'pcr')).toBe('ABCD2345')
    expect(refFromSearch('?ref=ABCD2345', 'pcr')).toBeUndefined()
    expect(refFromSearch('?invite=ABCD2345', 'upd')).toBeUndefined()
  })

  it('keeps a code for 30 days', () => {
    const data = new Map<string, string>([['store-referral-v1', JSON.stringify({ code: 'JANE20', at: 1000 })]])
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) })
    expect(currentReferral(1000 + 29 * 86_400_000)).toBe('JANE20')
    expect(currentReferral(1000 + 31 * 86_400_000)).toBeUndefined()
  })
})

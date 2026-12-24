import { describe, expect, it, vi } from 'vitest'
import { reloadOnce } from './reloadOnce'

function memory() {
  const kept = new Map<string, string>()
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
}

describe('reloadOnce', () => {
  it('reloads once, then not again within the minute', () => {
    const storage = memory()
    const reload = vi.fn()
    const now = 1_800_000_000_000
    expect(reloadOnce(storage, reload, now)).toBe(true)
    expect(reloadOnce(storage, reload, now + 5_000)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(reloadOnce(storage, reload, now + 61_000)).toBe(true)
  })

  it("never reloads when it can't remember doing so, which would loop", () => {
    const reload = vi.fn()
    const blocked = { getItem: () => null, setItem: () => { throw new Error('blocked') } }
    expect(reloadOnce(blocked, reload)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
})

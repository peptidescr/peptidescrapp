import { describe, expect, it } from 'vitest'
import type { AccountData, AccountRemote, AccountSaved } from './accountData'
import { createAccountSync, fingerprint, hasTrackingData, RECHECK_MS, type SyncState } from './accountSync'
import type { StoreCustomer } from './session'

const EMPTY: AccountData = {
  protocols: [],
  doseLogs: [],
  vials: [],
  weights: [],
  checkIns: [],
  userTemplates: [],
  customCompounds: [],
  settings: { locale: 'en', syringeType: 'U-100' },
}

function withWeight(grams: number, id = 'w1'): AccountData {
  return { ...EMPTY, weights: [{ id, measuredAt: '2026-12-08T13:00:00.000Z', grams, createdAt: '2026-12-08T13:00:00.000Z' }] }
}

const EMAIL = 'jane@example.com'

/** The state after the phone and the account matched on `data`. */
function matched(data: AccountData): SyncState {
  return { email: EMAIL, phone: fingerprint(data), account: fingerprint(data) }
}

interface Setup {
  phone?: AccountData
  account?: AccountSaved | null
  state?: SyncState | null
  phoneChangedAt?: string | null
  readFails?: boolean
  restoreFails?: boolean
  /** Whether the current terms are accepted on the phone (default yes). */
  consent?: boolean
}

/** A phone, an account and a clock, all in memory. */
function setup(opts: Setup = {}) {
  let phone = opts.phone ?? EMPTY
  let account: AccountSaved | null = opts.account ?? null
  let state: SyncState | null = opts.state ?? null
  let changedAt = opts.phoneChangedAt ?? null
  let customer: StoreCustomer | null = { email: EMAIL }
  let enabled = true
  let consent = opts.consent ?? true
  let watcher: ((data: AccountData) => void) | null = null
  let now = 1_000_000
  const timers = new Map<number, () => void>()
  let nextTimer = 1
  const writes: { data: AccountData; savedAt: string }[] = []
  const restores: AccountSaved[] = []
  let reads = 0
  let writeFails = false
  let readFails = opts.readFails ?? false

  const remote: AccountRemote = {
    async read() {
      reads++
      return readFails ? 'failed' : account
    },
    async write(data, savedAt) {
      if (writeFails) return false
      writes.push({ data, savedAt })
      account = { data, savedAt }
      return true
    },
  }

  const sync = createAccountSync({
    remote,
    load: async () => phone,
    async restore(saved) {
      if (opts.restoreFails) throw new Error('Invalid backup')
      restores.push(saved)
      phone = saved.data
      changedAt = saved.savedAt
    },
    watch(onData) {
      watcher = onData
      onData(phone)
      return () => {
        watcher = null
      }
    },
    phoneChangedAt: () => changedAt,
    getState: () => state,
    setState: (s) => {
      state = s
    },
    customer: () => customer,
    enabled: () => enabled,
    canUpload: () => consent,
    now: () => now,
    setTimer(fn) {
      const id = nextTimer++
      timers.set(id, fn)
      return id
    },
    clearTimer: (id) => timers.delete(id as number),
  })

  return {
    sync,
    get phone() {
      return phone
    },
    get account() {
      return account
    },
    get state() {
      return state
    },
    writes,
    restores,
    get reads() {
      return reads
    },
    get watching() {
      return watcher !== null
    },
    /** The phone's data changes (the watcher sees it). */
    edit(next: AccountData, at = '2026-12-10T12:00:00.000Z') {
      phone = next
      changedAt = at
      watcher?.(phone)
    },
    /** Another phone saved to the account. */
    otherPhoneSaves(data: AccountData, savedAt: string) {
      account = { data, savedAt }
    },
    /** Runs the waiting save timers, as PUSH_DELAY_MS passing would. */
    async tick() {
      const due = [...timers.values()]
      timers.clear()
      for (const fn of due) fn()
      await new Promise((r) => setTimeout(r, 0))
    },
    advance(ms: number) {
      now += ms
    },
    signOut() {
      customer = null
    },
    signIn() {
      customer = { email: EMAIL }
    },
    setConsent(on: boolean) {
      consent = on
    },
    setEnabled(on: boolean) {
      enabled = on
    },
    setWriteFails(on: boolean) {
      writeFails = on
    },
    setReadFails(on: boolean) {
      readFails = on
    },
  }
}

describe('hasTrackingData', () => {
  it('ignores settings, counts any record', () => {
    expect(hasTrackingData(EMPTY)).toBe(false)
    expect(hasTrackingData(withWeight(90000))).toBe(true)
  })
})

describe('fingerprint', () => {
  it('changes with the data, not with the order of keys', () => {
    expect(fingerprint(withWeight(90000))).not.toBe(fingerprint(withWeight(90001)))
    const reordered = { ...withWeight(90000), settings: { syringeType: 'U-100', locale: 'en' } } as AccountData
    expect(fingerprint(reordered)).toBe(fingerprint(withWeight(90000)))
  })
})

describe('signing in', () => {
  it("the account comes first: its data replaces the phone's", async () => {
    const t = setup({ phone: withWeight(90000), account: { data: withWeight(80000, 'old'), savedAt: '2026-12-01T00:00:00.000Z' } })
    await t.sync.start('sign-in')
    expect(t.phone).toEqual(withWeight(80000, 'old'))
    expect(t.writes).toHaveLength(0)
    expect(t.watching).toBe(true)
    await t.tick()
    expect(t.writes).toHaveLength(0)
  })

  it('restores the account onto a new (empty) phone', async () => {
    const t = setup({ account: { data: withWeight(80000), savedAt: null } })
    await t.sync.start('sign-in')
    expect(t.phone).toEqual(withWeight(80000))
    expect(t.state).toEqual(matched(withWeight(80000)))
  })

  it("saves the phone's data when the account has none", async () => {
    const t = setup({ phone: withWeight(90000), phoneChangedAt: '2026-12-09T08:00:00.000Z' })
    await t.sync.start('sign-in')
    expect(t.writes).toEqual([{ data: withWeight(90000), savedAt: '2026-12-09T08:00:00.000Z' }])
    expect(t.state).toEqual(matched(withWeight(90000)))
  })

  it("an account row with only settings counts as empty: the phone's data goes up", async () => {
    const t = setup({ phone: withWeight(90000), account: { data: EMPTY, savedAt: null } })
    await t.sync.start('sign-in')
    expect(t.writes).toHaveLength(1)
    expect(t.restores).toHaveLength(0)
  })

  it('does nothing when both already hold the same data', async () => {
    const t = setup({ phone: withWeight(90000), account: { data: withWeight(90000), savedAt: null } })
    await t.sync.start('sign-in')
    expect(t.writes).toHaveLength(0)
    expect(t.restores).toHaveLength(0)
    expect(t.state).toEqual(matched(withWeight(90000)))
  })

  it("changes nothing when the account can't be read, and tries again", async () => {
    const t = setup({ account: { data: withWeight(80000), savedAt: null }, readFails: true })
    await t.sync.start('sign-in')
    expect(t.writes).toHaveLength(0)
    expect(t.watching).toBe(false)
    t.setReadFails(false)
    // Coming back retries at once after a failed start (no RECHECK_MS wait).
    await t.sync.start('back')
    expect(t.phone).toEqual(withWeight(80000))
  })

  it("keeps the phone and saves nothing when the account's data fails the backup checks", async () => {
    const t = setup({ phone: withWeight(90000), account: { data: withWeight(80000), savedAt: null }, restoreFails: true })
    await t.sync.start('sign-in')
    expect(t.phone).toEqual(withWeight(90000))
    expect(t.writes).toHaveLength(0)
    expect(t.watching).toBe(false)
  })

  it('the same customer signing in again on this phone: the side that changed wins, not the account outright', async () => {
    const base = withWeight(90000)
    const t = setup({ phone: withWeight(89000), account: { data: base, savedAt: '2026-12-10T09:00:00.000Z' }, state: matched(base), phoneChangedAt: '2026-12-10T08:00:00.000Z' })
    await t.sync.start('sign-in')
    expect(t.account?.data).toEqual(withWeight(89000))
    expect(t.restores).toHaveLength(0)
  })

  it('settled() resolves once the sign-in has finished', async () => {
    const t = setup({ account: { data: withWeight(80000), savedAt: null } })
    void t.sync.start('sign-in')
    await t.sync.settled()
    expect(t.phone).toEqual(withWeight(80000))
  })
})

describe('before the current terms are accepted on the phone', () => {
  it('nothing goes up; once they are, the phone saves', async () => {
    const t = setup({ phone: withWeight(90000), consent: false })
    await t.sync.start('sign-in')
    expect(t.writes).toHaveLength(0)
    expect(t.watching).toBe(false)
    t.setConsent(true)
    await t.sync.start('open')
    expect(t.writes).toEqual([{ data: withWeight(90000), savedAt: expect.any(String) }])
    expect(t.watching).toBe(true)
  })

  it("the account's data still comes down onto a new phone", async () => {
    const t = setup({ account: { data: withWeight(80000), savedAt: null }, consent: false })
    await t.sync.start('sign-in')
    expect(t.phone).toEqual(withWeight(80000))
    expect(t.writes).toHaveLength(0)
  })
})

describe('while signed in', () => {
  it('saves each change once, after the delay, with the latest data and its time', async () => {
    const t = setup({ phone: withWeight(90000) })
    await t.sync.start('sign-in')
    t.edit(withWeight(89000), '2026-12-10T12:00:00.000Z')
    t.edit(withWeight(88000), '2026-12-10T12:00:01.000Z')
    await t.tick()
    expect(t.writes.at(-1)).toEqual({ data: withWeight(88000), savedAt: '2026-12-10T12:00:01.000Z' })
    expect(t.writes).toHaveLength(2)
  })

  it('leaving the app saves what is waiting; a failed save is retried on the next start', async () => {
    const t = setup({ phone: withWeight(90000) })
    await t.sync.start('sign-in')
    t.setWriteFails(true)
    t.edit(withWeight(89000))
    await t.sync.flush()
    expect(t.account?.data).toEqual(withWeight(90000))
    t.setWriteFails(false)
    t.advance(RECHECK_MS)
    await t.sync.start('back')
    expect(t.account?.data).toEqual(withWeight(89000))
  })

  it('stops on sign-out, keeping the last match; a change after the switch is turned off is dropped', async () => {
    const t = setup({ phone: withWeight(90000) })
    await t.sync.start('sign-in')
    t.edit(withWeight(89000))
    t.setEnabled(false)
    await t.tick()
    expect(t.writes).toHaveLength(1)
    t.signOut()
    t.sync.stop()
    expect(t.state).toEqual(matched(withWeight(90000)))
    expect(t.watching).toBe(false)
  })

  it('signing in again after a sign-out picks up the change made in between', async () => {
    const t = setup({ phone: withWeight(90000) })
    await t.sync.start('sign-in')
    t.signOut()
    t.sync.stop()
    t.edit(withWeight(89000), '2026-12-10T12:00:00.000Z')
    t.signIn()
    await t.sync.start('sign-in')
    expect(t.account?.data).toEqual(withWeight(89000))
    expect(t.restores).toHaveLength(0)
  })

  it('does nothing when the switch is off', async () => {
    const t = setup({ phone: withWeight(90000) })
    t.setEnabled(false)
    await t.sync.start('sign-in')
    expect(t.reads).toBe(0)
    expect(t.writes).toHaveLength(0)
  })
})

describe('opening the app or coming back', () => {
  const base = withWeight(90000)

  it('nothing changed: nothing moves', async () => {
    const t = setup({ phone: base, account: { data: base, savedAt: null }, state: matched(base) })
    await t.sync.start('open')
    expect(t.writes).toHaveLength(0)
    expect(t.restores).toHaveLength(0)
  })

  it('an edit made on another phone comes down', async () => {
    const t = setup({ phone: base, account: { data: withWeight(85000), savedAt: '2026-12-10T09:00:00.000Z' }, state: matched(base) })
    await t.sync.start('open')
    expect(t.phone).toEqual(withWeight(85000))
    expect(t.writes).toHaveLength(0)
  })

  it('an edit made here while offline goes up', async () => {
    const t = setup({ phone: withWeight(89000), account: { data: base, savedAt: null }, state: matched(base), phoneChangedAt: '2026-12-10T09:00:00.000Z' })
    await t.sync.start('open')
    expect(t.account?.data).toEqual(withWeight(89000))
    expect(t.restores).toHaveLength(0)
  })

  it('both changed: the newer wins', async () => {
    const phoneNewer = setup({
      phone: withWeight(89000),
      account: { data: withWeight(85000), savedAt: '2026-12-10T09:00:00.000Z' },
      state: matched(base),
      phoneChangedAt: '2026-12-10T10:00:00.000Z',
    })
    await phoneNewer.sync.start('open')
    expect(phoneNewer.account?.data).toEqual(withWeight(89000))

    const accountNewer = setup({
      phone: withWeight(89000),
      account: { data: withWeight(85000), savedAt: '2026-12-10T11:00:00.000Z' },
      state: matched(base),
      phoneChangedAt: '2026-12-10T10:00:00.000Z',
    })
    await accountNewer.sync.start('open')
    expect(accountNewer.phone).toEqual(withWeight(85000))
  })

  it("both changed: the account wins a tie, or when the phone's time isn't known", async () => {
    const tie = setup({
      phone: withWeight(89000),
      account: { data: withWeight(85000), savedAt: '2026-12-10T10:00:00.000Z' },
      state: matched(base),
      phoneChangedAt: '2026-12-10T10:00:00.000Z',
    })
    await tie.sync.start('open')
    expect(tie.phone).toEqual(withWeight(85000))

    const unknown = setup({ phone: withWeight(89000), account: { data: withWeight(85000), savedAt: null }, state: matched(base) })
    await unknown.sync.start('open')
    expect(unknown.phone).toEqual(withWeight(85000))
  })

  it('without a match remembered (first open after the update), the account comes first', async () => {
    const t = setup({ phone: withWeight(89000), account: { data: withWeight(85000), savedAt: null } })
    await t.sync.start('open')
    expect(t.phone).toEqual(withWeight(85000))
  })

  it('a different customer is treated as signing in', async () => {
    const t = setup({ phone: base, account: { data: withWeight(85000), savedAt: null }, state: { ...matched(base), email: 'old@example.com' } })
    await t.sync.start('open')
    expect(t.phone).toEqual(withWeight(85000))
  })

  it('coming back reads the account at most once a minute', async () => {
    const t = setup({ phone: base, account: { data: base, savedAt: null }, state: matched(base) })
    await t.sync.start('open')
    expect(t.reads).toBe(1)
    await t.sync.start('back')
    expect(t.reads).toBe(1)
    t.otherPhoneSaves(withWeight(85000), '2026-12-10T09:00:00.000Z')
    t.advance(RECHECK_MS)
    await t.sync.start('back')
    expect(t.reads).toBe(2)
    expect(t.phone).toEqual(withWeight(85000))
  })
})

import { describe, expect, it } from 'vitest'
import type { KeyValueStore } from './pushHandlers.ts'
import { endpointKey, type PromoSubscriber, type PushSubscriptionData, type StoredSchedule } from './pushLogic.ts'
import {
  checkLink,
  handleAdminRequest,
  LEASE_MS,
  parsePromotionInput,
  passwordMatches,
  promoPayload,
  sendPromotions,
  type AdminDeps,
  type Promotion,
  type PromotionStore,
} from './promotions.ts'

const NOW = Date.parse('2026-12-09T15:00:00Z')
const ORIGIN = 'https://staging--peptidescr.netlify.app'
const keys = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA', auth: 'tBHItJI5svbpez7KI4CCXg' }
const phone = (n: number): PushSubscriptionData => ({ endpoint: `https://fcm.googleapis.com/fcm/send/phone${n}`, keys })

type Mem<T> = KeyValueStore<T> & { data: Map<string, T> }
type PromotionMem = PromotionStore & { data: Map<string, Promotion> }
type TestDeps = AdminDeps & {
  promotions: PromotionMem
  queues: Mem<string[]>
  subscribers: Mem<PromoSubscriber>
  sent: { endpoint: string; payload: Record<string, unknown> }[]
}
const promotionOf = async (res: Response) => ((await res.json()) as { promotion: Promotion }).promotion

function memory<T>(initial: Record<string, T> = {}): Mem<T> {
  const data = new Map(Object.entries(initial))
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void data.set(k, structuredClone(v)),
    delete: async (k) => void data.delete(k),
    keys: async () => [...data.keys()],
  }
}

/** Like Netlify Blobs with ETags: every write gets a new version, and setIfVersion refuses a stale one. */
function promotionMemory(): PromotionMem {
  const data = new Map<string, Promotion>()
  const versions = new Map<string, string>()
  let counter = 0
  const write = (k: string, v: Promotion) => {
    data.set(k, structuredClone(v))
    versions.set(k, `v${++counter}`)
  }
  const read = (k: string) => (data.has(k) ? structuredClone(data.get(k)!) : null)
  return {
    data,
    get: async (k) => read(k),
    set: async (k, v) => write(k, v),
    delete: async (k) => {
      data.delete(k)
      versions.delete(k)
    },
    keys: async () => [...data.keys()],
    getVersioned: async (k) => (data.has(k) ? { value: read(k)!, version: versions.get(k)! } : null),
    setIfVersion: async (k, v, version) => {
      if (versions.get(k) !== version) return null
      write(k, v)
      return versions.get(k)!
    },
  }
}

function subscribersOf(list: { n: number; lang?: 'en' | 'es' }[]) {
  return memory<PromoSubscriber>(
    Object.fromEntries(list.map(({ n, lang }) => [endpointKey(phone(n).endpoint), { subscription: phone(n), ...(lang ? { lang } : {}), updatedAt: NOW }])),
  )
}

function deps(over: Partial<TestDeps> = {}): TestDeps {
  const sent: TestDeps['sent'] = []
  const d: TestDeps = {
    brand: 'pcr',
    promotions: promotionMemory(),
    queues: memory<string[]>(),
    subscribers: subscribersOf([{ n: 1, lang: 'es' }, { n: 2, lang: 'en' }]),
    password: 'correct horse',
    vapidPublicKey: 'BPublicKey',
    send: async (subscription, payload) => void sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) }),
    broadcast: async (subscription, payload) => void sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) }),
    clock: () => NOW,
    newId: () => 'promo-1',
    sent,
    ...over,
  }
  return d
}

const call = (method: 'GET' | 'POST', body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/admin/promotions`, {
    method,
    headers: { Authorization: 'Bearer correct horse', Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

const draft = { title: { es: 'Oferta de diciembre', en: 'December offer' }, body: { es: '15% en todo hoy.', en: '15% off everything today.' }, url: '/?open=shop' }

describe('promotion input', () => {
  it("needs the brand's first language, takes the second whole or not at all, and cleans the text", () => {
    expect(parsePromotionInput(draft, 'pcr')).toEqual({ ok: true, value: draft })
    expect(parsePromotionInput({ title: { es: ' Hola\u0007 ' }, body: { es: 'Línea 1\nLínea 2' } }, 'pcr')).toEqual({
      ok: true,
      value: { title: { es: 'Hola' }, body: { es: 'Línea 1\nLínea 2' } },
    })
    expect(parsePromotionInput({ title: { en: 'Hi' }, body: { en: 'Text' } }, 'pcr')).toMatchObject({ ok: false })
    expect(parsePromotionInput({ ...draft, body: { es: 'x' } }, 'pcr')).toMatchObject({ ok: false, error: 'fill both title and text (en), or neither' })
    expect(parsePromotionInput({ title: { es: 'x'.repeat(66) }, body: { es: 'y' } }, 'pcr')).toMatchObject({ ok: false })
    // UPD is English only: Spanish text is ignored.
    expect(parsePromotionInput(draft, 'upd')).toEqual({ ok: true, value: { title: { en: 'December offer' }, body: { en: '15% off everything today.' }, url: '/?open=shop' } })
  })

  it("allows a link into the app or to the brand's own store site, nothing else", () => {
    expect(checkLink('', 'upd')).toEqual({ ok: true })
    expect(checkLink('/?open=rewards', 'upd')).toEqual({ ok: true, url: '/?open=rewards' })
    expect(checkLink('https://www.usapeptidedepot.com/product/bpc-157', 'upd')).toEqual({ ok: true, url: 'https://www.usapeptidedepot.com/product/bpc-157' })
    expect(checkLink('https://peptidescostarica.net/product/glptz/', 'pcr')).toMatchObject({ ok: true })
    for (const bad of ['//evil.example/x', 'http://www.usapeptidedepot.com/', 'https://evil.example/', 'https://usapeptidedepot.com.evil.example/', 'javascript:alert(1)', 'https://peptidescostarica.net/']) {
      expect(checkLink(bad, 'upd')).toMatchObject({ ok: false })
    }
  })

  it("gives each phone its own language, or the brand's first one", () => {
    const promo: Promotion = { id: 'p', status: 'sent', createdAt: NOW, updatedAt: NOW, title: { es: 'Hola' }, body: { es: 'Texto' } }
    expect(promoPayload(promo, 'en', 'pcr')).toEqual({ type: 'promo', id: 'p', title: 'Hola', body: 'Texto' })
    expect(promoPayload({ ...promo, title: { ...promo.title, en: 'Hi' }, body: { ...promo.body, en: 'Text' }, url: '/' }, 'en', 'pcr')).toEqual({
      type: 'promo',
      id: 'p',
      title: 'Hi',
      body: 'Text',
      url: '/',
    })
  })

  it('checks the password in constant time and refuses when none is set', () => {
    expect(passwordMatches('a', 'a')).toBe(true)
    expect(passwordMatches('a', 'b')).toBe(false)
    expect(passwordMatches('', 'b')).toBe(false)
    expect(passwordMatches('a', undefined)).toBe(false)
  })
})

describe('the promotions page API', () => {
  it('refuses without the password, from another site, or when not set up', async () => {
    expect((await handleAdminRequest(call('GET', undefined, { Authorization: 'Bearer nope' }), deps())).status).toBe(401)
    expect((await handleAdminRequest(call('GET', undefined, { Authorization: '' }), deps())).status).toBe(401)
    expect((await handleAdminRequest(call('POST', { action: 'save', promotion: draft }, { Origin: 'https://evil.example' }), deps())).status).toBe(403)
    expect((await handleAdminRequest(call('GET'), deps({ password: undefined }))).status).toBe(503)
  })

  it('lists promotions with the phone count and the brand settings', async () => {
    const d = deps()
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    const res = await handleAdminRequest(call('GET'), d)
    expect(await res.json()).toMatchObject({ ok: true, brand: 'pcr', langs: ['es', 'en'], storeDomain: 'peptidescostarica.net', phones: 2, promotions: [{ id: 'promo-1', status: 'draft' }] })
  })

  it('saves and edits a draft, and refuses changes once it is sent', async () => {
    const d = deps()
    expect(await promotionOf(await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d))).toMatchObject({ id: 'promo-1', status: 'draft', ...draft })
    const edited = { ...draft, title: { ...draft.title, es: 'Nueva oferta' } }
    await handleAdminRequest(call('POST', { action: 'save', id: 'promo-1', promotion: edited }), d)
    expect(d.promotions.data.get('promo-1')?.title.es).toBe('Nueva oferta')
    expect((await handleAdminRequest(call('POST', { action: 'save', promotion: { title: {}, body: {} } }), d)).status).toBe(400)
    expect((await handleAdminRequest(call('POST', { action: 'save', id: 'nope', promotion: draft }), d)).status).toBe(404)
    // No time to send: it stays "sending", and can be neither edited nor deleted.
    await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), { ...d, budgetMs: 0 })
    expect(d.promotions.data.get('promo-1')?.status).toBe('sending')
    expect((await handleAdminRequest(call('POST', { action: 'save', id: 'promo-1', promotion: draft }), d)).status).toBe(409)
    expect((await handleAdminRequest(call('POST', { action: 'delete', id: 'promo-1' }), d)).status).toBe(409)
    // Once sent it can be taken off the list.
    await handleAdminRequest(call('POST', { action: 'continue', id: 'promo-1' }), d)
    expect((await handleAdminRequest(call('POST', { action: 'save', id: 'promo-1', promotion: draft }), d)).status).toBe(409)
    expect((await handleAdminRequest(call('POST', { action: 'delete', id: 'promo-1' }), d)).status).toBe(200)
    expect(d.promotions.data.size).toBe(0)
  })

  it('sends a test, one per language written, only to the phone the page is open on', async () => {
    const d = deps()
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    const res = await handleAdminRequest(call('POST', { action: 'test', id: 'promo-1', subscription: phone(9) }), d)
    expect(await res.json()).toEqual({ ok: true, sent: 2 })
    expect(d.sent.map((s) => [s.endpoint, s.payload.title])).toEqual([
      [phone(9).endpoint, 'Oferta de diciembre'],
      [phone(9).endpoint, 'December offer'],
    ])
    expect((await handleAdminRequest(call('POST', { action: 'test', id: 'promo-1', subscription: { endpoint: 'https://evil.example/x', keys } }), d)).status).toBe(400)
    const gone = deps({ send: async () => Promise.reject(Object.assign(new Error('gone'), { statusCode: 410 })) })
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), gone)
    expect((await handleAdminRequest(call('POST', { action: 'test', id: 'promo-1', subscription: phone(9) }), gone)).status).toBe(410)
  })

  it('"Send to everyone" sends to every phone straight away, without the minute schedule', async () => {
    const d = deps()
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    const res = await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), d)
    expect(await promotionOf(res)).toMatchObject({ status: 'sent', total: 2, cursor: 2, sent: 2, sentAt: NOW, finishedAt: NOW })
    expect(d.promotions.data.get('promo-1')?.lease).toBeUndefined()
    expect(d.sent.map((s) => s.endpoint).sort()).toEqual([phone(1).endpoint, phone(2).endpoint])
    expect(d.queues.data.size).toBe(0)
    // Pressing again sends nothing more.
    expect((await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), d)).status).toBe(409)
    expect(d.sent).toHaveLength(2)
  })

  it('counts and reaches the phones on the reminder list too, in the brand language until the app sends theirs', async () => {
    // Phone 2 is on both lists; phone 3 has reminders but hasn't opened the app since promotions began.
    const schedules = memory<StoredSchedule>({
      [endpointKey(phone(2).endpoint)]: { subscription: phone(2), items: [], updatedAt: NOW },
      [endpointKey(phone(3).endpoint)]: { subscription: phone(3), items: [], updatedAt: NOW },
    })
    const d = deps({ schedules })
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    expect(await (await handleAdminRequest(call('GET'), d)).json()).toMatchObject({ phones: 3 })
    // Phone 2 keeps the language its app sent.
    expect(d.subscribers.data.get(endpointKey(phone(2).endpoint))).toMatchObject({ lang: 'en' })
    expect(d.subscribers.data.get(endpointKey(phone(3).endpoint))).toEqual({ subscription: phone(3), updatedAt: NOW })
    await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), d)
    const toPhone3 = d.sent.find((s) => s.endpoint === phone(3).endpoint)
    expect(toPhone3?.payload.title).toBe('Oferta de diciembre')
    expect(d.sent).toHaveLength(3)
  })

  it('takes reminder phones in at send time as well, so the count shown is the count sent', async () => {
    const schedules = memory<StoredSchedule>({ [endpointKey(phone(9).endpoint)]: { subscription: phone(9), items: [], updatedAt: NOW } })
    const d = deps({ schedules })
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    const res = await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), d)
    expect(await promotionOf(res)).toMatchObject({ status: 'sent', total: 3, sent: 3 })
  })

  it('refuses to send with no phones', async () => {
    const empty = deps({ subscribers: memory<PromoSubscriber>() })
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), empty)
    expect((await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), empty)).status).toBe(409)
    expect(empty.promotions.data.get('promo-1')?.status).toBe('draft')
  })

  it('sends once when Send is pressed twice at the same moment (two tabs)', async () => {
    const d = deps()
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    const statuses = await Promise.all([
      handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), d),
      handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), d),
    ]).then((list) => list.map((r) => r.status).sort())
    expect(statuses).toEqual([200, 409])
    expect(d.sent).toHaveLength(2)
    expect(d.queues.data.size).toBe(0)
  })

  it('"continue" delivers the rest of a promotion still sending', async () => {
    const d = deps()
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    expect(await promotionOf(await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), { ...d, budgetMs: 0 }))).toMatchObject({ status: 'sending', cursor: 0 })
    expect(d.sent).toHaveLength(0)
    expect(await promotionOf(await handleAdminRequest(call('POST', { action: 'continue', id: 'promo-1' }), d))).toMatchObject({ status: 'sent', sent: 2 })
    expect(d.sent).toHaveLength(2)
    // Continuing a sent one changes nothing.
    expect(await promotionOf(await handleAdminRequest(call('POST', { action: 'continue', id: 'promo-1' }), d))).toMatchObject({ status: 'sent', sent: 2 })
    expect(d.sent).toHaveLength(2)
    expect((await handleAdminRequest(call('POST', { action: 'continue', id: 'nope' }), d)).status).toBe(404)
  })
})

describe('sending a promotion', () => {
  async function queued(count: number, over: Partial<TestDeps> = {}) {
    const list = Array.from({ length: count }, (_, i) => ({ n: i, lang: (i % 2 ? 'en' : 'es') as 'en' | 'es' }))
    const d = deps({ subscribers: subscribersOf(list), ...over })
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    // No time in the Send request itself, so the promotion is left "sending" for these tests to deliver.
    await handleAdminRequest(call('POST', { action: 'send', id: 'promo-1' }), { ...d, budgetMs: 0 })
    return d
  }

  it("reaches every phone once, in its language, and marks it sent with the count", async () => {
    const d = await queued(3)
    const result = await sendPromotions({ ...d, clock: () => NOW })
    expect(result).toEqual({ sent: 3, failed: 0, removed: 0 })
    expect(d.sent.map((s) => s.payload.title).sort()).toEqual(['December offer', 'Oferta de diciembre', 'Oferta de diciembre'])
    expect(d.sent[0]!.payload).toMatchObject({ type: 'promo', id: 'promo-1', url: '/?open=shop' })
    expect(d.promotions.data.get('promo-1')).toMatchObject({ status: 'sent', sent: 3, cursor: 3, finishedAt: NOW })
    expect(d.queues.data.size).toBe(0)
    // The next run sends nothing again.
    expect(await sendPromotions({ ...d, clock: () => NOW })).toEqual({ sent: 0, failed: 0, removed: 0 })
    expect(d.sent).toHaveLength(3)
  })

  it('stops when out of time and carries on from there next run', async () => {
    const d = await queued(120)
    let t = NOW
    // Each step of 50 phones "takes" 25 s, past the 20 s budget, so a run stops after one step.
    const clock = () => t
    const send = d.send
    let calls = 0
    d.send = async (s, p) => {
      calls += 1
      if (calls % 50 === 0) t += 25_000
      return send(s, p)
    }
    expect((await sendPromotions({ ...d, clock })).sent).toBe(50)
    expect(d.promotions.data.get('promo-1')).toMatchObject({ status: 'sending', cursor: 50 })
    t = NOW + 60_000
    await sendPromotions({ ...d, clock, budgetMs: 1_000_000 })
    expect(d.promotions.data.get('promo-1')).toMatchObject({ status: 'sent', sent: 120 })
    expect(new Set(d.sent.map((s) => s.endpoint)).size).toBe(120)
  })

  it('drops phones whose notifications are off and counts other failures', async () => {
    const d = await queued(3)
    d.send = async (s) => {
      if (s.endpoint.endsWith('phone0')) throw Object.assign(new Error('gone'), { statusCode: 410 })
      if (s.endpoint.endsWith('phone1')) throw Object.assign(new Error('busy'), { statusCode: 503 })
    }
    expect(await sendPromotions({ ...d, clock: () => NOW })).toEqual({ sent: 1, failed: 1, removed: 1 })
    expect(d.subscribers.data.size).toBe(2)
    expect(d.promotions.data.get('promo-1')).toMatchObject({ status: 'sent', sent: 1, failed: 1, removed: 1 })
  })

  it('drops a gone phone from the reminder list too, so it is not taken back in', async () => {
    const gone = endpointKey(phone(0).endpoint)
    const schedules = memory<StoredSchedule>({ [gone]: { subscription: phone(0), items: [], updatedAt: NOW } })
    const d = await queued(2, { schedules })
    d.send = async (s) => {
      if (s.endpoint.endsWith('phone0')) throw Object.assign(new Error('gone'), { statusCode: 410 })
    }
    expect(await sendPromotions({ ...d, clock: () => NOW })).toMatchObject({ removed: 1 })
    expect(schedules.data.has(gone)).toBe(false)
    expect(d.subscribers.data.has(gone)).toBe(false)
  })

  it('leaves a promotion to the sender holding its lease, and takes over once the lease runs out', async () => {
    const d = await queued(3)
    const held = d.promotions.data.get('promo-1')!
    await d.promotions.set('promo-1', { ...held, lease: { owner: 'someone-else', until: NOW + LEASE_MS } })
    expect(await sendPromotions({ ...d, clock: () => NOW + 1_000 })).toEqual({ sent: 0, failed: 0, removed: 0 })
    expect(d.sent).toHaveLength(0)
    // That sender died: after its lease, the next run carries on from the saved place.
    expect(await sendPromotions({ ...d, clock: () => NOW + LEASE_MS + 1 })).toEqual({ sent: 3, failed: 0, removed: 0 })
    expect(d.promotions.data.get('promo-1')).toMatchObject({ status: 'sent', sent: 3 })
  })

  it('stops, without sending more, when another writer changed the promotion under it', async () => {
    const d = await queued(120)
    const send = d.send
    let calls = 0
    d.send = async (s, p) => {
      calls += 1
      // Mid-way through the first batch, someone else writes the promotion (as a sender after an expired lease would).
      if (calls === 10) await d.promotions.set('promo-1', { ...d.promotions.data.get('promo-1')!, cursor: 50 })
      return send(s, p)
    }
    await sendPromotions({ ...d, clock: () => NOW, budgetMs: 1_000_000 })
    // The batch under way finishes; nothing after it.
    expect(d.sent).toHaveLength(50)
    expect(d.promotions.data.get('promo-1')).toMatchObject({ status: 'sending', cursor: 50 })
  })

  it('does not send a draft', async () => {
    const d = deps()
    await handleAdminRequest(call('POST', { action: 'save', promotion: draft }), d)
    expect(await sendPromotions({ ...d, clock: () => NOW })).toEqual({ sent: 0, failed: 0, removed: 0 })
    expect(d.sent).toHaveLength(0)
  })
})

/**
 * Promotional push notifications, written and sent by the marketing lead from /admin/promotions (the user,
 * 9 December 2026). Each brand's site has its own list of phones and its own promotions.
 *
 * - Who gets them: every phone that allowed notifications. There is no separate opt-in (the user's call), and since
 *   17 December 2026 no wait for the sign-in or the terms either: the marketing lead sees and reaches every phone with
 *   notifications on. The app registers the phone, with its language, through its usual reminder sync
 *   (handleScheduleRequest) as soon as it opens (startPushSignUp in src/lib/push.ts). Phones already on the reminder
 *   list join too, without their language (adoptReminderPhones), so ones that haven't opened the app since still
 *   count. A customer stops them by turning the app's notifications off; the push service then says the phone is
 *   gone and it is dropped here.
 * - The page signs in with PROMO_ADMIN_PASSWORD (Netlify env var, per site). Without it the page says it isn't set up.
 * - Send now only (v1). "Send to everyone" snapshots the phone list, marks the promotion `sending` and starts
 *   delivering it in that same request (sendPromotions), in batches, saving its place after each one. A list too long
 *   for one request carries on from the open page (`continue`) and, on the live site, from the every-minute
 *   push-send. Netlify runs scheduled functions only on the published deploy, never on branch deploys (staging) or
 *   locally, so sending must not depend on push-send (Netlify docs, checked 10 December 2026).
 * - One sender at a time: a sender takes a short lease on the promotion with a conditional write (Blobs ETag), so
 *   the page, push-send and a second tab never send the same batch together. A sender that dies holding the lease
 *   frees it when the lease runs out; the next one then repeats at most the batch that was cut off.
 * - The push carries the text itself (`{ type: "promo", … }`); public/shared/sw-notifications.js shows it.
 *
 * Nothing about a customer is stored: a phone is its anonymous push address and its app language.
 */
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { getBrand } from '../../src/brand/brands.ts'
import type { CatalogueBrand } from './catalogue.ts'
import { isGone, type KeyValueStore, type ScheduleStore, type SubscriberStore } from './pushHandlers.ts'
import { parseSubscription, type PushLang, type PushSubscriptionData } from './pushLogic.ts'

/** Phones show about this much of a title before cutting it off. */
export const MAX_TITLE = 65
export const MAX_BODY = 240
const MAX_URL = 500
const MAX_PROMOTIONS = 200
const MAX_REQUEST_CHARS = 20_000
/** Phones sent to at once within a batch, and per saved step. */
const CHUNK = 50
/**
 * Time one run may spend sending before it saves its place and stops: inside a scheduled function's 30 s and a
 * request's 60 s (Netlify's limits), with room for the batch under way.
 */
const RUN_BUDGET_MS = 20_000
/** How long a sender's lease lasts from its last saved batch: past any run's end, so a dead sender's lease expires. */
export const LEASE_MS = 60_000

/**
 * web-push options for promotions: kept a day (an offer read the next morning is still worth showing), and a slow
 * push service gives up after 10 s so one phone can't hold up a batch past the run's time.
 */
export const PROMO_PUSH_OPTIONS = { TTL: 24 * 60 * 60, urgency: 'normal', timeout: 10_000 } as const

export type Texts = Partial<Record<PushLang, string>>

export interface Promotion {
  id: string
  title: Texts
  body: Texts
  /** Where a tap goes: a path in this app ("/?open=shop") or a page on the brand's store site. Absent = the app. */
  url?: string
  status: 'draft' | 'sending' | 'sent'
  createdAt: number
  updatedAt: number
  /** When "Send to everyone" was pressed. */
  sentAt?: number
  finishedAt?: number
  /** Where its phone list is in the queue store: its own key per send, so a losing double press can't overwrite it. */
  queue?: string
  /** Phones in the snapshot taken at send time, and how far through them sending is. */
  total?: number
  cursor?: number
  sent?: number
  failed?: number
  /** Phones the push service reported gone (notifications turned off), dropped from the list. */
  removed?: number
  /** The sender delivering it right now, until when (see sendPromotions). */
  lease?: { owner: string; until: number }
}

export interface Versioned<T> {
  value: T
  /** Changes on every write (a Blobs ETag). */
  version: string
}

/** Promotions, with conditional writes so two writers can't overwrite each other unnoticed. */
export interface PromotionStore extends KeyValueStore<Promotion> {
  getVersioned(key: string): Promise<Versioned<Promotion> | null>
  /** Writes only if the stored promotion is still at `version`. The new version, or null if it changed or is gone. */
  setIfVersion(key: string, value: Promotion, version: string): Promise<string | null>
}
/** The phone keys a sending promotion goes to, by promotion id (kept apart so each batch writes only a little). */
export type QueueStore = KeyValueStore<string[]>

export interface PromoPayload {
  type: 'promo'
  id: string
  title: string
  body: string
  url?: string
}

/** The brand's languages, first = the one every promotion must have (UPD: en; PCR: es, then en). */
export function brandLangs(brand: CatalogueBrand): PushLang[] {
  return getBrand(brand).locales.map((locale) => (locale === 'es-CR' ? 'es' : 'en'))
}

/** The store's own domain ("usapeptidedepot.com"): links may go to it or its subdomains. */
function storeDomain(brand: CatalogueBrand): string {
  return new URL(getBrand(brand).store.url).hostname.replace(/^www\./, '')
}

/** A promotion's link: empty, a path in this app, or an https page on the brand's store site. */
export function checkLink(value: unknown, brand: CatalogueBrand): { ok: true; url?: string } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true }
  if (typeof value !== 'string') return { ok: false, error: 'link must be text' }
  const link = value.trim()
  if (!link) return { ok: true }
  if (link.length > MAX_URL) return { ok: false, error: 'link is too long' }
  if (link.startsWith('/') && !link.startsWith('//') && !link.includes('\\')) return { ok: true, url: link }
  const domain = storeDomain(brand)
  try {
    const url = new URL(link)
    if (url.protocol === 'https:' && (url.hostname === domain || url.hostname.endsWith(`.${domain}`))) return { ok: true, url: url.href }
  } catch {
    // Falls through to the refusal.
  }
  return { ok: false, error: `link must be a page of this app or of ${domain}` }
}

/** Plain text: no control characters (line breaks kept in the body), trimmed. */
function cleanText(value: unknown, max: number, multiline: boolean): string | undefined | null {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const text = value.replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, '').trim()
  if (text.length > max) return null
  return text || undefined
}

export type PromotionInput = { title: Texts; body: Texts; url?: string }

/** Validates what the page sends: the first language complete, any other one complete or empty, a safe link. */
export function parsePromotionInput(input: unknown, brand: CatalogueBrand): { ok: true; value: PromotionInput } | { ok: false; error: string } {
  if (typeof input !== 'object' || input === null) return { ok: false, error: 'missing promotion' }
  const raw = input as { title?: unknown; body?: unknown; url?: unknown }
  const rawTitle = (typeof raw.title === 'object' && raw.title !== null ? raw.title : {}) as Record<string, unknown>
  const rawBody = (typeof raw.body === 'object' && raw.body !== null ? raw.body : {}) as Record<string, unknown>
  const title: Texts = {}
  const body: Texts = {}
  const langs = brandLangs(brand)
  for (const [i, lang] of langs.entries()) {
    const t = cleanText(rawTitle[lang], MAX_TITLE, false)
    const b = cleanText(rawBody[lang], MAX_BODY, true)
    if (t === null) return { ok: false, error: `title (${lang}) must be text of at most ${MAX_TITLE} characters` }
    if (b === null) return { ok: false, error: `text (${lang}) must be text of at most ${MAX_BODY} characters` }
    if (i === 0 && (!t || !b)) return { ok: false, error: `title and text (${lang}) are required` }
    if (Boolean(t) !== Boolean(b)) return { ok: false, error: `fill both title and text (${lang}), or neither` }
    if (t && b) {
      title[lang] = t
      body[lang] = b
    }
  }
  const link = checkLink(raw.url, brand)
  if (!link.ok) return link
  return { ok: true, value: { title, body, ...(link.url ? { url: link.url } : {}) } }
}

/** What one phone receives: its own language when the promotion has it, else the brand's first language. */
export function promoPayload(promotion: Promotion, lang: PushLang | undefined, brand: CatalogueBrand): PromoPayload {
  const first = brandLangs(brand)[0]!
  const use = lang && promotion.title[lang] && promotion.body[lang] ? lang : first
  return {
    type: 'promo',
    id: promotion.id,
    title: promotion.title[use] ?? '',
    body: promotion.body[use] ?? '',
    ...(promotion.url ? { url: promotion.url } : {}),
  }
}

/** Constant-time password check; false when no password is set. */
export function passwordMatches(given: string | null | undefined, expected: string | undefined): boolean {
  if (!expected || !given) return false
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

export type PushSender = (subscription: PushSubscriptionData, payload: string) => Promise<void>

export interface AdminDeps {
  brand: CatalogueBrand
  promotions: PromotionStore
  queues: QueueStore
  subscribers: SubscriberStore
  /** The reminder list: its phones allowed notifications too (adoptReminderPhones). */
  schedules?: ScheduleStore
  /** PROMO_ADMIN_PASSWORD. */
  password: string | undefined
  /** VAPID_PUBLIC_KEY, so the page can subscribe the phone it is open on for a test. */
  vapidPublicKey: string | undefined
  /** A test to the page's own phone. */
  send: PushSender
  /** A promotion to every phone (PROMO_PUSH_OPTIONS). */
  broadcast: PushSender
  clock?: () => number
  newId?: () => string
  /** Sending time per request; tests shorten it. */
  budgetMs?: number
}

function reply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Phones read at once when adopting reminder phones. */
const ADOPT_CHUNK = 25

/**
 * Puts the phones on the reminder list that aren't on the promotions list yet onto it: they allowed notifications,
 * but haven't opened the app since it started signing phones up for promotions. They have no language yet, so they
 * get the brand's first one until the app sends theirs. Both lists key a phone the same way (endpointKey).
 */
export async function adoptReminderPhones(subscribers: SubscriberStore, schedules: ScheduleStore | undefined, now: number): Promise<number> {
  if (!schedules) return 0
  const [known, reminders] = await Promise.all([subscribers.keys(), schedules.keys()])
  const have = new Set(known)
  const missing = reminders.filter((key) => !have.has(key))
  let adopted = 0
  for (let i = 0; i < missing.length; i += ADOPT_CHUNK) {
    await Promise.all(
      missing.slice(i, i + ADOPT_CHUNK).map(async (key) => {
        const stored = await schedules.get(key)
        if (!stored?.subscription) return
        await subscribers.set(key, { subscription: stored.subscription, updatedAt: now })
        adopted++
      }),
    )
  }
  return adopted
}

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return origin === new URL(req.url).origin
  } catch {
    return false
  }
}

/**
 * /api/admin/promotions. GET: the list, the phone count and the page's settings. POST `{ action, … }`:
 * `save` (new or a draft), `delete`, `test` (to the phone the page is open on), `send` (to everyone: starts
 * delivering at once), `continue` (delivers more of a promotion still sending; the page calls it until done).
 */
export async function handleAdminRequest(req: Request, deps: AdminDeps): Promise<Response> {
  const clock = deps.clock ?? Date.now
  const now = clock()
  if (req.method !== 'GET' && req.method !== 'POST') return reply({ ok: false, error: 'method' }, 405)
  if (req.method === 'POST' && !sameOrigin(req)) return reply({ ok: false, error: 'forbidden' }, 403)
  if (!deps.password) return reply({ ok: false, error: 'not_configured' }, 503)
  const auth = req.headers.get('authorization') ?? ''
  const given = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!passwordMatches(given, deps.password)) return reply({ ok: false, error: 'wrong_password' }, 401)

  if (req.method === 'GET') {
    await adoptReminderPhones(deps.subscribers, deps.schedules, now)
    const [phones, keys] = await Promise.all([deps.subscribers.keys(), deps.promotions.keys()])
    const promotions = (await Promise.all(keys.map((k) => deps.promotions.get(k)))).filter((p): p is Promotion => p !== null)
    promotions.sort((a, b) => b.createdAt - a.createdAt)
    return reply({
      ok: true,
      brand: deps.brand,
      langs: brandLangs(deps.brand),
      storeDomain: storeDomain(deps.brand),
      vapidPublicKey: deps.vapidPublicKey ?? null,
      phones: phones.length,
      promotions,
    })
  }

  const text = await req.text()
  if (text.length > MAX_REQUEST_CHARS) return reply({ ok: false, error: 'too_large' }, 413)
  let body: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null) throw new Error('not an object')
    body = parsed as Record<string, unknown>
  } catch {
    return reply({ ok: false, error: 'bad_json' }, 400)
  }

  const id = typeof body.id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(body.id) ? body.id : undefined
  const found = id ? await deps.promotions.getVersioned(id) : null
  const existing = found?.value ?? null
  // Delivers more of this promotion if it is sending, then says where it stands.
  const deliver = async (promotionId: string): Promise<Response> => {
    await sendPromotions({ ...deps, send: deps.broadcast, clock, only: promotionId })
    const latest = await deps.promotions.get(promotionId)
    if (!latest) return reply({ ok: false, error: 'not_found' }, 404)
    return reply({ ok: true, promotion: latest })
  }

  switch (body.action) {
    case 'save': {
      const parsed = parsePromotionInput(body.promotion, deps.brand)
      if (!parsed.ok) return reply({ ok: false, error: 'invalid', message: parsed.error }, 400)
      if (found) {
        if (found.value.status !== 'draft') return reply({ ok: false, error: 'already_sent' }, 409)
        const updated: Promotion = { id: found.value.id, status: 'draft', createdAt: found.value.createdAt, updatedAt: now, ...parsed.value }
        // Conditional: a Send pressed meanwhile (another tab) must not be turned back into a draft.
        if (!(await deps.promotions.setIfVersion(updated.id, updated, found.version))) return reply({ ok: false, error: 'already_sent' }, 409)
        return reply({ ok: true, promotion: updated })
      }
      if (id) return reply({ ok: false, error: 'not_found' }, 404)
      if ((await deps.promotions.keys()).length >= MAX_PROMOTIONS) return reply({ ok: false, error: 'too_many', message: `Delete old promotions first (at most ${MAX_PROMOTIONS}).` }, 409)
      const created: Promotion = { id: (deps.newId ?? randomUUID)(), status: 'draft', createdAt: now, updatedAt: now, ...parsed.value }
      await deps.promotions.set(created.id, created)
      return reply({ ok: true, promotion: created })
    }
    case 'delete': {
      if (!existing) return reply({ ok: false, error: 'not_found' }, 404)
      if (existing.status === 'sending') return reply({ ok: false, error: 'sending' }, 409)
      await deps.promotions.delete(existing.id)
      return reply({ ok: true })
    }
    case 'test': {
      if (!existing) return reply({ ok: false, error: 'not_found' }, 404)
      const subscription = parseSubscription(body.subscription)
      if (!subscription.ok) return reply({ ok: false, error: 'bad_subscription', message: subscription.error }, 400)
      // One notification per language the promotion is written in, so each can be checked.
      const langs = brandLangs(deps.brand).filter((lang) => existing.title[lang] && existing.body[lang])
      try {
        for (const lang of langs) {
          await deps.send(subscription.subscription, JSON.stringify({ ...promoPayload(existing, lang, deps.brand), id: `test-${existing.id}-${lang}` }))
        }
      } catch (err) {
        if (isGone(err)) return reply({ ok: false, error: 'phone_gone' }, 410)
        console.error('admin-promotions: test send failed', (err as { statusCode?: number })?.statusCode ?? '')
        return reply({ ok: false, error: 'send_failed' }, 502)
      }
      return reply({ ok: true, sent: langs.length })
    }
    case 'send': {
      if (!found) return reply({ ok: false, error: 'not_found' }, 404)
      if (found.value.status !== 'draft') return reply({ ok: false, error: 'already_sent' }, 409)
      await adoptReminderPhones(deps.subscribers, deps.schedules, now)
      const phones = await deps.subscribers.keys()
      if (phones.length === 0) return reply({ ok: false, error: 'no_phones' }, 409)
      // The phone list first, so a promotion marked sending always has one.
      const queue = `${found.value.id}-${randomUUID()}`
      await deps.queues.set(queue, phones)
      const sending: Promotion = { ...found.value, status: 'sending', sentAt: now, updatedAt: now, queue, total: phones.length, cursor: 0, sent: 0, failed: 0, removed: 0 }
      // Conditional: a double press, or a second tab, sends once.
      if (!(await deps.promotions.setIfVersion(found.value.id, sending, found.version))) {
        await deps.queues.delete(queue)
        return reply({ ok: false, error: 'already_sent' }, 409)
      }
      return deliver(found.value.id)
    }
    case 'continue': {
      if (!existing) return reply({ ok: false, error: 'not_found' }, 404)
      return deliver(existing.id)
    }
    default:
      return reply({ ok: false, error: 'unknown_action' }, 400)
  }
}

export interface PromoSendResult {
  sent: number
  failed: number
  removed: number
}

/**
 * Delivers promotions marked `sending` (or just `only`), from where the last run stopped, until done or out of time.
 * Called by the promotions page's requests and by push-send every minute, possibly at the same moment: each
 * promotion is worked on by the sender holding its lease, and every save is conditional on the sender's own last
 * write, so a sender that lost the promotion (lease expired, promotion deleted) stops instead of sending again.
 */
export async function sendPromotions(deps: {
  brand: CatalogueBrand
  promotions: PromotionStore
  queues: QueueStore
  subscribers: SubscriberStore
  /** A phone the push service says is gone leaves the reminder list too, or it would be adopted back. */
  schedules?: ScheduleStore
  send: PushSender
  clock?: () => number
  budgetMs?: number
  /** One promotion only (the page's own). */
  only?: string
}): Promise<PromoSendResult> {
  const clock = deps.clock ?? Date.now
  const start = clock()
  const budget = deps.budgetMs ?? RUN_BUDGET_MS
  const owner = randomUUID()
  const result: PromoSendResult = { sent: 0, failed: 0, removed: 0 }
  const outOfTime = () => clock() - start >= budget

  for (const id of deps.only ? [deps.only] : await deps.promotions.keys()) {
    if (outOfTime()) break
    const found = await deps.promotions.getVersioned(id)
    if (!found || found.value.status !== 'sending') continue
    // Another sender is on it.
    if (found.value.lease && found.value.lease.until > clock()) continue
    let promotion: Promotion = { ...found.value, lease: { owner, until: clock() + LEASE_MS } }
    let version = await deps.promotions.setIfVersion(id, promotion, found.version)
    if (!version) continue
    const queue = (promotion.queue ? await deps.queues.get(promotion.queue) : null) ?? []

    for (;;) {
      const cursor = promotion.cursor ?? 0
      const chunk = queue.slice(cursor, cursor + CHUNK)
      const current = promotion
      let sent = 0
      let failed = 0
      let removed = 0
      await Promise.all(
        chunk.map(async (key) => {
          const phone = await deps.subscribers.get(key)
          if (!phone) return
          try {
            await deps.send(phone.subscription, JSON.stringify(promoPayload(current, phone.lang, deps.brand)))
            sent += 1
          } catch (err) {
            if (isGone(err)) {
              await Promise.all([deps.subscribers.delete(key), deps.schedules?.delete(key)])
              removed += 1
            } else {
              failed += 1
            }
          }
        }),
      )
      result.sent += sent
      result.failed += failed
      result.removed += removed
      const nextCursor = cursor + chunk.length
      const done = nextCursor >= queue.length
      const stop = done || outOfTime()
      const now = clock()
      const next: Promotion = {
        ...promotion,
        cursor: nextCursor,
        sent: (promotion.sent ?? 0) + sent,
        failed: (promotion.failed ?? 0) + failed,
        removed: (promotion.removed ?? 0) + removed,
        updatedAt: now,
        lease: { owner, until: now + LEASE_MS },
        ...(done ? { status: 'sent' as const, finishedAt: now } : {}),
      }
      // Stopping frees the promotion at once for the next sender (the page's next call, or push-send).
      if (stop) delete next.lease
      version = await deps.promotions.setIfVersion(id, next, version)
      if (!version) {
        console.warn('promotions: lost promotion while sending; stopped', id)
        break
      }
      promotion = next
      if (done && promotion.queue) await deps.queues.delete(promotion.queue)
      if (stop) break
    }
  }
  return result
}

import { getStore } from '@netlify/blobs'
import type { KeyValueStore, ScheduleStore, SubscriberStore } from './pushHandlers.ts'
import type { PromoSubscriber, StoredSchedule } from './pushLogic.ts'
import type { Promotion, PromotionStore, QueueStore } from './promotions.ts'
import type { PaidRecord, PaymentStore } from './payments.ts'

/** Orders the payment webhook has heard are paid, by order number. */
export function blobPaymentStore(): PaymentStore {
  const store = getStore('order-payments')
  return {
    get: async (orderNumber) => (await store.get(orderNumber, { type: 'json' })) as PaidRecord | null,
    set: async (orderNumber, record) => {
      await store.setJSON(orderNumber, record)
    },
  }
}

/**
 * A JSON key-value store backed by one Netlify Blobs store. `strong`: reads see the latest write at once (the default
 * is eventual consistency, where a read soon after a write can return the old value for up to a minute).
 */
function blobKeyValueStore<T>(name: string, consistency: 'eventual' | 'strong' = 'eventual'): KeyValueStore<T> {
  const store = getStore({ name, consistency })
  return {
    get: async (key) => (await store.get(key, { type: 'json' })) as T | null,
    set: async (key, value) => {
      await store.setJSON(key, value)
    },
    delete: async (key) => {
      await store.delete(key)
    },
    keys: async () => (await store.list()).blobs.map((b) => b.key),
  }
}

/** The production ScheduleStore, backed by Netlify Blobs. */
export function blobScheduleStore(): ScheduleStore {
  return blobKeyValueStore<StoredSchedule>('push-schedules')
}

/** Every phone that allowed notifications, for promotions (netlify/lib/promotions.ts). */
export function blobSubscriberStore(): SubscriberStore {
  return blobKeyValueStore<PromoSubscriber>('promo-subscribers')
}

/**
 * Promotions, strongly consistent, with conditional writes on the Blobs ETag (`onlyIfMatch`): the page and push-send
 * may write the same promotion at the same moment (see sendPromotions).
 */
export function blobPromotionStore(): PromotionStore {
  const name = 'promotions'
  const store = getStore({ name, consistency: 'strong' })
  return {
    ...blobKeyValueStore<Promotion>(name, 'strong'),
    getVersioned: async (key) => {
      const entry = await store.getWithMetadata(key, { type: 'json' })
      if (!entry) return null
      // Never expected; without an ETag no write could be made safely, so say so rather than act on it.
      if (!entry.etag) throw new Error(`Netlify Blobs gave no ETag for ${name}/${key}`)
      return { value: entry.data as Promotion, version: entry.etag }
    },
    setIfVersion: async (key, value, version) => {
      const result = await store.setJSON(key, value, { onlyIfMatch: version })
      if (!result.modified) return null
      if (!result.etag) throw new Error(`Netlify Blobs gave no ETag after writing ${name}/${key}`)
      return result.etag
    },
  }
}

/** The phone list snapshotted when a promotion is sent (Promotion.queue). Strong, so a run right after Send sees it. */
export function blobQueueStore(): QueueStore {
  return blobKeyValueStore<string[]>('promotion-queues', 'strong')
}

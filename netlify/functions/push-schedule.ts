import { blobScheduleStore, blobSubscriberStore } from '../lib/blobStore.ts'
import { handleScheduleRequest } from '../lib/pushHandlers.ts'

// Also keeps the phone on the promotions list (netlify/lib/promotions.ts).
export default async (req: Request): Promise<Response> =>
  handleScheduleRequest(req, blobScheduleStore(), Date.now(), blobSubscriberStore())

export const config = { path: '/api/push/schedule' }

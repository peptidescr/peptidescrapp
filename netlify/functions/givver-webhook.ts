import { blobPaymentStore } from '../lib/blobStore.ts'
import { toCatalogueBrand } from '../lib/catalogue.ts'
import { GIVVER_WEBHOOK, handleWebhookRequest } from '../lib/payments.ts'

/** Givver's payment events (USA Peptide Depot's live cards). Needs GIVVER_WEBHOOK_SECRET; see netlify/lib/payments.ts. */
export default async (req: Request): Promise<Response> =>
  handleWebhookRequest(req, toCatalogueBrand(process.env.VITE_BRAND), process.env.GIVVER_WEBHOOK_SECRET, blobPaymentStore(), new Date(), GIVVER_WEBHOOK)

export const config = { path: '/api/givver-webhook' }

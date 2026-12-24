import { blobPaymentStore } from '../lib/blobStore.ts'
import { toCatalogueBrand } from '../lib/catalogue.ts'
import { handleWebhookRequest } from '../lib/payments.ts'

/**
 * Payment events for this site's store, from ChargX and from Givver (USA Peptide Depot's live cards), each signed with its
 * own secret: CHARGX_WEBHOOK_SECRET and GIVVER_WEBHOOK_SECRET. See netlify/lib/payments.ts.
 */
export default async (req: Request): Promise<Response> =>
  handleWebhookRequest(
    req,
    toCatalogueBrand(process.env.VITE_BRAND),
    [process.env.CHARGX_WEBHOOK_SECRET, process.env.GIVVER_WEBHOOK_SECRET],
    blobPaymentStore(),
  )

export const config = { path: '/api/chargx-webhook' }

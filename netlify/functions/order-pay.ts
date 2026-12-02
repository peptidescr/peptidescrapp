import { toCatalogueBrand } from '../lib/catalogue.ts'
import { handlePayLinkRequest } from '../lib/pcrPay.ts'

/** A fresh payment link for one of the signed-in customer's unpaid orders (Peptides CR); see netlify/lib/pcrPay.ts. */
export default async (req: Request): Promise<Response> => handlePayLinkRequest(req, toCatalogueBrand(process.env.VITE_BRAND), fetch)

export const config = {
  path: '/api/orders/pay',
  // Asked each time an unpaid order is opened; a few a minute is plenty for one person.
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}

import { toCatalogueBrand } from '../lib/catalogue.ts'
import { handleOrderHistoryRequest } from '../lib/orderHistory.ts'

/** The signed-in customer's past orders, from the store with their token; see netlify/lib/orderHistory.ts. */
export default async (req: Request): Promise<Response> => handleOrderHistoryRequest(req, toCatalogueBrand(process.env.VITE_BRAND), fetch)

export const config = {
  path: '/api/order-history',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}

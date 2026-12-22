import { toCatalogueBrand } from '../lib/catalogue.ts'
import { handleQuoteRequest } from '../lib/checkout.ts'
import { environmentFromContext } from '../../src/lib/environment.ts'

/**
 * The store's total for an order before it's placed (both stores' quotes; nothing is saved): the checkout shows it,
 * with the deal's discount by name, above Place order. Its own path and limit, so checking the total never uses up
 * the order function's few requests a minute.
 */
export default async (req: Request, context: { deploy?: { context?: string } }): Promise<Response> =>
  handleQuoteRequest(req, toCatalogueBrand(process.env.VITE_BRAND), process.env, environmentFromContext(context?.deploy?.context), fetch)

export const config = {
  path: '/api/orders/quote',
  // Asked again when the order changes (items, payment, points and credit, promo code, address), a moment after the last change.
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}

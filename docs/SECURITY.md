# Security

What needs protecting, from whom, and what doesn't need worrying about.

**Protect**
- Customers' details, orders and store sessions.
- The stores' keys and signing secrets: in Netlify only, read only by functions.
- The payment step: a customer must never be sent to a page that isn't the store's or its payment company's.
- The promotions page, which can notify every phone.

**Don't trust**
- Anything from the browser: prices, totals, emails and order numbers are checked by the store, not taken from the app.
- The stores' and payment companies' replies: check their shape, and allow links only to known hosts, https only.
- Webhooks, until the signature and time are checked.
- Backup files and links into the app.

**Trust**
- The stores' servers to decide price, stock, balance and who may see an order.
- The store's Supabase rules for a customer's own rows. Orders are also filtered to the signed-in customer, because a
  store admin's account can read everyone's.

**Rules**
- Logs name what failed and the order number. Never a customer's details, a token, or a payment link's path.
- Card details never touch the app.
- Tracking data stays on the phone, and in the customer's own account when they're signed in.

**Not a concern here:** public keys made to be in the browser (still never written in the repo), and what someone does to
data on their own phone.

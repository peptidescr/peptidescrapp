# UPD and Peptides CR apps

One codebase, two live apps: USA Peptide Depot (`upd`, English) and Peptides Costa Rica (`pcr`, Spanish first). A change
lands on both. `docs/PRODUCT.md`, `docs/DESIGN.md` and `docs/SECURITY.md` say what good means here; read the one that
applies before a change. `NOTES.md` is a long dated log: search it, don't read it whole.

## Check your work

- `npm run check`: types, lint, tests for both brands, then both built apps in a browser. About a minute.
- Git runs the checks itself: the quick ones on commit, all of them on push. Never use `--no-verify`, and never loosen, skip or
  delete a test to get past them.
- A bug fix comes with a test that fails without the fix.
- After any change a customer could notice, use the `verify` skill as well.
- One brand's tests: `VITE_BRAND=pcr npx vitest run`. On Windows run it from `D:/code/peptidescr`, upper-case D.
- Set `VITE_BRAND` to choose the brand. `--mode pcr` alone is not enough: a local `.env` overrides it without a word, and
  you build the same app twice.

## Never

- **Never place an order on staging or live, or tap Place order there.** Staging orders are real and hold real stock. Use
  the pretend store (`STORE_CHECKOUT_MOCK=offline`), or a store's quote (`dryRun`) for prices.
- **Never write an environment variable's value** in code, notes, commits, pull requests or chat. Its name only, even for
  public keys: Netlify fails the build otherwise.
- **Never hard-code a store's numbers** (prices, points, tiers, deals). They come from the store, which can change them.
- **Never change a design, or wording customers see, without the owner's yes.**
- Don't run prettier over existing files.

## How work goes out

- Commit to `staging`; the owner pushes. `main` is live: only by pull request, opened after the owner says yes, and merged
  by the owner once `checks` is green.
- Before opening one, run `/code-review` on the diff.
- Ask when a decision is the owner's. Check facts in the code, the store's reply or the docs, and say which parts are guesses.

## Easy to get wrong

- `netlify/lib` runs on the server and imports from `src/lib` with the `.ts` ending. Never the other way round.
- UPD gives the deal or the volume discount, whichever is better, never both.
- UPD live cards go through its own `/api/checkout/card` and Givver; staging uses ChargX's sandbox. A pass on staging says
  nothing about live cards.
- A payment link is only used if its host is allowed (`isAllowedPaymentUrl` in `netlify/lib/checkout.ts`).
- New text goes in both `src/locales/en.json` and `es-CR.json`. The Spanish is Costa Rican (vos: "Tocá", "Recargá").

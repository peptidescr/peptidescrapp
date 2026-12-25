# UPD (USA Peptide Depot) / Peptides CR

Branded installable PWA — dose logging, mixing calculator, and schedule tracking. No
backend, no accounts; all data stays on-device (IndexedDB via Dexie). See `NOTES.md` for
engineering decisions and `HANDOVER.md` for the client-facing summary.

One codebase, two branded builds, each deployed as its own site on its own subdomain:

| Brand | `VITE_BRAND` | Languages | Look |
| --- | --- | --- | --- |
| USA Peptide Depot | `upd` (default) | English only | forest green, Archivo/Manrope |
| Peptides Costa Rica | `pcr` | Spanish (default) + English | navy/sky blue, Montserrat/Instrument Sans |

Everything brand-specific lives in `src/brand/` (config in `brands.ts`, contact card in
`index.ts`, `tokens.css`/`fonts.css` per brand), `public/<brand>/` (icons, logo, fonts),
and `src/content/legal.ts`. Screens and logic are shared.

## Develop

```sh
npm install
npm run dev:upd   # or dev:pcr  (plain `npm run dev` = upd)
```

## Test / typecheck / lint

```sh
npm run check   # everything below, for both apps

npm test
npx tsc -b
npm run lint
npm run test:e2e   # opens both built apps in a browser; first time: npx playwright install chromium
```

## Before you merge

Work goes to `staging`, then to `main` by pull request, and `main` is what both live apps publish. The same checks run at
every step, whoever made the change, and a failure stops it:

1. **Commit:** types, lint and tests for both apps (`.githooks/pre-commit`, about 40 seconds).
2. **Push:** all of that, then both built apps in a browser (`.githooks/pre-push`, about a minute). GitHub doesn't run them
   again until there's a pull request.
3. **Pull request to `main`:** GitHub runs everything again on a clean machine (`.github/workflows/checks.yml`) and refuses
   the merge until **checks** is green. Nobody can push to `main` directly.

`npm install` switches the first two on. `--no-verify` skips them, but nothing skips the third. If the repo goes private,
GitHub needs a paid plan to keep refusing merges.

The checks never reach a real store, so they can't notice a store or a payment company changing something on its side:
after a change to checkout, place one agreed test order.

## Build

```sh
npm run build:upd   # or build:pcr
npm run preview
```

`npm run build` builds whichever brand `VITE_BRAND` names (default `upd`) — that's what
each Netlify site runs, with `VITE_BRAND` set in the site's environment.

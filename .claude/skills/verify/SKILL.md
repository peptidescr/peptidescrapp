---
name: verify
description: Check a change by using both built apps in a real browser and trying to break it. Use after any change a customer could notice, and before opening a pull request.
---

Show the change works in the running app, on both brands. No real store is reached: the browser tests use a pretend one
and block every other site. Never test by ordering on staging or live.

1. Run `npm run check`. If it fails, fix the cause. Never loosen, skip or delete a test to get past it.
2. Read the diff and list what a customer would see or do differently.
3. Write a temporary test, `e2e/try.spec.ts`, that does those things. `e2e/helpers.ts` has `finishSetup` (signed in, past the
   setup), `tab`, `text` (the app's own words, by key) and `test`, which fails if the app throws. `e2e/app.spec.ts` shows how to
   reach checkout. Run it with `npx playwright test try`.
4. Then try to break the change. Pick what fits:
   - empty, very long and nonsense input; a decimal comma
   - the same button tapped twice, fast
   - reload halfway; the phone's back button
   - the store slow, failing, or answering something odd (`page.route`)
   - Spanish on Peptides CR, where text runs longer; the dark theme
5. Take screenshots with `page.screenshot` and look at them.
6. If it found a bug, fix it and keep that case as a real test. Delete `e2e/try.spec.ts`.

Report what you did, what happened on each brand, and what you couldn't check. The pretend store can't show that a real
store, Givver or ChargX still answers the same way: say so if the change touches orders or payment.

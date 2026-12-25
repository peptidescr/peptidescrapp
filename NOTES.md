# NOTES

Running log of decisions and things the client needs to weigh in on. Newest at top.

## 2026-09-20 — Design pass: logo-derived palette, Montserrat, one app bar, Home and cards restructured

Brief: make every screen sleeker, more minimal, and properly on brand. Audited all screens in
both themes at 390px before changing anything. What was wrong: the app was neutral black + a
generic light blue while the brand is deep royal blue; headlines were Fraunces (a serif inherited
from the PeptIQ reference — the logo's own lettering is a heavy geometric sans); white text on the
light-blue button was 2.9:1 contrast; every screen spent a 64px band on floating buttons plus a
logo icon plus a title; Home opened with a hero, three quick-action tiles, a checklist and a streak
card *before* the dose you have to act on (~2,350px tall); dose cards, protocol cards and history
rows were all heavily nested/boxed; tracked-caps labels and `→` suffixes everywhere.

**Palette (`tokens.css`)** — sampled pixel-for-pixel from `logo-full.png`: navy `#102c76`, royal
`#2852a6`, glyph sky `#43b1fe→#a8dffd`, flag red `#c62429`. Dark surfaces are that navy taken
almost to black (`#060b1a` page / `#0d1530` card / `#1b2650` border), accent is the glyph's sky
blue. Filled controls now carry a deep-navy label (`--brand-primary-fg`, new) instead of white:
~8:1 vs 2.9:1. Light mode keeps the client site's `#046bd2`. The flag red is deliberately *not* a UI
colour, so it can't be read as an error. `--brand-hero` is the logo's own field as a gradient,
used on the Home hero and the calculator result. `theme-color`/manifest updated to `#060b1a`.

**Type** — Montserrat (the logo's face; 38 KB variable, self-hosted, precached) replaces Fraunces
for display; Instrument Sans stays for body. Net −90 KB of fonts. **Reverses the earlier PeptIQ-derived
serif choice** — to undo, restore the two `fraunces-*.woff2` files from git and the `--font-display`
token.

**Shell** — `AppBar` (new) replaces `FloatingSettingsButton` + `FloatingThemeToggleButton`: logo mark
left, theme + settings right, once, on every screen. Settings is still pinned to the top as the
client asked; it just no longer floats over content or forces a blank band. `AppHeader` lost its
per-screen logo icon; sub-view titles wrap instead of truncating (fixes the "Start from a template or
go cu…" title).

**Home** — order is now hero → catch up → next up → checklist → backup nudge → recent. The hero is
the one memorable element: logo-field gradient, faint molecule watermark, and a **dose chain** (one
node per dose today, lit as each is logged) replacing the progress bar and two stat tiles. Streak
moved into the hero footer. Dose cards (`DoseCard`, replacing `DoseCardBody`) are status + time,
name + dose, Taken/Skipped — tone (missed/due/upcoming) is the only thing that changes their look.
**Removed, all restorable from git:** quick-action tiles (duplicated the tab bar), "Active
protocols" list (duplicated the Protocols tab), separate streak card, per-card stats row and "view
protocol →" link (the name row is now the link), and the Next-up swipe carousel (now a plain
stack — a hidden second card is worse than a longer list). Several of these were PeptIQ-parity
items requested earlier; flagging since it reverses those requests.

**Other screens** — Protocols: pills/nested tile → one meta line + footer row; paused/missed badges
only when true; "∞ Ongoing" pill dropped. History: day-grouped, one card per day, hairline rows
(new `history.yesterday`). Settings: headings above cards, Language + Appearance merged into one
Preferences card, reordered preferences → reminders → data → about. Calculator: the result is now
the brand surface with the two draw numbers set large; dashed-underline label → help icon.
Onboarding: primary action pinned to the bottom of every step, logo hero on step 1, back-chevron
slot reserved so the progress bar stops shifting, the lone sparkle replaced by a compound → dose →
schedule diagram; identical sparkle icons on templates removed. New `ui/segmented.tsx` replaces five
hand-rolled toggles. 15 orphaned i18n keys removed (parity 270/270).

**Verified** — `tsc -b` clean; 155/155 tests; `npm run build` OK (Montserrat in the 21-entry
precache); live headless-Chrome pass over every screen and flow at 390px and 320px, English and
Spanish, dark and light, zero horizontal overflow. Two real 320px/Spanish defects caught that way
and fixed (hero footer wrapping; "U-/100" breaking mid-token in the calculator result).
`eslint src` **ran to completion in ~5s here** (the 2026-09-19 entry says it hung) and reports one
error, `App.tsx:143 react-hooks/set-state-in-effect` — it is in the committed HEAD too, from the
light-mode work, and untouched by this pass. One pre-existing React dev warning ("function components
cannot be given refs", `ui/dialog.tsx` `DialogOverlay`) fires when any Dialog opens.

**Not done / for the owner:** History's `doseLabel` formats by the *compound's* default unit, so a
250 mcg BPC-157 protocol logs as "0.25 mg" in History while Protocols says "250 mcg" — a real
inconsistency, not a design issue, left alone. The PWA splash colour is still baked at install
(`#060b1a`). `HANDOVER.md` still describes the floating buttons, PeptIQ card layout and Fraunces.

## 2026-09-19 — Part 1 of the light-mode/settings-IA/nav plan: light mode + a quick theme toggle

Scope was deliberately narrow: Part 1 only (`~/.claude/plans/golden-roaming-hickey.md`) — the
light-mode mechanism, its 5 hardcoded-colour fixes, persistence, flash prevention, and a
switcher in Settings. Parts 2 (settings IA) and 3 (navigation/back button) are untouched.
Mid-task the project owner asked for one small addition on top: a second floating button
next to the settings gear that quick-toggles light/dark directly — folded into this same
pass rather than treated as separate work.

**Mechanism.** `tokens.css`'s single `:root` block stays the dark base; a new
`:root[data-theme='light']` block overrides it, reviving exactly the values the file's own
header comment had kept since the dark-only decision (primary `#046bd2`, ink `#1e293b`,
surface `#ffffff`/`#f0f5fa`, border `#d1d5db`, warn `#b0672a`/`#fbf1e7`, destructive
`#dc2626`/`#ffffff`) — not a fresh palette. Overridden at the `--brand-*` layer (plus the
un-prefixed `--destructive`/`--destructive-foreground`, which live in the same `:root`
block), never `--color-*` — `index.css`'s `@theme` block is not `@theme inline`, so every
semantic token is `var(--brand-*)` and re-resolves for free. That's what makes the 3
call sites that read `--brand-*` names directly (the warn banners in HomeScreen/
NotificationPanel/CalculatorScreen, and `active:bg-brand-primary-dk` in
`button-variants.ts`) correct in light mode without touching those files at all.
**Landmine hit while writing the light block's comment**: the literal sequence
`--brand-*/--destructive*` inside a `/* */` comment contains `*/`, which closes a CSS
block comment early — Tailwind's build then tried to parse the rest of the comment as real
CSS and failed with a genuinely confusing "Unterminated string" error pointing at
`index.css` (the entry file), not `tokens.css` (the actual source). Bisected by
binary-searching a trimmed copy of the file outside git until the exact substring was
isolated. Fixed by adding a space (`--brand-* / --destructive*`). Worth remembering: never
let `*/` occur literally inside a CSS comment, including accidentally via adjacent tokens.

**Resolution.** JS always resolves to a concrete `data-theme="light"|"dark"` on `<html>`,
never `"system"` — `src/lib/theme.ts` is pure logic (`resolveTheme`, `applyTheme`,
`subscribeToSystemTheme`), kept separate from React specifically so it's unit-testable
under this repo's `environment: 'node'` vitest config (no jsdom — `applyTheme`/
`subscribeToSystemTheme` no-op safely without a DOM, tested explicitly). `ThemeMode`
(`'light' | 'dark' | 'system'`) lives in `units.ts` next to `Locale`/`SyringeType`;
`Settings.theme` in `db.ts` is optional (no Dexie version bump — `settings: 'id'` only
indexes the key). `App.tsx` wires it: one effect applies `resolveTheme(settings.theme ??
'system')` whenever the stored mode changes, another subscribes to
`matchMedia('(prefers-color-scheme: dark)')` while in `'system'` mode so the app follows
the device live without a reload.

**A real flash-of-wrong-theme bug, caught only by the live CDP pass, not by
tsc/vitest/build.** The first version of the `App.tsx` effect fell back to `'system'`
whenever `settings` was still `undefined` (Dexie's first read hadn't resolved yet) —
that's a *guess*, and for a beat it actively overwrote index.html's already-correct
pre-paint `data-theme` with the guessed value before the real stored value arrived a
moment later. Verified via a `Page.addScriptToEvaluateOnNewDocument` script that attaches
a `MutationObserver` to `<html>`'s `data-theme` attribute at document-start (before
`documentElement` even exists — the script has to wait for it) and timestamps every
change with `performance.now()`. With `theme: 'light'` stored, the timeline showed
`light` (51ms) → `dark` (114ms) → `light` (167ms) — a real, ~60ms flash to the wrong
theme, entirely caused by my own new code. Fixed by making the effect a genuine no-op
(not a guessed default) while `settings` is `undefined`: `const themeMode = settings ?
(settings.theme ?? 'system') : undefined`. Re-verified with the same MutationObserver
timeline — zero wrong-theme entries in either direction afterward. This is exactly the
kind of bug this repo's "live verification is mandatory" discipline exists to catch.

**Flash prevention (the mechanism itself, once the bug above was fixed).**
`localStorage['peptidescr:theme']` is a synchronous cache of the *resolved* theme, written
on every `applyTheme()` call — the first `localStorage` usage anywhere in `src/`. A small
inline classic `<script>` in `index.html` (before the deferred `type="module"` script)
reads it and sets `data-theme` before anything paints, falling back to
`matchMedia('(prefers-color-scheme: dark)')` if nothing's stored yet, and also
pre-paints the `theme-color` meta tag. Dexie stays the source of truth throughout;
localStorage is only ever a pre-paint cache. **Importing a backup can change `theme`**
(`buildBackupPayload`/`importBackupPayload` spread the whole settings row) — without a
fix, the localStorage mirror would go stale until the next explicit theme change, painting
the old cached theme once on the next cold start. `backup.ts`'s `importBackupPayload` now
calls `applyTheme(resolveTheme(payload.settings?.theme ?? 'system'))` right after the
transaction commits. Verified live: built a synthetic backup JSON with `theme: 'light'`
while the app was in dark mode, drove the real hidden `<input type=file>` via a
`DataTransfer` (not a mocked import call) and clicked through the real "Replace my data"
confirm dialog — `data-theme`, the localStorage mirror, and Dexie's row all flipped to
`light` immediately, and a subsequent cold reload painted `light` with no flash.

**The 5 hardcoded colours, all fixed:**
- `ui/switch.tsx` — the thumb was a literal `bg-white`, invisible against a light-grey
  unchecked track in light mode. Changed to `bg-foreground` (unchecked) /
  `bg-primary-foreground` (checked, always white, matches the always-saturated-blue
  checked track) — both semantic tokens, not new hardcodes. In dark mode `--foreground`
  is near-white anyway, so the checked/unchecked look is unchanged there; in light mode
  it's dark ink, which is what actually fixes the contrast. Screenshotted both ways.
- `ui/option-card.tsx` — the icon badge was `bg-primary/20` (selected) vs `bg-accent`
  (unselected), which collapse to nearly the same colour in light mode partly because the
  *card itself* becomes `bg-accent` when selected, so a translucent `primary/20` badge sits
  on a background already tinted with the same colour family. Changed selected to a solid
  `bg-primary` fill with `text-primary-foreground` icon, vs. the unselected soft
  `bg-accent`/`text-primary` — a solid-vs-tint contrast holds at any palette, not just the
  one it was tuned for. Note: the only current call site (`OnboardingScreen`'s language
  step) doesn't pass an `icon`, so this fix has no live rendering surface today — still
  correct and now safe for whenever a future caller does pass one.
- `components/DoseCard.tsx` — the missed/overdue glow (`shadow-[0_0_24px_-8px_var(--destructive)]`)
  only reads as "lit" on true black. Moved to a `--destructive-glow` CSS variable defined
  in both `:root` blocks: the dark block keeps the exact original glow, the light block
  swaps it for a crisp 1.5px ring plus a soft tinted drop shadow. `DoseCard.tsx` just
  reads `shadow-[var(--destructive-glow)]` — no JS branching needed.
- `screens/HomeScreen.tsx` — the notification badge's `text-white` (on a `bg-brand-warn`
  fill) bypassed the semantic layer. Changed to `text-primary-foreground`, the existing
  always-white semantic token, so a palette edit has one fewer place to hunt for.
- `index.html` — the static `theme-color` meta is now updated on every `applyTheme()` call
  (`#f0f5fa` light / `#000000` dark, mirroring `--brand-surface-2`), plus set once more
  synchronously by the pre-paint script so the status-bar colour doesn't lag a beat behind
  first paint either.

Also fixed while in the area: `button-variants.ts` had `focus-visible:ring-offset-2` with
no `ring-offset-color`, so Tailwind's default white ring-offset drew a bright halo around
every focused button — invisible on the previous all-black page, which is exactly why it
had never been noticed. Added `ring-offset-background`. And unified the dialog scrim
opacity: `sheet.tsx` used `bg-black/60` while `dialog.tsx`/`alert-dialog.tsx` used `/50`;
changed `sheet.tsx` to `/50` to match. Left alone per the plan: the WhatsApp brand green in
`SettingsScreen.tsx` and the black scrim colour itself (conventionally dark in both
themes).

**Settings switcher.** New `AppearanceSection` in `SettingsScreen.tsx`, same hand-rolled
segmented-control markup `LanguageSection` already uses (not a new primitive — that's
explicitly Part 2's job), three options Light/Dark/System, `'system'` the default with no
stored preference. Same persist-then-apply-side-effect shape as `LanguageSection`:
`await updateSettings({ theme }); applyTheme(resolveTheme(theme))`.

**The quick-toggle addition (mid-task request).** A second floating button,
`FloatingThemeToggleButton.tsx`, next to the settings gear — same size-11/rounded-full/
border-border/bg-card/shadow-lg treatment, Sun/Moon icon reflecting the *resolved* theme
(not the raw mode, since those differ under `'system'`). `FloatingSettingsButton` had its
own `fixed right-4 top-[...] z-30` positioning removed so a new shared wrapper in
`App.tsx` owns positioning for both as a matched pair (`gap-2`, toggle first/left, gear
second/right) — nesting a second `fixed` element inside would have broken the flex gap
entirely, since `fixed` takes an element out of flow regardless of its parent. A tap is a
straight two-way flip (never the three-way control — that stays in Settings), always
setting an explicit choice through the exact same `updateSettings({ theme })` +
`applyTheme` path the Appearance section uses, so Dexie's live query keeps both in sync
automatically with no extra plumbing. Verified live both directions: tapping the button and
reloading showed the Settings segmented control land on the matching option; picking
"Claro" in Settings and returning to Home showed the floating button's icon switch to Sun.
Hidden on the Settings tab itself (same rule as the gear), since the full three-way control
is already visible there.

**Known limitation, not solved (inherent to PWAs, not an oversight):** the manifest's
`background_color`/`theme_color` (`vite.config.ts`) and iOS's
`apple-mobile-web-app-status-bar-style` (`index.html`) are baked at build/install time and
can't follow a runtime toggle. A light-mode user still gets a black splash screen on cold
launch. Worth telling the client plainly.

**Verification.** `npx tsc -b`, `npx vitest run` (123/123, up from 117 — 6 new tests in
`src/lib/theme.test.ts`), and `npm run build` all clean. i18n parity: flattened both locale
files to dotted keys and diffed — **242/242**, up from 237/237 by 5 new keys
(`settings.appearance.{title,light,dark,system,quickToggle}`), added as one new nested
object (not a flat key beside a sibling object — avoids the documented shadowing
landmine). `npx eslint .` could **not** be run to completion in this environment — every
invocation hung indefinitely (13+ minutes, zero output) rather than erroring or finishing.
Root cause not investigated, per standing direction from the project owner on a separate,
already-discussed matter. Did not touch `eslint.config.js`; killed the two stuck
invocations as ordinary cleanup and moved on.
Everything else that normally rides alongside lint (tsc, tests, build) is clean, so this is
the one box left unchecked, for a pre-existing reason unrelated to this work.

Live verification: headless Chromium via raw Node WebSocket + CDP (`--headless=new
--remote-debugging-port --no-sandbox --disable-gpu`), `vite preview` on a throwaway port,
service worker unregistered and the `peptidescr` IndexedDB deleted before every fresh
pass. Confirmed: no flash with `theme: 'light'` stored (see the bug above — now clean);
`system` mode follows `Emulation.setEmulatedMedia('prefers-color-scheme')` live in both
directions without a reload; Home/Calculator/Protocols/Settings walked at 390px in both
themes with zero console errors/exceptions; the protocol form's `Switch` and Settings'
segmented control screenshotted in both themes and visually reviewed (dark-ink thumb on
light-grey track in light mode, near-white thumb on dark track in dark mode — both clearly
legible); the theme switcher and quick-toggle both persist correctly across a reload; all
throwaway vite-preview/chromium processes killed by exact PID afterward (matched via the
unique scratchpad `--user-data-dir` path, not a broad pattern).

**For the project owner to specifically review:** the plan's own risk note says light mode
"touches every screen visually even though it changes little code" — screenshots were
reviewed for Home, Calculator, Protocols (list + empty state), the protocol form, Settings,
and onboarding's language step, in both themes, and everything read correctly to me, but a
human designer's eye on the actual device is still worth it before shipping, particularly
the amber warn family and the new destructive ring/tint on light (never battle-tested
against a real missed-dose card, since seeding one wasn't in scope for this pass).

## 2026-09-19 — Two bug fixes: calculator checklist never checking off, onboarding language not switching live

Two small, unrelated fixes requested alongside the light-mode/settings-IA/nav plan work.

**Home's "Try the mixing calculator" checklist item never checked off.**
`Settings.hasUsedCalculator` already had a read side — `computeGetStartedSteps` in
`homeData.ts` uses it to mark that checklist row done — but no write side existed
anywhere in the codebase; nothing ever set it to `true`. Fixed in
`CalculatorScreen.tsx`: a `useEffect` now sets `hasUsedCalculator: true` the first time a
valid mix result is produced (guarded so it only writes once, not on every keystroke or
render). Adding the effect required restructuring the component slightly, because the
existing `if (!compound) return null` early return sat *before* where the new hook needed
to go — hooks must run unconditionally on every render, so the `result`/`error`
computation is now guarded by `if (compound) { ... }` instead of relying on the early
return, and the return itself moved below the new `useEffect`. Verified live via
headless-Chromium/CDP: seeded a protocol directly into IndexedDB, opened Calculator,
confirmed `settings.hasUsedCalculator` flips `undefined → true` in IndexedDB the moment a
result renders, and Home's checklist count increased accordingly on the next screen.

**Onboarding's language-selection step stayed in Spanish even after tapping English.**
`LanguageStep` (`OnboardingScreen.tsx`) persisted the new locale via `updateSettings` but
deferred the actual `i18n.changeLanguage()` call to the step's Continue button handler,
so the step's own heading, option labels, and Continue button stayed in the
just-abandoned language until the user had already moved past it. Fixed: `handleSelect`
now calls `i18n.changeLanguage()` immediately on tap, same as `updateSettings`. Verified
live: tapping "English" now visibly flips the step's own `h1` from "Elegí tu idioma" to
"Choose your language" and the Continue button label updates in the same tap, before
advancing.

## 2026-09-19 — Finish and commit the onboarding rebuild (Part 4 of the light-mode/settings-IA/nav plan)

This closes out work a previous session left written but uncommitted: the onboarding
wizard rebuilt from 5 steps to 6 (**Language → How it works → Legal → Install →
Notifications → First protocol**), plus a real fix for a cancel-exits-onboarding bug.
Nothing here is a redesign — it's finishing, verifying, and committing what was already
built, per Part 4 of the current plan (`~/.claude/plans/golden-roaming-hickey.md`); Parts
1–3 (light mode, settings IA, back-button navigation) are separate follow-on work.

**What the wizard changes, and why:**

- **New step 2, "How it works"** (`onboarding.howItWorks.*`): one row per real tab
  (Calculator/Protocols/Home/History), same lucide icon each tab uses in `TabBar`, so the
  preview maps 1:1 onto the navigation the user is about to land on. Lives in a new
  `HowItWorksList` component so the content has exactly one copy — also reused by a new
  "How it works" section in Settings (`SettingsScreen.tsx`, opens the same list in a
  `ui/sheet.tsx` Sheet), so it's a revisitable reference, not a one-time thing you can
  only half-read on your way past it.
- **`onboardingCompletedAt` replaces `legalAcceptedVersion` as the "has onboarding run"
  signal** (`db.ts`, `App.tsx`). The old flow conflated two different questions into one
  comparison — whether onboarding had ever finished, and whether the accepted legal
  wording was current — which had two real consequences: quitting the wizard partway
  through (after the legal step but before finishing) meant the app treated onboarding as
  done forever, and any future `LEGAL_VERSION` bump would silently re-run the *entire*
  wizard (language, install, notifications, first protocol) just to get a re-acceptance
  of updated wording. `onboardingCompletedAt` is now set exactly once, only by the
  wizard's own completion (save a protocol, or explicitly skip); `legalAcceptedVersion`
  goes back to meaning only what it says. A standalone `LegalGate` (exported from
  `OnboardingScreen.tsx`, no wizard chrome) is what `App.tsx` shows instead when someone
  who's already onboarded needs to re-accept a bumped legal version. `App.tsx`'s gate is
  now `'loading' | 'onboarding' | 'legalReaccept' | 'app'`, and it backfills
  `onboardingCompletedAt` for anyone already sitting on `legalAcceptedVersion ===
  LEGAL_VERSION` from the old flow, so nobody who's already onboarded gets sent through
  the wizard again — verified live, see below.
- **The actual bug fix**: `ProtocolForm` (`ProtocolsScreen.tsx`) only ever had one notion
  of "back" — `onDone`, correct for the real Protocols screen where cancel and save both
  just return to the list. Onboarding's first-protocol step reused the same form for
  picking a template then filling it in, and wired that same `onDone` to the form's back
  button — so tapping Cancel after picking a template didn't return you to the template
  picker, it **finished onboarding outright** (jumped straight to Home, protocol
  unsaved). Fixed with a new optional `onCancel?: () => void` prop (defaults to `onDone`,
  so the real Protocols screen is unaffected) that onboarding now points back at the
  picker instead. Confirmed fixed live, both at 390px and 320px — see below.

**Verification performed** (the previous session had gotten as far as `tsc`/`vitest`/
`build` all clean and stopped there — lint and live verification never ran):

- Re-ran `npx tsc -b`, `npx vitest run` (117/117), `npm run build` — all still clean.
- `npx eslint .` **timed out at 30s again** (exit 124) — a pre-existing environment issue
  unrelated to this diff (already discussed and settled elsewhere, not re-investigated
  here). Relied on `tsc` plus the manual/live review below in its place.
- i18n parity: flattened both locale files to dotted keys and diffed the sets —
  **237/237**, zero keys on either side only, matching the count already recorded before
  this session started.
- **Live verification, real headless Chromium over CDP** (`/usr/bin/chromium
  --headless=new`, raw Node `WebSocket` scripts — no Playwright/Puppeteer — against a
  `vite preview` build on a throwaway port; both processes started and killed by their
  own PIDs, never by a name pattern). Service worker unregistered and the `peptidescr`
  IndexedDB database deleted before every fresh pass, per this project's standing rule
  that a stale SW has masked fixes here before. Three passes, 59 assertions total, all
  passing, **zero console errors in any pass**:
  1. **390px, fresh install, full wizard walk**: Language → How it works (all 4 rows'
     copy and all 4 icons confirmed present) → Legal → Install → Notifications → First
     protocol. Picked a template, confirmed the form pre-filled from it, tapped Cancel,
     confirmed it returns to the **template picker** (not Home) — the exact bug above.
     Backed out further to the intro sub-step, then tapped **Skip**, confirmed the wizard
     exits to the main app shell and `onboardingCompletedAt` is now set in IndexedDB.
  2. **Backfill path, 390px**: cleared SW/IDB, let a fresh row get created, then wrote
     `{legalAcceptedVersion: 1, legalAcceptedAt: <iso>}` directly into IndexedDB with no
     `onboardingCompletedAt` (simulating an install from before this change) and
     reloaded. Confirmed onboarding does **not** run — lands straight on Home — and that
     `onboardingCompletedAt` gets backfilled into the same IndexedDB row without
     disturbing the original `legalAcceptedVersion`/`legalAcceptedAt`. From that
     onboarded state, opened Settings → "How it works" → Sheet, confirmed all 4 rows
     (correct copy, 4 icons) — the identical content and component the wizard step uses.
  3. **320px, fresh install, same full wizard walk** (including the cancel-to-picker
     check and Skip) — same 22 assertions, all passing, no horizontal overflow
     (`scrollWidth` vs `clientWidth`) at any step.
  - One real scripting bug caught and fixed along the way, worth recording since it's a
    trap the next CDP pass could hit too: a helper that grabbed `document.body.innerText`
    truncated at 800 characters by default. The How-it-works Sheet is portaled to the end
    of `<body>`, after the whole Settings screen's own content, so its text landed past
    the truncation point and every assertion about its contents initially read as a false
    "not found" even though the DOM (and a direct icon-count query) confirmed it had
    rendered correctly. Not an app bug — a harness one — fixed by raising the slice limit
    for that check.

Commit is scoped to exactly the files the previous session had modified/added
(`App.tsx`, `db.ts`, both locale files, `OnboardingScreen.tsx`, `ProtocolsScreen.tsx`,
`SettingsScreen.tsx`, `HowItWorksList.tsx`) plus this entry and a short `HANDOVER.md`
note — nothing from the untracked `public/brand/peptidescrlogo.jpeg` (unrelated, left
untouched) and nothing from the rest of the plan (light mode / settings IA / back button),
which land as their own separate commits.

## 2026-09-05 — Stage 1 of the PeptIQ parity plan: design system

First of three stages (design system → per-page feature parity → onboarding rebuild). This
one is deliberately all foundation and no new features, so the look can be reviewed before
anything is built on top of it.

**PeptIQ research, this time from their actual web app** (`app.peptiq.io`), not just App
Store screenshots. Two findings changed what we did:

- Their web app is **Expo / React Native Web** — the same codebase as their phone app,
  styled with NativeWind, i.e. literal Tailwind classes. So their design translates almost
  directly into ours, and their App Store screenshots are a faithful web reference.
- Their palette is **Tailwind's own neutral scale**: page `#000000`, card `#171717`,
  border `#262626` (sampled from their shipped screens). Ours was a near-black
  `#0a0a0b`/`#19191c`/`#2a2a2e` — close enough to look accidental rather than intentional.
  Now matched exactly, with the client's blue kept as the accent where they use gold.
- Their type is **Fraunces** (display serif) + **Instrument Sans** (body), confirmed from
  their stylesheet. Adopted both.

**Fonts are self-hosted, not CDN-loaded** (`public/fonts/`, `src/styles/fonts.css`). A CDN
font is the one asset that would silently fall back to a system face exactly when the user
is offline — which for an offline-first PWA is the case we care most about. Workbox's
`globPatterns` already covered `woff2`, so they precache automatically: the build's
precache count went 15 → 19 entries, which is the confirmation that they ship inside the
service worker. Both families are variable fonts, so one file per unicode-range covers
every weight — four files, ~168 KB total, rather than twelve static instances.

**`font-display` is applied to headline slots only** — screen titles, Home's greeting,
empty-state titles, dialog/sheet titles, onboarding questions. Never to numbers, labels, or
body copy: a serif set at 11px in a stat row just looks like a rendering bug.

**Four header patterns became one** (`AppHeader`). There were previously: `ScreenHeader`
(brand icon + text-xl), Home's hero title (text-2xl), and hand-rolled
"Cancel / title / invisible w-16 spacer" bars inside both `ProtocolForm` and
`HistoryEditForm` (text-lg, no brand mark at all — so entering a sub-view silently dropped
the branding). Sub-view mode went through two attempts worth recording: a
`grid-cols-[1fr_auto_1fr]` centred title still drifted 26px at 320px, because Spanish's
"Cancelar" is wider than the column it was allotted. Replaced with an icon-only back
chevron + left-aligned title — the standard mobile pattern, which survives any label length
in any language and needs no measuring. The cancel wording lives on as the button's
`aria-label`.

**New primitives**: `ui/input.tsx` (the identical 130-character class string had been
copy-pasted into six places, so a radius change meant six edits and inevitable drift),
`ui/progress.tsx`, `ui/option-card.tsx` (PeptIQ's icon-badge + label + description + radio
row — the component that makes their onboarding feel considered, because every choice gets
a sentence explaining what picking it means), and `ui/sheet.tsx` (a height-capped,
independently-scrolling bottom sheet, distinct from `ui/dialog.tsx` which is sized for
short confirms). The last two are unused until Stages 2 and 3 — built now because they're
part of the design system, not of any one screen.

`OptionCard` is a real `<button>` with `aria-pressed` rather than a styled `div`: the
existing ad-hoc pickers signalled selection with colour alone, which tells a screen-reader
user nothing.

**Spacing**: page roots all converge on `gap-6 px-4 pb-6 pt-4` (they were a spread of
gap-4/5/6 and pb-6/pb-10). Form sub-views deliberately keep the tighter `gap-5` field
rhythm — that difference is intentional; the drift between *page* roots was not.

Also fixed a small visible glitch spotted while verifying: "+ Agregar otra hora" rendered a
doubled plus, because the locale string carried a literal "+" next to a `Plus` icon.

**Verified live** (headless Chromium/CDP against a production `vite preview`, service
worker and IndexedDB cleared first): `document.fonts` reports both families loaded, `<h1>`
computes to Fraunces, `body` computes to Instrument Sans and `rgb(0, 0, 0)`; walked
onboarding → Home → Calculator → Protocols → History plus the protocol form at 390px and
320px with zero console errors and no horizontal overflow. Regression clean: 83/83 tests,
typecheck, lint, build; i18n parity 187/187.

## 2026-08-28 (later still) — Settings as a floating top button; a real notification panel

Client's follow-up, explicitly asking for full parity even where it means adding
features: (1) Settings should be a floating button pinned to the top of the screen,
staying put while the page scrolls underneath it, not a nav-bar icon; (2) the
notification bell should actually do something, PeptIQ-style.

**Floating Settings button** (`FloatingSettingsButton.tsx`): `position: fixed`, top-right,
rendered once in `App.tsx` so it's present on every screen — not per-screen, and not part
of `TabBar`. Hidden while already on the Settings screen (no reason to navigate to
Settings from Settings). `TabBar` goes back to its original four labelled tabs; `Tab` the
type still includes `'settings'` as a valid screen, `TabBar` just no longer offers a way
to reach it. The app's outer content wrapper (`App.tsx`) now reserves
`calc(env(safe-area-inset-top) + 4rem)` of top padding so no screen's own header content
(the hero card's logo row, each `ScreenHeader`) ever sits under the fixed button — checked
at 320px specifically, since that's the tightest fit (Calculator's two-line title comes
closest but still clears it).

**Notification panel** (`NotificationPanel.tsx`): we don't have a screenshot of PeptIQ's
actual notification screen — only their home card's bell + unread badge — so this is a
from-scratch, honest equivalent rather than a copy: a bottom-sheet dialog (reusing the
existing `Dialog` primitive, which was already sheet-shaped on mobile) listing everything
that actually needs attention right now, fully actionable in place:

- A "turn on notifications" nudge when the browser supports it and permission hasn't been
  asked yet (or the iOS-specific "install first" note), reusing the exact same capability
  check Settings already used — no divergent copy between the two places.
- The backup nudge, if it's been a while (same condition Home already used).
- Every due/missed occurrence across active protocols, rendered as the *exact* same card
  component Home's Catch-up section uses (`DueCard`, now shared, not duplicated) —
  Taken/Skipped work right there in the panel, live-updating through the same Dexie
  `liveQuery` everything else here uses, closing no dialog, requiring no extra step.
- An empty state ("Estás al día") when none of the above apply.

The bell's badge is a real count (dueItems + backup nudge + notification nudge, capped at
display "9+"), not a fabricated unread number — replaces the small "needs attention" dot
from the previous pass, which is now redundant with a real count available.

**Refactor that fell out of this:** `LogButtons`, `DoseCardBody`, and `DueCard` moved out
of `HomeScreen.tsx` into a shared `src/components/DoseCard.tsx`; `contextOf`,
`loggedTimesFor`, `computeStreakDays`, `computeDueItems`, and `computeShowBackupNudge`
moved into a shared `src/lib/homeData.ts`. Both Home and the notification panel now call
the same functions and render the same components — no risk of the two silently
disagreeing about what counts as "due" or how a streak is counted.

**Verified live** (fresh headless Chromium instance + a clean `vite preview` on a
throwaway port, separate from the dev server so as not to disturb it — see the
"mishap" note below): confirmed the floating button is genuinely `position: fixed` (same
screen coordinates before and after scrolling), confirmed it disappears specifically on
the Settings screen, confirmed no overlap with any screen's own header at 320px/390px.
Confirmed the bell's badge count (seeded one due protocol + a fresh browser profile with
no notification permission yet + no backup ever run → badge read "3"), opened the panel,
confirmed all three items rendered correctly, tapped Taken on the due item from inside
the panel, and confirmed both the panel (item removed) and the badge (3 → 2) updated
live without closing/reopening anything. Zero console errors throughout. Full regression
clean: 83/83 tests, typecheck, lint, build; i18n parity 187/187.

**Process mishap, corrected, worth recording:** while starting a throwaway `vite preview`
instance on a separate port for this verification, a `pkill -f "vite$"` intended to stop
a stray dev-server process from earlier testing instead matched and killed the client's
own `npm run dev` server (the one just fixed for the "web app isn't loading" report) —
caught immediately via a routine "is the dev server still up" check, restarted right
away, no further impact. Lesson applied: never pattern-match a kill command against a
bare command name that could match a server the user is actively relying on — target the
specific PID instead once you've confirmed which process it is.

## 2026-08-28 (later) — Home redesign pass for closer PeptIQ UX parity, plus a real bug fix along the way

Client's ask, in two parts: (1) the Next up card's Taken/Skipped buttons appeared to do
nothing when tapped, (2) match PeptIQ's home-screen UX more closely — a notification
button in its top card, a streak counter, Settings as a nav icon rather than a labelled
tab, and its upcoming-dose card layout — while keeping our own feature set.

**The bug, and why it happened:** `getNextOccurrence()` (`schedule.ts`) never looked at
existing dose logs — only `getDueOccurrences`/`getMissedOccurrences` did. Home's "Next
up" card *does* let you log its dose early (tap Taken/Skipped before the reminder time,
matching PeptIQ's own upcoming-dose card), but since the underlying query didn't filter
out already-logged occurrences, the exact same occurrence kept coming back as "next"
after logging it — the write to Dexie succeeded and the toast fired, but nothing on
screen ever changed, which reads as "the button does nothing." Fixed by giving
`getNextOccurrence` the same `loggedAdministeredAt` filter its siblings already had (via
the existing `findUnloggedOccurrences` matcher), and threading Home's dose logs into it.
Two new tests in `schedule.test.ts` cover this directly (logging today's occurrence early
advances "next" to the following day; the unfiltered case is unchanged).

A second, related correctness bug: `LogButtons` always logged against the *occurrence's*
scheduled time. For an already-due item that's a reasonable approximation; for the Next
up card it's wrong — tapping "Taken" at 8pm for a dose reminder-timed at 11pm would have
recorded a dose "administered" three hours in the future. `LogButtons` now takes an
optional `administeredAt`; Catch-up cards still pass the occurrence's scheduled time,
Next-up logging omits it and logs against the real moment of the tap instead.

One more deliberate constraint that falls out of the architecture: this app has no
ScheduledDose table, so "was this occurrence fulfilled" is inferred by same-calendar-day
matching against dose logs (see `findUnloggedOccurrences`'s doc comment). Logging "now"
only correctly cancels out an occurrence scheduled *today* — for a dose several days out
(an everyNDays/weekly/cycling protocol between reminders), logging it "now" would date-
mismatch against its real scheduled day and the card would never register the log against
it. Rather than let that produce a card that *looks* actionable but silently misbehaves,
Next up's log/skip buttons are only shown when its occurrence falls on today
(`canLogToday` in `HomeScreen.tsx`) — verified live (see below).

**Design changes, adapted from PeptIQ's actual screenshots (`/tmp/peptiq-shots/`), not
copied wholesale — kept our own vocabulary and left out anything tied to a banned
feature:**

- **Notification bell** in the hero header, next to the greeting (PeptIQ's spot). Clicking
  it opens Settings' Notifications section. Shows a small dot only when there's something
  to actually act on (permission not yet requested and the platform supports it — the
  same condition Settings already used to decide whether to show its own "enable" button)
  rather than a fabricated unread count; we have no in-app notification inbox to count.
  PeptIQ's top card also has a search icon — left out for now since we don't have an
  obvious destination for it (History already has its own search); can wire it up on
  request.
- **Streak card** ("Racha de N días 🔥"), shown under the hero header once there's a
  logging streak of 1+ days. This is a direct reversal of the earlier deliberate "no
  streak language, no keep it up framing" restraint documented in the 2026-08-27 entry
  below — done at the client's explicit request, same category of call as the protocol
  templates deviation. Kept the copy factual ("you've logged a dose N days in a row.")
  rather than motivational, and it counts *any* logged status (taken or skipped) toward
  the streak, not just taken doses — it's measuring "you're keeping records," not
  rewarding compliance, which is the one framing that stays consistent with a record-
  keeping-only app that must never nudge someone toward taking something. Streak logic
  (`computeStreakDays`) counts consecutive calendar days with a dose log, not resetting
  today's count to zero just because it's morning and nothing's logged yet today.
  Proper i18next plural forms added (`streakTitle_one`/`_other`, `streakBody_one`/
  `_other`) — worth calling out because a first pass without them read "Racha de 1 días"
  (grammatically wrong Spanish), caught in live verification, not by inspection.
- **Settings as an icon-only nav item** (`TabBar.tsx`): the other four tabs keep their
  label; Settings is now icon-only with a divider setting it apart, same idea as PeptIQ
  keeping Settings out of its labelled-tab row. `aria-label` added since the visible text
  is gone.
- **Upcoming-dose card layout**, applied to both Catch up and Next up cards (unified via
  a shared `DoseCardBody`): colored status line + a time pill, icon + protocol name, dose
  + route line, a three-stat row (total logs / last 7 days / day streak — per protocol,
  same `computeStreakDays` helper), the log/skip actions, and a link out to the protocol.
  Left out PeptIQ's injection-site line (no site rotation in this app) and its
  "reschedule in calendar" link (no calendar view) — swapped that last one for "View
  protocol," which does exist. Next up no longer gets a distinct hero treatment (large
  countdown number, tinted background) — it now renders with the same card template as
  Catch up, matching PeptIQ's one consistent card style; the countdown is still shown, in
  the status line instead of as a giant standalone number. **Not done yet, flagged for a
  follow-up if wanted:** PeptIQ actually renders Catch up + Next up as one swipeable
  carousel of cards rather than two separate labelled sections — this pass keeps our
  existing section split and just matches the card design itself.

**Verified live** (headless Chromium via CDP, `/tmp/claude-1000/.../scratchpad/cdp-*.mjs`
— not committed, throwaway scripts): seeded two protocols directly via IndexedDB (one
already due today, one due later today) to exercise both cards without fighting the
onboarding form UI. Confirmed zero console errors throughout; confirmed tapping Taken on
the Catch-up card removes it and updates the doses-today count; confirmed tapping Taken
on the Next-up card (a) actually logs (checked the raw IndexedDB row) against the real
current timestamp, not its future reminder time, (b) makes the streak card appear at 1
day, and (c) correctly advances "Next up" to the following day's occurrence — with its
log/skip buttons now correctly withheld, since that occurrence is no longer today. Also
hit and fixed a real testing pitfall worth recording: a stale service worker from an
earlier build kept serving old JS after a plain reload, masking the plural-forms fix
until it was explicitly unregistered — a good reminder that this app's offline caching is
working as designed, and to always clear SW/caches between test passes, not just rebuild.
Checked 320px and 390px; no overflow or clipping.

## 2026-08-28 — Fix: Storage section trusted the wrong signal, plus an honest backup caveat

Bug report: after installing the app, Settings → Storage kept showing the "not protected
from automatic cleanup" warning instead of switching to the "protected" message.

Root cause: `StorageSection` (`SettingsScreen.tsx`) decided which message to show purely
from `navigator.storage.persisted()`, an async, best-effort API. That's the wrong signal
on its own — most notably on iOS Safari, where the thing that actually exempts a site from
the 7-day no-visit ITP eviction (the specific risk this section exists to warn about) is
adding the app to the Home Screen, not anything `persisted()` reports. iOS Safari commonly
still returns `false`/unsupported for `persisted()` even after a real install, so the
warning never cleared. Chromium/Android's persistence grant is also heuristic and not
reliably tied to the moment of install, so it's not a great primary signal there either.

Fix: `StorageSection` now uses `useInstallState().isStandalone` — the same
`display-mode: standalone` / `navigator.standalone` check `InstallSection` already uses
correctly elsewhere in this file — as the primary condition, OR'd with
`persisted() === true` as a secondary fallback for the rare case a browser grants
persistence without a formal install. `protectedFromCleanup = install.isStandalone ||
persisted === true`.

Also added a new, permanent second line under the status message
(`settings.storage.backupCaveat`, both locales) that says plainly: this only protects
against *automatic* cleanup — uninstalling the app, clearing browser data, or losing the
device still deletes everything, so regular backup (the section right below) is the only
real "no matter what" protection. This directly answers the client's follow-up question
("is installing all that's necessary to keep my data intact?") inside the app itself,
not just in this doc — see HANDOVER.md.

Verified live via headless Chromium/CDP in both directions: (1) simulated standalone mode
by monkey-patching `window.matchMedia` via `Page.addScriptToEvaluateOnNewDocument` (CDP's
`Emulation.setEmulatedMedia` doesn't support overriding `display-mode`), confirmed the
section switches to the "protected" message plus the new caveat text; (2) a fresh,
unpatched tab confirmed the "not protected" message still correctly shows when not
installed — no regression. Zero console errors in either case. Full regression also
re-run clean: 81/81 tests, typecheck, lint, and `npm run build` all pass.

## 2026-08-27 — Design pass: Home hero header + logo placement everywhere

Three specific asks: (1) Home's greeting should show more useful info and be visibly
separated from the content below it, (2) find a place for the actual peptidescr logo
somewhere in the app, (3) audit what's left before client handoff (see HANDOVER.md).

**Home hero header** (`HeroHeader` in `HomeScreen.tsx`) replaces the plain greeting text:
now its own `Card` (distinct surface, clearly separated from the page background and the
due-items/next-dose content below), with a small logo + "peptidescr" wordmark row at top,
then date + time-of-day greeting, then a 2-stat row — active protocol count and doses
logged today — each with its own icon badge. Both stats are neutral counts (no streak
language, no "keep it up" framing) computed live from data already on-screen elsewhere,
not new tracking.

**Logo placement**: added a small `ScreenHeader` component (icon badge + title, optional
action slot) used on Calculator, Protocols, History, and Settings — Home gets the fuller
hero treatment instead of this since it already carries the logo. This gives the app a
consistent, recognizable brand touch on every screen without a heavy persistent top bar,
which would have needed extra layout coordination with the tab bar for comparatively
little benefit.

Verified live: zero console errors across a full click-through in both a normal pass and
at 320px (icon+title+action-button header combinations checked specifically, since that's
the tightest fit) — no overflow, no clipping.

## 2026-08-26 (later still) — Dark theme made permanent, adapted from PeptIQ's colour *structure*

At explicit request: "use their colour scheme but replace colors and logos with
peptidescostarica design." Checked first whether that meant literally their gold, or the
*way* they use colour — confirmed it's the latter (structure, not their literal hex
values), then flagged a real consequence before touching anything: PeptIQ's whole
identity in their actual screenshots is dark-only, but our automatic dark mode from the
previous session only showed dark to users whose OS happens to be set to dark — most
phones ship light by default, so most people (including you, opening this later) would
never have seen the new look. Asked; confirmed: dark is now the app's one, permanent
theme, not conditional on device settings. Light-theme values are kept as a comment in
`tokens.css` in case a light mode is wanted later — nothing deleted, just not active.

**What was adapted from PeptIQ, and how**: sampled actual pixel colors from their real
screenshots (card surface ~#171717, page background nearly black, badges/pills fully
rounded, a bright single accent used for every CTA/active-state/highlight, a soft glow on
their most important card). Rebuilt that *structure* — near-black page, a distinctly
lighter neutral-gray elevated card surface, fully pill-shaped buttons/inputs/badges, a
soft glow on Home's hero "next dose" card and on missed-dose cards — using the client's
own blue (still sourced from their real site/icon, unchanged) as the one accent color
instead of PeptIQ's gold, and the client's own logo (already in place). Nothing in the
new `tokens.css` is PeptIQ's actual color value; only the relationships between
page/card/accent are adapted from what their app actually does.

**Concrete changes**: `tokens.css` rewritten as a single permanent dark palette (no more
`@media (prefers-color-scheme)` block). `theme-color` meta/manifest updated to match
(status bar and OS chrome now dark too) and iOS status-bar style set to
`black-translucent`. All buttons, text inputs, selects, date/time picker triggers, and
segmented toggles across every screen changed from `rounded-xl` to `rounded-full`
(pill-shaped) — bigger multi-line content blocks (cards, explainer callouts, the
disclaimer scroll box) kept a moderate `rounded-2xl` rather than becoming pills, matching
how PeptIQ itself only pills its buttons/badges, not its content cards. Home's hero card
and missed-dose cards gained a colored glow (`shadow-[0_0_...px_var(--brand-primary)]` /
`var(--destructive)`), and the countdown number and greeting got bolder/larger type for
more visual weight.

Verified live: forced the OS `prefers-color-scheme` to `light` in a real headless browser
and confirmed the app still renders fully dark throughout onboarding and all five tabs —
zero console errors, no layout overflow at 320px.

## 2026-08-26 (later) — Layout reference pass against PeptIQ's actual screens

Downloaded PeptIQ's real App Store screenshots (11 images, direct from Apple's CDN — the
App Store listing HTML links straight to them) rather than working from text descriptions,
so this is grounded in what their app actually looks like, not a guess. Looked at all of
them: Home, "in your system" half-life view, Calculator, My Peptides library, compound
reference/dosing-guidelines detail, Protocols/Reminders, Apple Health sync, Protocol
Impact (weight/outcomes charting).

**What I did not copy, on purpose**: their brand identity (dark/gold color scheme, serif
display type, the PeptIQ name/logo) — copying a specific competitor's brand identity
wall-to-wall isn't something I'll do regardless of how the layout request is framed, and
it's separate from "layout" anyway. More importantly, most of their screens are built
entirely around features this app deliberately excludes: half-life/PK decay curves,
injection-site body-mapping, vial/inventory ("Create Vial", "My Stock"), Apple Health/
weight/HRV/sleep sync, an AI tab, a "Community" protocol-sharing tab, and — most
directly in conflict with this brief — a compound reference screen whose entire content
is dosing guidance ("Typical research range: 200–500 mcg... Cadence: 1–2x daily...
Starting Dose: 250–500 mcg daily"). That last one is exactly the "never suggest a dose"
line this app is built around; I didn't adapt any of that screen's content.

**What I did adopt** — genuine structural/layout patterns that don't carry any of the
above baggage, rebuilt with our own content and (still blue/light-dark, unchanged for
now per your note that color comes later):

- **Protocols**: a persistent "My Protocols / Templates" tab pair (their screen has a
  third "Community" tab — dropped, no accounts/sharing here) so templates are browsable
  any time, not just mid-creation. Protocol cards gained pill badges (schedule kind,
  dose), a highlighted "next scheduled dose" sub-card computed live from the same
  schedule engine Home already uses, a missed-count badge, and a logged-count line —
  mirroring their reminders-list card without the vial/stock columns.
- **Home**: swapped the plain "Inicio" title for a date + time-of-day greeting (no name —
  there's no account to personalize with). Due-dose cards gained a colored left-border
  accent (destructive red for missed, primary blue for due-now) and a status badge,
  replacing plain inline text — mirrors their overdue-card treatment.
- **Calculator**: added a dismissible explainer callout (differs for powder vs.
  ready-to-use solution) and a "Reset" action in the header, matching their calculator's
  "What's a vial?" info box and reset control — explaining what a field means, not
  suggesting what to put in it.
- **History**: added All/Taken/Skipped filter pills alongside search, matching the
  filter-pill row on their library screen.

New shared `Badge` component (`src/components/ui/badge.tsx`) for the pill treatment,
used across all four screens above.

## 2026-08-26 — Full modern component system (shadcn/ui + Radix + Motion + lucide)

At explicit request, went well beyond the original stack list: Radix UI primitives,
class-variance-authority, tailwind-merge, clsx, lucide-react, motion (Framer Motion's
successor), react-day-picker, sonner, tw-animate-css. This is a real, deliberate
departure from "ask before adding any dependency not listed" — flagged before starting,
and this was the option chosen after seeing the tradeoffs.

**How it was built**: shadcn's own CLI is broken in this environment (`npx shadcn init`
fails on a missing transitive dependency inside its own installer). Rather than fight a
flaky tool, hand-wrote the component source directly under `src/components/ui/` —
Button, Card, Select, Switch, Dialog, AlertDialog, Popover, Label, Calendar, Sonner
toaster — which is exactly how shadcn is meant to be used anyway (it's a copy-the-source
model, not a runtime package). Composed `DatePicker`/`TimePicker` on top of
Popover+Calendar/Select for app-specific use.

**Real bug this fixed in passing**: the native `<input type="date">`/`<input type="time">`
locale-formatting limitation flagged earlier (device OS locale could show `08/25/2026`
+ AM/PM instead of the required `dd/MM/yyyy` + 24h) is now actually fixed, not just
documented as a known gap — `DatePicker`/`TimePicker` render the app's own format
unconditionally, verified live in a headless browser with the OS locale set to en-US
(previously the failure case) showing correct `26/08/2026` / `08:00`.

**Token architecture**: rather than reshape `tokens.css`, bridged shadcn's standard
semantic vocabulary (`background`, `foreground`, `primary`, `card`, `popover`, `border`,
`ring`, `destructive`, ...) onto the existing `--brand-*` palette in one spot
(`index.css`'s `@theme` block). `tokens.css` is still the one file to edit for a palette
swap; every new component matches shadcn's own published source for anyone checking it
against their docs later, while still reading the client's real brand colors
underneath. Added `--destructive` (a standard delete-action red, not brand-derived,
dark-mode variant included) — distinct from `--brand-warn`'s deliberately non-alarming
measurement-accuracy amber, which is unchanged.

**Existing screens**: kept using the old `--brand-*` Tailwind classes rather than a
mechanical find-replace to the new semantic names — both point at the same underlying
CSS variables, so there's no functional difference, and a blind rename across ~400
occurrences was pure risk for zero behavior change. New/rewritten code (all six screens
did get rewritten as part of this pass, plus every shared component) uses the semantic
names throughout, matching shadcn's own convention.

**Cost, stated plainly**: gzipped JS roughly doubled (117KB → 231KB) — Radix + Motion +
react-day-picker + the rest add up. Verified this doesn't regress correctness (81 tests
still green, zero console errors across a full scripted click-through of onboarding and
all five tabs in both light and dark mode, at 320px and 375px) — it's a real, known
tradeoff for the visual/interaction quality gained, not a mistake. Worth knowing if the
client's customers are frequently on slow connections.

**What's new in the UI itself**: a sliding tab-bar indicator, icons throughout (lucide,
tree-shaken), Motion page/list transitions, toast feedback (dose logged, backup done,
import done/failed) replacing inline status text, AlertDialog-based destructive
confirmations (history delete, backup-import overwrite) replacing the old two-tap inline
pattern, and real `Select`/`Switch`/`Calendar` controls in place of native `<select>` /
checkbox / date-time inputs.

## 2026-08-25 (later still) — UI polish inspired by PeptIQ, without cloning it

Looked at PeptIQ's actual UI (app store listings + their marketing site) before touching
anything. Most of what makes it distinctive is either tied to features this app
deliberately doesn't have (wearable integration badges, dose/outcome trend charts, an
AI coach) or is their own specific brand identity (their colors, their logo, their exact
layout) — copying a competitor's specific look-and-feel isn't something I'll do regardless
of how closely asked, the same way I wouldn't reuse their name. What I *did* pull from it,
because it's a generic, feature-independent pattern rather than their brand:

- **A shared `Card` component** (`src/components/Card.tsx`) with a subtle shadow, applied
  everywhere content was already grouped into a bordered block (Home, Calculator,
  Protocols, History, the template picker) — reads more like the "card-based dashboard"
  convention PeptIQ (and most modern health apps) use. Inactive protocols deliberately
  keep no shadow, so elevation itself doubles as an "active" cue.
- **Home's next-dose card given more visual weight** — tinted background, larger
  countdown text — since it's the single most important thing on the screen, matching the
  "hero metric card" treatment common to that dashboard style.
- **Automatic dark mode**, following `prefers-color-scheme` with no in-app toggle to build
  or maintain (PeptIQ's site specifically calls out dark/light theme options as a
  distinctive feature). Every component already reads color only through the CSS custom
  properties in `tokens.css`, so the entire implementation is one `@media` block there —
  no component changed. Verified visually at 375px in dark mode across Home, Calculator,
  Settings, and the template picker.

## 2026-08-25 (later still) — Protocol templates (deviation from the original brief)

Added at explicit developer direction, after I flagged the conflict and the developer
chose to proceed anyway — recording that plainly here since it matters for the client
conversation, not to relitigate it.

**What changed vs. the original brief**: the brief's own "Not in Phase 1" list bans
protocol templates outright, and — more importantly than that list item — the brief's
core premise is that this app "never advises, recommends, or suggests" because "the
client sells these compounds, so copy that would be merely unhelpful from a neutral app
becomes a liability coming from the seller." A named, dose-preset template (e.g. "Weight
Loss Beginner") is a dosing/outcome suggestion coming from the seller — precisely the
thing that premise was written to avoid. I raised this once, specifically, before
building it; the developer chose the full version anyway, which is their call to make
for their own client relationship, not mine to override.

**What I actually built**: `src/content/protocolTemplates.ts` — 9 named templates
(mirroring the naming style described: Wolverine, Joint Support, Weight Loss Beginner,
Sleep Optimization, Skin Rejuvenation, Recomposition, Longevity Basics, GH Blast, Brain
Boost), each presetting a real catalogue compound + a dose amount + a schedule + a route.
A new `TemplatePicker` component shows these plus a "Custom protocol" option whenever
someone starts a new protocol (Protocols tab and Onboarding's first-protocol step both
use it); picking a template pre-fills the same protocol form, fully editable before
saving — nothing is force-locked.

**The dose numbers are mine, not the client's, and not copied from anywhere** — I don't
have PeptIQ's actual proprietary values (their site doesn't publish them), so I did not
and could not copy specific numbers from them. Each `doseAmount` in `protocolTemplates.ts`
is my own best-effort starting example, drawn from ranges commonly discussed in public
peptide-community sources for that compound, chosen the same way I'd pick any other
placeholder default — **not vetted, not clinical guidance, not the client's word**.
Treat these exactly like the `legal.ts` placeholder text: real content the client should
review and adjust (or replace entirely) before this ships, flagged clearly in a doc
comment at the top of the file too. There's no "premium tier" split like PeptIQ's, since
this app has no accounts/payments/entitlements to gate anything with — all 9 templates
are simply available to everyone.

**Client: please review every dose/schedule in `src/content/protocolTemplates.ts` before
launch.** This is the one piece of this build I'd genuinely want a second, more
qualified set of eyes on.

## 2026-08-25 (later) — Real brand colors + real logo, from the client's actual site

Pulled real values instead of guessing further:

- **Colors** sourced from peptidescostarica.net's own HTML/CSS (Astra theme globals) and
  from the client's own favicon/app-icon PNG (sampled exact pixel colors via ImageMagick):
  primary blue `#046bd2` and its darker pressed-state `#092771` are the site's/icon's own
  colors, not approximations. `--brand-ink` (`#1e293b`), `--brand-surface-2` (`#f0f5fa`),
  and `--brand-border` (`#d1d5db`) are also the site's own exact values. `--brand-muted`
  (`#64748b`) is the one extrapolated value — no muted/secondary text color was easy to
  isolate from the site's CSS, so I picked a harmonious slate that sits between ink and
  border in the same family. Full reasoning is in `tokens.css`'s header comment.
- Added `--brand-warn-lt`, a light amber tint decoupled from `--brand-primary-lt` — with
  primary now blue, the old pattern of pairing the warning banners' background with
  `--brand-primary-lt` would have put brown/amber warning text on a blue background.
  Measurement-accuracy warnings (low-draw-volume, destructive-import confirm, backup
  nudge) now use `--brand-warn-lt` instead.
- **Logo**: the client's site header logo is a wordmark ("PEPTIDES / COSTA RICA" in navy
  and red, with a small light-blue molecular-chain accent) — downloaded and placed at
  `public/brand/logo-full.png`, now shown in the Onboarding welcome step and Settings'
  Contact section. The client's actual *icon* mark (their real favicon/app-icon, not the
  header wordmark) is a plain navy 3-circle molecular-chain glyph on transparent — I
  redrew this as a clean SVG (`public/brand/icon.svg`, matched proportions by eye against
  their real favicon) on a solid brand-blue square background, replacing the earlier
  invented "atom orbit" placeholder, and regenerated all the PWA/apple-touch-icon PNGs
  from it. This is a redrawn vector recreation of their real mark's proportions and exact
  sampled navy, not a placeholder guess anymore — but it's still worth the client's own
  design sign-off before this ships, since I don't have their original vector source file.
- PWA manifest `theme_color`/`background_color` and `index.html`'s `theme-color` meta
  updated to the new blue to match (affects the OS status bar / task switcher chrome).

## 2026-08-25 — Step 13: Spanish pass, empty states, 320px check

Verified rather than assumed, using a real headless Chromium driven over CDP (no
Playwright/Puppeteer added — just the system `chromium` binary + the DevTools Protocol
over its own WebSocket, driven from a throwaway Node script, so nothing new landed in
`package.json`) clicking through the full onboarding → Home → Calculator → Protocols →
History → Settings flow at both 320px and 375px, plus a locale-key parity check and a grep
for stray hardcoded strings. Found and fixed three real bugs this way:

1. **Tab bar labels visually touching at 320px** (`Calculadora`/`Protocolos` had ~0px
   gap). The five Spanish labels at their original size summed to ~317px against a 320px
   viewport — technically fit, but left no room for even a 4px gap to read visually.
   Fixed by shrinking the tab label to 11px with tight tracking and a `break-words`
   safety net, plus an explicit `gap-1` between tabs. Re-verified clean at 320px.
2. **Backup nudge showed on a completely empty fresh install.** Nothing to lose yet, so
   nudging about a backup was premature. Now gated on having at least one protocol or
   dose log in addition to the existing lastBackupAt/14-day check.
3. **`TabBar`'s `aria-label` was hardcoded Spanish** regardless of the active locale — an
   English-locale screen reader user would still hear "Navegación principal." Moved to
   `nav.ariaLabel` in both locale files.

Also confirmed clean: both locale JSON files have exactly the same 138 flattened keys
(scripted diff, zero mismatches); no stray hardcoded UI strings outside the client's own
brand name in the Settings contact footer (correctly left untranslated, like compound/
category names).

**Known limitation, not fixed — flagging instead of quietly living with it:** native
`<input type="date">` / `<input type="time">` (used in Protocol and History edit forms)
display in whatever format the *browser/OS* locale uses, not the app's `lang` attribute —
this is a long-standing cross-browser inconsistency (Chromium in particular does not
reliably follow the page's `lang`). In my test environment (en-US system locale) they
rendered as `08:00 AM` / `08/25/2026` instead of 24h/dd-MM-yyyy. On an actual Costa Rican
device (es-CR or similar OS locale, which defaults to 24h + dd/mm/yyyy) these will render
correctly with zero extra code, which is the overwhelming real-world case here. The
underlying stored value is unaffected either way — `input[type=date].value` is always
`yyyy-MM-dd` and `input[type=time].value` is always 24h `HH:mm` per spec, regardless of
display chrome, so no data-correctness issue, only a cosmetic one on a misconfigured
device. Building custom date/time picker components to force the format everywhere would
be real scope creep (a "visual syringe graphic"-tier addition, not in the brief) for a
problem that mostly doesn't occur on the client's customers' actual phones. Flagging for
sign-off rather than silently deciding it doesn't matter.

**Export → wipe → import round-trip: verified for real, not just by reading the code.**
Drove the actual `backup.ts` functions against a live IndexedDB in the browser (via CDP,
importing the real ES modules): created a protocol + dose log, exported, wiped both
tables (confirmed empty), imported the export back, and did a deep-equality check against
the originals — exact match on both records, and the CSV export line came out correctly
formatted too. This is genuinely working, not assumed.

## Done-checklist status

- [x] `npm run dev` serves an installable, offline-capable PWA
- [x] Tests green with real coverage of units.ts (39), reconstitution.ts (15), schedule.ts (23)
- [x] Both locales complete (138/138 keys, scripted diff), no hardcoded strings
- [x] Export → wipe → import round-trip verified live
- [x] Works one-handed at 375px (and 320px) — verified with real screenshots
- [ ] **Deployed to a live URL — not done.** I don't have Cloudflare Pages / Netlify
  account access from this environment. The app builds clean and is deploy-ready; see
  HANDOVER.md for what I need from you to finish this step.
- [x] NOTES.md (this file) and HANDOVER.md (client-facing summary)

## 2026-08-25 — Step 12: Onboarding

- The wizard's own step (1–5) is tracked purely as local component state, but *whether to
  show the wizard at all* is gated only by `Settings.legalAcceptedVersion` — no new
  persisted field for "onboarding progress." Consequence: if someone closes the app
  mid-wizard (say, right after accepting the disclaimer but before the install step), the
  next open goes straight to the main app, not back into the wizard. I judged this the
  right tradeoff over adding state to track resumability, since every remaining onboarding
  step (install, notifications, first protocol) is also reachable from Settings/Protocols
  directly, and Home's empty states point there. Nothing is lost, just not re-prompted.
- No "decline" path on the disclaimer step — a single accept-and-continue button, no exit.
  The brief doesn't specify what should happen on refusal, and the app has no functioning
  mode without acceptance, so there's nowhere a decline would actually go.
- First-protocol step has a "Skip for now" — treated as optional rather than a hard gate,
  since forcing protocol creation before someone's looked at anything else (e.g. the
  Calculator) seemed more likely to frustrate than help. Flagging this as a judgment call:
  the brief lists "first protocol" as the last onboarding step but doesn't say explicitly
  whether it should be skippable.
- Reused `ProtocolForm` from `ProtocolsScreen.tsx` verbatim for this step (exported it)
  rather than building a second, trimmed-down creation form — one implementation, one set
  of validation rules.

## 2026-08-25 — Step 10: Settings — language, notifications, install, storage, backup, legal, contact

- **Nightly snapshot, honestly implemented**: there's no backend and no cross-platform
  background job a PWA can rely on, so "nightly" is implemented as "at most one snapshot
  per calendar day, taken on whichever app open happens first that day" — the closest
  honest equivalent given the constraints. Documented in `backup.ts`'s doc comment so this
  doesn't read as a shortcut later.
- **Notification Triggers are genuinely best-effort**: this Chromium proposal
  (`TimestampTrigger`) has shipped only behind flags/origin trials historically and isn't
  in TypeScript's DOM types — feature-detected and silently no-op elsewhere. The brief is
  right that on-open catch-up (Home, step 8) is the mechanism to actually rely on; that one
  already works everywhere. Settings tells the user this plainly rather than promising a
  "reminder set" the platform can't honour.
- Share-out backup uses `navigator.share({ files })` with a plain download fallback,
  exactly as specified — WhatsApp is one tap away from the OS share sheet once shared.
- Import is destructive (wipes and replaces protocols/doseLogs/settings) and requires an
  explicit second-tap confirmation, styled as a warning, before it runs.
- Caught and fixed a real i18n bug while writing this: the initial locale JSON had a flat
  key like `"install": "Install"` sitting alongside `"install.installed": "..."` in the same
  object. i18next's dot-path lookup for `settings.install.installed` would traverse into
  `install` (a string) and fail silently, always falling back to the missing-key placeholder.
  Fixed by properly nesting `install`/`storage`/`backup`/`legal`/`contact` as objects with a
  `.title` key for the section heading — verified with `JSON.parse` clean and a full
  `tsc`/`eslint`/`vitest`/`build` pass afterward. Worth remembering as a pattern to watch for
  in every locale file edit going forward (a section title and its children living under the
  same key name is the trap).

## 2026-08-25 — Step 8: Home screen

- Bug caught before it shipped: the Dexie schema originally indexed `Protocol.isActive`
  and `Compound.isDiluent` (both booleans). IndexedDB doesn't accept booleans as index key
  values at all — that index would have silently misbehaved. Removed both from the index
  lists in `db.ts`; both tables are always small (a handful of rows per user), so filtering
  in JS instead costs nothing.
- Added `getDueOccurrences` to `schedule.ts` (alongside the existing `getMissedOccurrences`)
  for Home's catch-up list — it surfaces anything due at or before now, not just what's
  crossed the 12h "missed" mark, per "surface every dose that came due while it was
  closed." Each row still shows a Missed vs Due label using the 12h line from the brief.
- Backup nudge only *links* to Settings (no export logic on Home itself) — Settings owns
  export/share/lastBackupAt, landing in its own step.

## 2026-08-25 — Step 5: schedule.ts — derived occurrences, no ScheduledDose table

- `date-fns-tz` is in the approved stack but schedule.ts doesn't use it: everything runs
  on plain `Date` in the device's own local time. There's no server and no data that
  crosses time zones — a dosing schedule is about the user's own day/night cycle wherever
  their phone physically is, so device-local time is the *correct* behaviour here, not a
  gap. I'll reach for date-fns-tz only if a genuine fixed-zone display need shows up later
  (I don't expect one in Phase 1 screens).
- Matching a logged dose to a schedule occurrence (needed for both "missed" and "already
  logged, don't ask again"): the brief doesn't specify how to pair a DoseLog's timestamp
  back to a specific scheduled slot. Implemented as same-calendar-day + nearest-in-time
  greedy matching (see `findUnloggedOccurrences` doc comment) — exact for once- or
  twice-daily schedules, which is effectively all real protocols here. Flagging the
  heuristic, not asking to block on it: getting this perfectly optimal for someone running
  3+ same-day reminder times with irregular logging times isn't worth the complexity for
  this brief.
- Missed-dose scan is capped to a 30-day lookback so an old/abandoned protocol can't
  produce an unbounded backlog on the catch-up screen.

## 2026-08-25 — Step 3: Dexie schema + seed compounds

- `Protocol.schedule` needs the `Schedule` type, which the brief's build order puts at
  step 5 (`src/lib/schedule.ts`). Rather than reorder the schema around it, I added just
  the `Schedule` type shape (a discriminated union: daily / everyNDays / weekdays / cycle)
  to `schedule.ts` now; the actual occurrence-generation logic and its tests still land as
  their own step, unchanged.
- `Compound.vialSizes` is a single number array whose *unit* depends on the compound (IU
  count, mL of ready liquid, or mass in `defaultUnit`) rather than a uniform mass — the
  brief's table lists "10ml" for solution-form blends alongside "10mg" for powders in the
  same column. Documented via a `vialSizeUnit()` helper in `compounds.ts` rather than
  adding a new field, so the Compound shape still matches the brief's 5 fields exactly.
- **Client: please confirm categories** for HGH, HCG, and the four named blends (Wolverine
  Stack, CJC-1295 no DAC + IPA, KLOW, GLOW, Fat Blaster, SUPER Human Blend) — the brief's
  table didn't give categories for these, so I assigned best-guess ones matching their
  components (e.g. HCG → Fertility, GLOW → Skin). Easy one-line changes in
  `src/content/compounds.ts` once you confirm.
- Compounds are seeded into Dexie (not just imported as static data) so the catalogue can
  be re-synced on every app open (`ensureCompoundsSeeded`, an idempotent `bulkPut`) without
  a migration step if the catalogue changes between releases — never touches user data.

## 2026-08-25 — Step 1: scaffold, tokens, i18n, PWA shell

- Scaffolded with `create-vite react-ts`, then pinned `react`/`react-dom` to ^18 (the
  scaffold defaults to React 19; brief specifies React 18).
- Tailwind installed is v4, used via `@tailwindcss/vite` (no `tailwind.config.js` — v4
  configures via `@theme` in CSS). This is still "Tailwind" per the stack list, just the
  current major version. `src/styles/tokens.css` holds the actual brand custom properties;
  `src/index.css` maps them into Tailwind's `@theme` so utilities like `bg-brand-primary`
  work. One file (`tokens.css`) to edit for a palette swap, as required.
- Dropped `@testing-library/react`, `@testing-library/jest-dom`, `@vitest/ui`, `jsdom`
  after installing them — not in the approved stack, and not needed: the required test
  coverage is pure-logic (`units.ts`, `reconstitution.ts`, `schedule.ts`), which runs fine
  under Vitest's default `node` environment. Kept `eslint-config-prettier` (glue to stop
  ESLint and Prettier fighting each other, not a new capability).
- No router library in the approved stack, and none is needed — bottom-tab nav across 6
  screens + onboarding is one `<App>` with `useState` for the active screen, not
  URL-addressed routing. Simpler and avoids an unlisted dependency.
- PWA icons: placeholder red atom mark, `public/brand/icon.svg`, rasterized to
  `icon-192.png` / `icon-512.png` / `apple-touch-icon.png` (iOS needs a PNG
  apple-touch-icon — it doesn't reliably use SVG manifest icons for the home-screen
  icon). **Client: replace all four files in `public/brand/` with the real logo before
  launch**, same filenames, same square aspect ratio.
- `vite-plugin-pwa` set to `generateSW` mode, precaching the built app shell only — no
  runtime caching of remote resources, consistent with "no network calls after load".
- Deploy: I don't have Cloudflare Pages / Netlify account access from here. Project builds
  clean (`npm run build`) and is ready to connect — see HANDOVER.md for the one-time setup
  I need you to do (or credentials to hand me) so I can push deploys going forward.

## Open questions for the client / you

- **Round "toward the safer value"** (brief, Numbers section): safer isn't a single
  direction — rounding a drawn *volume* down under-doses, rounding it up over-doses; there
  isn't a universally-safer rounding rule. I'm implementing: displayed volumes/doses round
  to the nearest representable unit (nearest 0.01 mL, nearest whole syringe unit), never
  silently up or down past what the input precision supports, and the calculator always
  shows the exact (unrounded) mass/concentration alongside the rounded draw volume so nothing
  is hidden. Flagging this now — full reasoning goes in `units.ts` doc comments once written.
- Legal copy is a placeholder per the brief — do not use in production until your lawyer
  signs off on wording that reconciles "research use only" with an app that logs personal
  injections.

## Client feedback round (September 2026)

- **Type-to-filter everywhere.** `src/components/ui/combobox.tsx` replaces the Radix `Select`
  in the protocol form, calculator, and the time picker; the date picker is now a typeable
  dd/MM/yyyy input with the calendar behind an icon. Name is free text with suggestions
  (template + compound names). Filtering is accent/case-insensitive and never reorders.
- **Alphabetical.** `compareAlphabetical` in `content/compounds.ts` is the one ordering rule
  (case-insensitive, numeric-aware). Compounds, categories, template list, schedule kinds
  and routes all go through it. The calculator's compound list is now one flat alphabetical
  list (category shown as a hint) instead of grouped by category — grouping and a strict A–Z
  order can't both hold.
- **Custom schedule** (`Schedule.kind === 'custom'`, `dates: yyyy-MM-dd[]`). Picked on an
  inline multi-select month calendar. Saved with `startDate`/`endDate` = first/last picked
  day, so "ongoing"/"next dose" logic needs no special case. Past days can't be newly picked.
- **False "missed" after saving.** `Protocol.trackingStartsAt` (ISO, optional, unindexed —
  no Dexie bump) makes `getOccurrencesInRange` ignore anything scheduled before it. Set on
  create, when the schedule/times/dates change, and on resume from pause (paused days were
  never "missed"). Editing name/dose/route leaves it alone so an unrelated edit can't erase
  a real missed dose.
- **Calculator → protocol.** `Protocol.reconstitution` stores the saved mix (water added,
  draw mL/units, and the dose it was worked out for). Only active protocols for the same
  compound are offered; with none, a "create a protocol" shortcut opens the form with the
  compound preselected. Shown on the protocol card.
- **Reconstitute next.** Saving a *new* protocol shows `ProtocolSavedPrompt` (also in
  onboarding); "Reconstitute now" opens the calculator prefilled from the protocol. The same
  screen offers to turn on notifications if permission hasn't been asked.
- **Notifications.** Root cause of "not working": the only scheduling path was Chromium
  Notification Triggers, which essentially no shipping browser supports — so nothing was
  ever shown on iOS, Android or desktop. Now `startReminderLoop()` (App.tsx) checks every 30s
  and on return-to-foreground, and shows a notification through the service worker
  registration for any unlogged dose that came due in the last 90 min (de-duplicated via
  localStorage). Notification taps focus/open the app (`public/sw-notifications.js`, pulled in
  via `workbox.importScripts`). Settings has a "send test notification" button.
  That loop only works while the app is open/alive — see "Closed-app reminders" below for
  the part that works with the app closed.
- Pre-existing, untouched: `react-hooks/set-state-in-effect` lint error in App.tsx's theme
  effect (`setResolvedTheme`).

## Closed-app reminders (Web Push) — the one server-side piece

A closed PWA can't run a timer, so something off the device has to wake it. There is no way
around a server for this on the web; what we control is what the server knows.

**Design: anonymous, and blind to what the doses are.**
- No accounts. The device asks its browser vendor's push service (FCM / Mozilla / Apple) for
  an anonymous subscription and uploads it, with a list of **future timestamps + an opaque
  tag** ("<protocolId>|<ISO time>"), to `POST /api/push/schedule`.
- The server never receives compound names, doses or protocol names. A scheduled function
  (`push-send`, every minute) pushes `{ "tag": ... }` when a timestamp comes due.
- The service worker (`public/sw-notifications.js`) receives it and rebuilds the visible text
  from the phone's own IndexedDB (name, dose, language). Verified: server data contains none
  of those strings (`pushSchedule.test.ts` asserts it).
- Device → server data: push endpoint + keys, up to 500 timestamps (45 days ahead). The
  device re-uploads on every app open, after saving/pausing/deleting a protocol, and after
  logging a dose (so a dose taken early isn't pushed). If the app isn't opened for 45 days,
  reminders stop.
- Code: `src/lib/push.ts` (client), `src/lib/pushSchedule.ts` (what gets uploaded),
  `netlify/lib/*` (validation + handlers, pure and tested), `netlify/functions/*` (thin
  Netlify wrappers over Netlify Blobs).
- The upload endpoint only accepts real push-service hosts (allowlist in `pushLogic.ts`);
  without that, the function would POST to any URL a caller supplied.
- When push is active the on-open fallback loop stands down (`isPushActive`) so a dose isn't
  announced twice; if the upload fails it takes over again.
- Off unless `VITE_VAPID_PUBLIC_KEY` is set at build time; the app then behaves as before.

**Deploy (Netlify) — one-time:**
1. `npx web-push generate-vapid-keys`
2. Site environment variables: `VITE_VAPID_PUBLIC_KEY` (the public key — needed at *build*
   time), `VAPID_PUBLIC_KEY` (same value), `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
   (e.g. `mailto:someone@peptidescostarica.net`). Keep the private key secret; if it changes,
   existing subscriptions stop working until each device re-opens the app.
3. Deploy. Functions in `netlify/functions` and the every-minute schedule are picked up
   automatically. Scheduled functions only run on published (production) deploys.

**Verified locally, not on Netlify:** real Chrome subscribed through Google's push service; the
real `netlify/lib` handlers (in-memory store instead of Blobs) stored the schedule; a real push
was delivered and produced the notification with the app open *and* with the page closed, in
Spanish. Not verified: Netlify Blobs / scheduled-function behaviour, iOS, Android, Firefox.
Test on a real iPhone (installed to Home Screen, iOS 16.4+) and Android before promising it.

**Known limits:** iOS delivery is best-effort and needs the app installed; a phone in
low-power/"force stopped" state may delay or drop pushes; the sender runs at most once a minute,
so a reminder can be up to ~1 min late; the sender scans every stored device each run, fine for
hundreds of devices — move to a keyed index if it ever needs to be thousands.

**Privacy wording:** Settings now discloses this. `legal.ts` is still placeholder text and must
be updated by the client's lawyer to match ("data stays on your device" is no longer
literally true for the push address and reminder times).

## Logo replacement (September 2026)

All logos/icons now come from `public/brand/peptidescrlogo.jpeg` (1319x1108 JPEG, opaque
blue-gradient background — converting to PNG can't add transparency). Generated with
System.Drawing, high-quality bicubic: `icon-512`/`icon-192`/`apple-touch-icon` (180)/`favicon-32`
are the largest centred square of the source (whole logo kept); `icon-maskable-512` draws the
whole logo at 75% on the source's own gradient so Android's ~80% safe-zone mask can't clip the
bars; `logo-full.png` is the uncropped logo at 660px wide. The old `icon.svg` atom mark is
removed. The JPEG stays in place as the source of truth. The tiny 24px header mark is the
whole logo shrunk, so its text is not legible at that size — use a tighter crop of just the
molecule mark there if the client wants it crisper.

## 12-hour time, numeric-only fields, input sanitizing (September 2026)

- **12-hour clock with AM/PM** everywhere it is shown (`formatTime`, `formatDateTime`,
  `formatClock` in `lib/dates.ts`; the notification text, both in `notifications.ts` and in
  the service worker's own copy). This reverses the original brief's 24h rule at the client's
  request. **Storage is unchanged and still 24h** ("HH:mm" reminder times, ISO timestamps), so
  no schedule maths or existing data changed; 12-hour is display/entry only. `toHHmm` is the way
  from a Date back to the stored form (History's edit form uses it — passing `formatTime`'s
  output to the picker would now be a bug). `TimePicker` is three plain lists (hour 1-12,
  minute, AM/PM); a test round-trips every minute of the day.
- **Numeric-only fields** use `NumericInput` (`components/ui/numeric-input.tsx`): dose amounts,
  the calculator's three numbers, and every-N / days-on / days-off. It strips anything that isn't
  a digit (plus one `.` or `,` for decimals) as it is typed *or pasted*. Deliberately
  `type="text"` + `inputMode`, not `type="number"`, which accepts "e"/"+"/"-", reports "" for
  a half-typed "1.", and ignores the decimal comma.
- **Values are validated, not coerced.** Save is disabled until the dose is > 0 and <= 100 000
  and day counts are whole numbers within bounds (1-365; days-off 0-365). Before this,
  garbage silently became `0` (a saved 0 mg protocol). Caps are `lib/sanitize.ts` constants.
- **Free text** (protocol name <= 60, history notes <= 1000) has control characters and invisible
  / direction-override characters (U+202E etc., which let text display as something else)
  removed, and is length-capped, both as typed and again at save.
- **Backup import is validated** (`lib/backupValidation.ts`, run *before* the "replace my data"
  dialog and again inside `importBackupPayload`). Every record is rebuilt from an allow-list;
  unknown keys dropped; types, ranges, dates and schedules checked; any invalid record rejects
  the whole file. Previously any JSON was stored as-is, so a malformed schedule could throw on
  every render and brick the app. Files over 20 MB are refused.
- **CSV export** prefixes text cells starting with = + - @ so a note can't run as a spreadsheet
  formula (CSV injection).
- Not a concern here and deliberately unchanged: HTML escaping (React escapes all rendered text;
  there is no `dangerouslySetInnerHTML`) and SQL (no SQL — IndexedDB). The push endpoint already
  validates its input (`netlify/lib/pushLogic.ts`).
- Pasting a number with thousands separators ("1,234.56") is read with the first separator as the
  decimal point ("1,23456"); the alternative guesses wrong the other way. Nobody types doses that
  way, and it is bounded by the cap either way.

## Legal disclaimer content (September 2026)

Replaced the TODO placeholder in `src/content/legal.ts` with real copy, per the client's
direction to draft it from their own site's existing language rather than write generic
boilerplate. Sourced by fetching peptidescostarica.net directly (footer, FAQ, general notice):
"intended strictly for laboratory research use," not evaluated/approved by any regulatory
authority to diagnose/treat/cure/prevent, "not for human or veterinary use," and the company
itself "does not provide dosing guidance, protocols or medical advice." Quoted/paraphrased
faithfully rather than invented.

The disclaimer states plainly that the app itself is a personal organizing tool (schedule
tracking + reconstitution arithmetic), that nothing in it — including protocol template doses
or calculator results — is medical advice or a usage recommendation, and that the person using
it is solely responsible for what they choose to use. The terms section now also discloses the
new Web Push data flow in plain terms (anonymous push address + reminder times leave the device
if notifications are enabled; compound/dose data never does — see `NOTES.md`'s push section).

`LEGAL_VERSION` bumped 1 → 2, so anyone who tapped through the old TODO text is asked to accept
again rather than being grandfathered onto real terms they never actually saw. Renamed the
export `LEGAL_PLACEHOLDER` → `LEGAL_CONTENT` (it stopped being a placeholder); both call sites
(Onboarding's DisclaimerStep/LegalGate, Settings' LegalSection) updated. Both bodies render with
`whitespace-pre-line` now so the disclaimer's two paragraphs actually show as two paragraphs —
they were being collapsed into one run-on line before (harmless with the old one-paragraph
placeholder, would not have been with real multi-paragraph copy).

**Still not a substitute for the client's lawyer.** This is real, honest copy grounded in the
client's own published language, not a guess — but it is not legal advice, and the underlying
conflict the client needs their lawyer to actually resolve (their site's "not for human or
veterinary use" vs. an app that helps track personal use) is unchanged. Flagged again in
HANDOVER.md's sign-off list.

Verified live (headless Chrome): fresh onboarding shows the real Spanish disclaimer (no "TODO"
anywhere); a device that had accepted the old placeholder version is correctly forced back to
the re-accept gate, shows the real English text, and after accepting is stored as version 2.

## Rebrand: Peptides Costa Rica → USA Peptide Depot (September 2026)

Client asked for a rebrand to USA Peptide Depot (usapeptidedepot.com), scoped by them as
"colors, app title and logo pretty much." Sourced everything from the real site rather than
guessing, the same way the original brand pull worked:

- **Colors** (`src/styles/tokens.css`, full rewrite): sampled via headless Chrome's computed
  styles against the live site — forest green `#1f4233` (their header/nav bg, now the light-mode
  primary and the dark-mode surface base), their real ivory `#ece8d8` (dark-mode text/accent-on-
  primary-fill, matching their own header's cream-on-green treatment almost exactly), their real
  cream page/card backgrounds (`#fdfbf0`/`#f6f2e2`) for light mode, their sampled sage `#bcd4c5`
  reused as dark mode's light accent. Deliberately did NOT reuse their commerce "Add to cart"
  rust-orange (`#bf4f0b`) anywhere in the UI — it's their store's buy-button colour, not their
  identity colour, and this app has no equivalent action; reusing it would invent a meaning they
  never gave it. `--brand-warn`/`--destructive*` (semantic, brand-independent) untouched, per the
  same rule the previous rebrand established.
- **Logo/icons**: downloaded their real transparent `logo.png` (public/brand/upd-logo.png, kept
  as source of truth) and, since it's transparent (meant to sit on their own dark header), composited
  it onto their own real header green for every icon/tile context — mirrors how their own site
  displays it. Square icons/favicon use just the "UPD" monogram (auto-detected via a column-wise
  opacity scan of the source, which found a clean gap between the monogram and the "USA / Peptide
  / Depot" wordmark at x≈418-432 of 622px) — a full lockup doesn't survive shrinking to 32-192px.
  `logo-full.png` (onboarding/Settings) uses the complete lockup. Old `peptidescrlogo.jpeg` removed.
- **Home hero decoration**: `--brand-hero` gradient recolored to the new forest greens (same
  structure/angle, new hue). The dose-chain's "lit" node colour (`HomeScreen.tsx`'s `DoseChain`)
  switched from the old sky-blue to the new ivory — it's pure brand decoration, not a semantic
  state colour, so it moved with the palette. Left untouched, on purpose: the three
  allDone/overdue/upcoming status-dot colours (emerald/amber/sky) and the streak flame (amber) —
  those are semantic/semaphore colours independent of brand hue, not brand art, matching the same
  distinction the tokens.css doc comment already draws for `--brand-warn`/`--destructive`.
- **Naming**: "USA Peptide Depot" in prose (locale copy, alt text, legal text, README); "UPD" only
  in the tightest chrome, where "USA Peptide Depot" would truncate on a home-screen icon label —
  manifest `short_name`, `apple-mobile-web-app-title`, `<title>` — and in exported-file prefixes
  (`upd-backup-*.json`, `upd-history-*.csv`). Every literal "peptidescr"/"Peptides Costa Rica"
  mention in user-visible copy was swapped (grep confirms zero left in locale files/JSX);
  Spanish sentences that relied on "peptidescr" being implicitly feminine (agreeing with "la
  app") got an explicit "la app" inserted rather than just a name swap, so the grammar still holds
  with the new name.
- **Explicitly NOT touched, and why**: every internal storage identifier that happens to contain
  the string "peptidescr" — the Dexie **database name** (`db.ts`'s `super('peptidescr')`, and its
  exact-match twin in `public/sw-notifications.js`'s `indexedDB.open('peptidescr')`), localStorage
  keys (`THEME_STORAGE_KEY`, `NOTIFIED_STORAGE_KEY`, `ACTIVE_FLAG`), and notification `tag` values.
  These are plumbing, not the app's display name — renaming the **Dexie DB name** in particular
  would make every existing install open a brand-new empty database on next launch, silently
  "losing" all local protocols/history (the old DB would still exist on disk, just orphaned and
  never read again). Checked explicitly and left alone; verified with a grep after all edits.
- **Legal disclaimer re-sourced, not just renamed** (`src/content/legal.ts`, `LEGAL_VERSION` 2→3):
  usapeptidedepot.com's own entry gate is at least as strict as the old client's — it gates on
  "You represent an institution, university, corporate R&D facility, or qualified researcher" and
  "NOT for human consumption, clinical use, or veterinary application" (in-vitro lab research
  specifically). Re-drafted from that real language rather than just search-replacing the company
  name into the old text, and — as before — did not attribute anything to USA Peptide Depot that
  their own site doesn't actually say (e.g. the old text's "does not provide dosing guidance"
  line was specific to the *previous* client's site and wasn't confirmed for this one, so it's
  gone, not carried over as a guess). Still not a substitute for the client's lawyer — flagged
  again in HANDOVER.md.
- **Deliberately left open, flagged to the client rather than decided here**: the app's default
  locale (`DEFAULT_LOCALE = 'es-CR'` in `i18n.ts`) and `<html lang>` stayed Spanish-Costa-Rica,
  even though the new brand is a US-first, English-only site — changing the *default experience*
  for every new install is a product decision, not a visual rebrand, and wasn't asked for.
  `--font-display`/`--font-sans` (Montserrat/Instrument Sans) also untouched — not asked for, and
  the new logo's wordmark doesn't obviously call for a different face.

Verified live (headless Chrome, both themes, both languages): fresh onboarding shows the new
logo/colors/copy throughout; tab title is "UPD"; Settings' expanded legal section shows the
re-sourced disclaimer; the Home hero, dose-chain and cards recolor correctly in light and dark;
no console errors; 180/180 tests, typecheck, and build all still green (only the pre-existing,
unrelated `App.tsx` theme-effect lint error remains).

## Post-rebrand color pass (September 2026)

Client feedback right after the rebrand: dark mode's page background should be more
distinct from its cards (more "color"), light mode's cards felt bland/washed out (barely
different from the page), and — first attempt — a neutral grey dark-mode background looked
like a clash next to the saturated brand green rather than a clean canvas.

- **Light mode**: `--brand-surface`/`--brand-border`/`--brand-primary-lt` pushed to a
  visibly minty tint (computed blends toward the sampled sage `#bcd4c5`, not eyeballed —
  see the values and the contrast check in tokens.css's own history) rather than the
  rebrand's literal (very subtle, cream-on-cream) sample of the real site. On a phone,
  where cards are most of the visible surface, that subtlety read as "no color" rather
  than "refined." Page background (`--brand-surface-2`) untouched — still their real cream.
- **Dark mode**: tried a neutral grey page background first (client's initial ask), reverted
  after seeing it — grey next to this green reads as mismatched, not as a canvas. Landed on
  a *deeper* near-black forest (`#060f0a`, vs. the rebrand's `#0a1712`) instead: same on-
  brand hue family, just with a bigger luminance gap from the card (`#122a20`), so cards
  separate by actual contrast rather than by being a barely-different shade of the same
  green. `--brand-hero`'s gradient end-stop and the `theme-color` meta/manifest constants
  (`theme.ts`, `index.html`, `vite.config.ts`) all re-synced to the new value — these must
  match `--brand-surface-2` by hand, see each file's own comment.
- Card/border/accent-on-cards ordering is deliberate in both modes: page < card < border <
  accent(selected), computed and contrast-checked, not eyeballed — see the values inline.

## Font swap to match usapeptidedepot.com; confirmed cream light-mode bg (September 2026)

- **Fonts**: self-hosted Archivo (display) + Manrope (body), replacing Montserrat/Instrument
  Sans. Verified rather than guessed: their site's CSS asks for `"Cera Pro", Archivo, ...`
  for headings/buttons and `"Cera Pro", Manrope, ...` for body copy, but Cera Pro (a
  commercial font) shows up as `unloaded` in `document.fonts` even on their own live site —
  so Archivo/Manrope are what a real visitor's browser actually renders, and matching those
  *is* matching the site (Cera Pro was never actually a factor for anyone). Their heading/
  button text computes to Archivo at weight 800; their paragraph text computes to Manrope at
  weight 400 — same display/body split this file already had, just the two families changed.
  Downloaded the real variable-font woff2 files from Google Fonts (same licence class, same
  self-hosting rationale as the previous faces — see fonts.css). `--font-display`/`--font-sans`
  in tokens.css updated; `index.css`'s negative-tracking comment (for wide/heavy display type)
  re-pointed at Archivo, value unchanged (still suits a bold grotesque face).
- **Light-mode background**: client asked to use their cream. Checked — `--brand-surface-2`
  in light mode was already their exact real page-background colour (`#fdfbf0`, sampled
  during the original rebrand and never touched since, including by the later color pass,
  which only touched card/border/accent). Re-verified with a fresh live pixel sample
  (`rgb(253, 251, 240)` on their real `<body>`, confirmed as the only background color in
  play — every section on their page is otherwise transparent over it). No change needed;
  called this out explicitly rather than silently no-op'ing the request.
- Verified live (headless Chrome): `document.fonts` shows Archivo/Manrope loaded; onboarding
  and Home render in the new faces in both languages/themes; light mode's page margins are
  visibly cream. Typecheck, 180/180 tests, and build all green.

## Dark-mode contrast fix (September 2026)

Client feedback: dark mode had nothing giving contrast, everything blended together.
Measured why (WCAG contrast ratio, not eyeballed): `--brand-border` (#1f3b2c) was only
1.25:1 from the card surface (#122a20), and `--brand-primary-lt` (the selected/accent
panel tint, #1a3a28) only 1.22:1 — both essentially the same green as the card they sit on.
That's the actual mechanism behind "blends in": every card outline, list divider, outlined
("secondary") button, and segmented control was a hairline nobody could see, and a
"selected" chip/badge looked identical to an ordinary one.

Fixed by raising both, blended further toward the sage accent rather than picked by eye:
- `--brand-border`: `#1f3b2c` → `#455d52` (card contrast 1.25 → 2.13, page contrast → 2.72)
- `--brand-primary-lt`: `#1a3a28` → `#344c41` (card contrast 1.22 → 1.64; sage text on top
  still 5.9:1, comfortably legible)

Verified live (headless Chrome, dark theme): Settings' outlined buttons, segmented
controls, and card boundaries are now clearly visible edges rather than same-colour blocks.
Light mode has the same structural gap numerically (border-vs-card ~1.06:1) but wasn't
part of this request — low-contrast hairlines read as normal/subtle in light mode in a way
they don't in dark, and light mode was just deliberately tuned in the previous pass — left
alone pending explicit ask. Typecheck, 180/180 tests, and build all green.

## Two branded builds: USA Peptide Depot + Peptides CR (September 2026)

Client request: the same app on two subdomains with two looks. USA Peptide Depot is
English only; the other is the pre-rebrand Peptides Costa Rica look (commit `53c0889`),
Spanish default with English kept. Everything else is identical.

**Mechanism: the brand is picked at build time, not runtime.** `VITE_BRAND=upd|pcr` (env
var, which is how each Netlify site picks) or `vite --mode upd|pcr` (the `dev:*`/`build:*`
scripts), default `upd` so the existing site is unchanged until someone sets it.
`vite.config.ts` resolves it once, throws on an unknown value, and `define`s
`import.meta.env.VITE_BRAND` so the app and config can't disagree. A runtime
hostname switch was rejected: the manifest, icons, `index.html` meta and the pre-paint theme
script would all need runtime switching, and a PWA's manifest can't really be swapped.
Two Netlify sites also give each brand its own origin, so IndexedDB, localStorage, service
worker, Netlify Blobs push store and VAPID keys are all separate for free. That's also why
storage identifiers (`peptidescr` Dexie DB, localStorage keys, notification tags) were
deliberately left identical across brands.

**Where brand lives:**
- `src/brand/brands.ts`: plain data (names, locales, manifest description, theme-color
  hexes), imported by both `vite.config.ts` (Node) and the app.
- `src/brand/index.ts`: `BRAND` for the app, plus the contact card data.
- `src/brand/<id>/tokens.css` + `fonts.css`: pulled in by `index.css` through the
  `@brand-styles` alias. pcr's are the `53c0889` files verbatim; the variable set was
  identical to upd's, so no gaps. New shared token `--brand-logo-glow`: the onboarding
  logo's glow was still hard-coded to the old navy after the rebrand.
- `public/<id>/` is Vite's `publicDir` (icons, logo, fonts), and `public/shared/`
  (`sw-notifications.js`) is served and emitted at the root by a small plugin, because Vite
  only has one publicDir. `peptidescrlogo.jpeg` (the unreferenced source JPEG) was not restored.
- `index.html` uses `%BRAND_*%` placeholders, filled by a `transformIndexHtml` plugin.
  `theme.ts` reads theme-color hexes from `BRAND`, so the old "keep in sync by hand" duplication
  between index.html and theme.ts is gone.
- Locale strings name the app as `{{appName}}` (i18next `defaultVariables`), so one pair of
  locale files serves both brands.
- `src/content/legal.ts`: one template, with each brand's seller notice. upd's output was
  checked byte-for-byte against the previous text and stays at LEGAL_VERSION 3, so nobody is
  re-prompted. pcr only ever had placeholder legal text, so its notice is new, built on its own
  site's stated "research use only, not for human or veterinary use". It needs lawyer review;
  version 4, above anything shipped, so a repointed domain would re-prompt.

**Keeping the other brand out of each bundle:** a `BRAND.id === ...` lookup or two named
consts picked by a ternary kept both brands' data in the bundle (spreads and function calls
aren't provably pure). Each brand's data is instead written inline in its branch of a literal
`import.meta.env.VITE_BRAND === 'pcr' ? … : …`, so the dead branch is deleted whole. Same
trick in `i18n.ts`: the upd build doesn't include `es-CR.json` at all. Checked by grepping
each `dist/`: no "USA Peptide Depot"/Archivo/sage in pcr, and no "Peptides CR"/Spanish UI
strings/Montserrat/navy in upd. Spanish still appears in upd's bundle in content that is
bilingual by design (compound catalogue, protocol templates, the legal template).

**Single-language UX:** the Settings language row is hidden, and onboarding step 1 stays as
a welcome screen (logo + "Welcome to {{appName}}") without the language cards, which keeps the
step count and the logo moment. `App.tsx` maps a stored locale the build doesn't offer
(an old `es-CR` settings row, an imported backup) to the default via `toSupportedLocale`.

**Verified:** typecheck, 185/185 tests (new `src/brand/brands.test.ts`), both builds. Both
builds were driven in headless Edge over CDP: full onboarding to Home to Settings. upd is
English, with a welcome step, no language row, UPD contact, legal v3 and green palette. pcr
is Spanish, with language cards, the language row, restored CR contact with WhatsApp, legal
v4 and navy palette. Lint has one pre-existing error (`react-hooks/set-state-in-effect`
in `App.tsx`'s theme effect), untouched here.

## Phase 2, batch 1: the vial layer (September 2026)

Scope decided with the developer after re-reviewing Phase 2 of CR-TRK-2608-A: build the
vial layer first (none of it depends on the client, and Phase 3's reorder prompt hangs off
it). The catalogue sync, cycling in weeks, "save as template" and site rotation come next.
**Email fallback is dropped.** Push is already live, and email would mean storing identities
server-side, contradicting the "no identity collected" legal text. **The dosed protocol
templates stay** (the developer's call, overriding the proposal's dose-free guidance), with
"save my protocol as a template" to be added in batch 2. The `userTemplates` table already
exists (schema v2) for that.

**Built:**
- **Custom compounds.** These are stored in the same `compounds` table (`isCustom`, ids
  `custom-…`), so the service worker's notification text needed no change.
  `getCompoundById`/`listSelectableCompounds` also answer for them through an in-memory
  mirror (`compounds.ts` bottom, kept in sync by `lib/customCompounds.ts`). Writes update
  the mirror synchronously, so a picker can select a compound the moment it's created. The
  App's loading gate waits for the first sync. An "Add your own compound" footer appears on
  both compound pickers; Settings → Your compounds handles edit and delete (delete only when
  unused).
- **Vials** (`lib/vials.ts`), with lot, batch, printed expiry and the user's own discard-by
  date. A protocol has at most one active vial. What's left is **derived, never stored**:
  the starting amount minus the `taken` logs carrying the vial's `vialId`, which
  `logProtocolDose` stamps. Editing or deleting history therefore corrects the vial by
  itself. Doses left are floored. "Enough until" walks the schedule. The discard-by date is
  never defaulted: `BrandConfig.defaultDiscardDays` exists but stays unset unless the client
  supplies a figure. Entry points are "Start a vial with this mix" in the calculator and
  the vial strip on each protocol card (gauge, finish/discard/start next, edit details).
- **Alerts:** low stock (3 or fewer doses left, or the last dose within 7 days), empty,
  discard-by and printed expiry (3 days ahead, then passed). They appear on Home, in the
  bell (same computed list, so the count and panel agree), and as notifications.
  Notifications work two ways:
  - Foreground: once per alert, forgotten when the alert clears.
  - Closed app: date alerts are pushed at 09:00 on the notice day and on the date itself,
    tagged `vial|<id>|<kind>|<day>`. The service worker reads the vial's current dates from
    IndexedDB, so the server still learns nothing.

  There's no reorder button: that's Phase 3. `VialAlertCard` has an empty action slot for it.
- **Visual syringe** (`lib/syringe.ts` + `SyringeGraphic`). It uses the smallest real barrel
  for the type that holds the draw (U-100: 30/50/100 units, 2-unit marks on the 100), with
  theme tokens only. It appears in the calculator result (hero tone) and on a protocol's
  saved mix.
- **Adherence**: taken ÷ settled scheduled doses over 30 days. Skipped doses are shown
  separately, and doses still inside the 12-hour missed window aren't counted yet. Paused
  protocols report nothing. It shows on protocol cards and on the Home hero.
  `schedule.ts`'s matching rule was generalised to `matchLogsToOccurrences` (and
  `findUnloggedOccurrences` wraps it unchanged), so adherence can tell taken from skipped
  without a second copy of the rule.
- **Month calendar** on History (List | Month): taken, skipped, missed and scheduled day
  markers, drawn by a custom react-day-picker `DayButton` that reads them from a context.
  Tapping a day lists its logs; missed or just-due doses can be backfilled with the same card
  as Home's catch-up.
- **Backup format v2** (vials, custom compounds, user templates). v1 files still import. A
  dose-to-vial link whose vial isn't in the file is dropped rather than failing the import.
  The CSV gains lot and batch columns.

**Fixed along the way:**
- On the English-only build, an older install could still have `es-CR` saved. The app now
  saves the corrected locale, because the service worker reads `settings.locale` directly
  and would otherwise send closed-app reminders in Spanish.

**Verified:**
- Typecheck, 224/224 tests (new: vials, adherence, syringe geometry, registry, backup v2,
  push vial tags, month marks), and both brand builds. The upd bundle has no Spanish vial
  strings and neither brand's name leaks into the other's.
- In headless Edge over CDP, on both brands:
  1. Added a custom compound in Settings.
  2. Seeded a protocol with mixed history: 76% adherence and 3 missed.
  3. Started a vial: 20 doses left.
  4. Backfilled a missed dose from Month view: 19 left, which shows the vial link works.
  5. Backdated the discard-by date: the Home alert appeared and the bell went from 5 to 6.
  6. The calculator drew a 10-unit syringe and offered "start a vial".
  7. Exported a backup, wiped the vial and compound, and imported it: both restored, still
     19 left.
  8. A v1 backup imported.
  9. Light and dark themes both checked.
- Lint still shows the one pre-existing `set-state-in-effect` error in `App.tsx`.

## Phase 2, batch 2 (1 of 5): store catalogue sync (October 2026)

The rest of Phase 2 was planned with the developer as five features, each committed separately:
catalogue sync, cycling in weeks, titration (pulled forward from Phase 4, because both stores
sell many GLP-1 sizes), injection-site rotation, and "save as template". This entry covers the first.

**Both stores can be read, so both brands sync:**
- **Peptides CR** is WooCommerce. Its public Store API
  (`peptidescostarica.net/wp-json/wc/store/v1/products`) lists all 79 products, one per vial size.
  It sends no `Access-Control-Allow-Origin` header, so the app can't fetch it directly.
- **USA Peptide Depot** is a custom Next.js site. Its own `/api/products` (bare domain
  308-redirects to `www.`) currently returns **7 of the 20 products on `/shop`**. It's
  undocumented and ignores paging parameters. Decided: build on it as-is, ask the client to make it
  return everything (HANDOVER), and don't scrape `/shop`.

**Server:** `netlify/lib/catalogue.ts`, plus a thin wrapper in `netlify/functions/catalogue.ts`
(`GET /api/catalogue`).
- It picks the store from the site's `VITE_BRAND`, fetches it (Woo is paged by `X-WP-TotalPages`),
  and flattens each product to `{ name, slug, sku, category, inStock, url }`. Woo's HTML entities
  (`&amp;`) are decoded.
- It takes no input, and the upstream URLs are constants.
- The edge caches it for an hour (`Netlify-CDN-Cache-Control`, stale-while-revalidate a day).
  An empty or failed upstream response is a 502 and isn't cached.
- `vite.config.ts` mounts the same handler for `vite` and `vite preview`, so local runs hit the
  real store.

**App:** `src/lib/storeCatalogue.ts` does the interpretation, because the app is what knows its
own compounds.
- Sizes are parsed out of names. The parser handles "10mg", "5 mg", "75 IU", "10,000 IU", "10ml",
  "1.5mg", and "KissPeptin-10 10mg" (read as 10 mg).
- Products are grouped by name, with the size and any parenthetical removed.
- A group whose name slugs to a built-in id, or that's in the brand's alias table
  (`src/content/storeAliases.ts`), **keeps the built-in id**. Templates, maths and existing records
  therefore still resolve, while the name and category shown are the store's. The built-in name
  becomes a searchable alias, so typing "Retatrutide" finds "GLP-1". How it's measured (unit, form,
  blend/diluent flags) stays the built-in's, since the maths depends on it.
- Everything else gets a `store-` id and is measured from its sizes. mL means a ready solution,
  IU means IU-dosed, and "water", "diluent" or "reconstitution solution" means a diluent.
- Alias tables are per brand ("GLP-1" is Retatrutide at Peptides CR). They contain only certain
  equivalents: UPD's "CJC-1295 (No DAC)" is **not** "CJC with DAC". Like `src/brand/index.ts`,
  each build keeps only its own table (checked by grepping both `dist/`s).
- On the real data, Peptides CR's 79 products become 48 compounds. All 38 built-ins match; 10 are
  new, e.g. AHK-Cu, VIP, SNAP-8, HMG, GHRP-6, oxytocin, TB-500 (separate from TB-4 at this
  store) and AA water. UPD's 7 become 7.
- Woo lists a product's categories alphabetically, so "first category" is the alphabetical first
  (GHK-CU shows as "Collagen Peptides").

**Storage:** store rows live in the Dexie `compounds` table (`source: 'store'`). The service
worker's notification text therefore needs no change.
- `ensureCompoundsSeeded` now skips ids that have a store row, inside one transaction, so a re-seed
  can't undo a rename.
- A product the store drops keeps its row with `listed: false`, so existing records keep their
  name.
- An in-memory mirror (like custom compounds) feeds the synchronous lookups. The App's loading gate
  waits for it, so a built-in name never flashes before the store's.
- The app syncs on open (after seeding) and on return to the foreground, at most hourly
  (localStorage timestamp). Offline, a 502, or an odd response changes nothing.

**Picker:** "From the {{appName}} store" first, then "Other compounds", in one alphabetical group
each (`listSelectableCompounds`, `toCompoundOptions`).
- `Combobox` gained `group` headings and search-only `keywords`.
- Its rows now put the hint (category) **under** the name. At 320px, store names like "GLP-1 / GIP
  / Glucagon" and long store categories couldn't both fit side by side.
- The calculator's diluent quick-fill is one row per diluent with size chips. The store's longer
  names had wrapped the old "name + size" chips onto three lines.

**Backup v3** carries the store compounds the user's records refer to, so a restore onto a fresh
device shows names before its first sync. They're restored unlisted and without store products, and
only where the device has no store row of its own. v1 and v2 files still import.

**Verified:**
- Typecheck, 265/265 tests, and lint (only the pre-existing `App.tsx` theme-effect error).
- Tests cover the server with fixtures trimmed from both real responses, and the app's mapping run
  over every real product from both stores (passed through the server's own normalizer).
- Both brand builds, with no alias-table or brand leakage across them.
- Live in headless Chrome over CDP against `vite preview` and the real stores. Peptides CR at 390px:
  48 store rows, store heading first, no "Other" section (it sells every built-in). UPD at 320px: 7
  store rows plus 33 built-ins under "Other". On both:
  - "Retatrutide" finds the store-named compound.
  - With `/api/catalogue` blocked, the synced list stays and nothing is unlisted.
  - There were no console errors.
- Not verified: the function on Netlify itself (edge caching, `process.env.VITE_BRAND` there).

## Phase 2, batch 2 (2 of 5): cycling in weeks (October 2026)

New schedule kind `cycleWeeks` (`src/lib/schedule.ts`): one of the plain patterns (daily, every N
days, set weekdays) runs for N weeks on, then nothing for M weeks off, repeating from the start
date ("Mon/Wed/Fri for 8 weeks, 4 off"). This is the shape the developer picked. The old
day-based `cycle` is unchanged; its label is now "Cycle (days on/off)" to tell the two apart.
- **Every N days restarts at each on-block**, so every block opens with a dose. Weekdays follow
  the calendar.
- **Optional fixed run:** `cycles` stops it after that many on-blocks. `washoutWeeks` (only
  meaningful with `cycles`) is the rest after the last block; it replaces that block's off weeks,
  and then the protocol is complete. A washout schedules nothing, so `isScheduledDay` only has to
  stop after the last block. `getNextOccurrence` is then null, and Home and the reminders simply
  run out.
- **`cyclePhase(ctx, day)`** reports on / off / washout / done, which week of how many, and when
  the next phase starts. It's for display only: what's scheduled always comes from
  `isScheduledDay`. The protocol card shows it ("Off · week 2 of 4 · resumes 03/11/2026",
  "Washout · week 1 of 2 · ends …", "All cycles complete"). It also replaces the long kind name
  with "8 wk on / 4 wk off".
- **Home:** an upcoming card in the off weeks says "Off week · next dose <date>". It uses the
  dose's own date, not the day the on-block starts, because a weekday pattern may not dose on
  that day.
- Occurrences, missed doses, adherence, the month calendar and push reminders all go through
  `isScheduledDay`, so they needed no change.

**Form:** the schedule state is now one `ScheduleFields` object (`src/lib/scheduleForm.ts`)
instead of eleven `useState`s.
- `scheduleFields(schedule)` prefills it, from an existing protocol or a template.
- `parseScheduleFields` reads it back, one value per field, so the form flags exactly which field
  is wrong. The schedule is `null` until everything it needs is valid.
- One behaviour change: "Specific weekdays" with no day picked no longer saves as Monday; Save
  stays disabled instead ("validated, not coerced").
- The weeks-cycle fields reuse the every-N input and weekday chips under a "While on, dose" select.
  A select rather than a segmented control, because three Spanish labels don't fit at 320px.
- Weeks are capped at 104, cycles at 52 (`sanitize.ts`).

**Backups:** validation accepts `cycleWeeks`, checking the inner kind *before* parsing it, so a
crafted file can't nest cycles inside cycles. It drops a washout that has no cycle count.

**Verified:**
- Typecheck, 287/287 tests (new: block boundaries, both inner kinds, the restart rule, fixed runs
  ending, every `cyclePhase` state, form round-trips and refusals, backup validation), lint (only
  the known `App.tsx` error), i18n 363/363, and both brand builds.
- Live in headless Chrome on the Peptides CR build, English at 390px and Spanish at 320px:
  - Seeded protocols mid-off-week and mid-washout showed the right phase and dates on the cards
    and on Home.
  - A weekday weeks-cycle with 3 cycles built through the real form saved exactly what was
    entered.
  - No overflow and no console errors.
  - Two 320px Spanish layout defects were found and fixed: the paired week inputs misaligned when
    one label wrapped, and "250 mcg" split across lines on the card.

## Phase 2, batch 2 (3 of 5): titration, moved up from Phase 4 (October 2026)

The proposal moves titration into Phase 2 if GLP-1s are a big part of the business. Both stores
list many GLP-1 sizes, so the developer chose to include it. Decided with them: steps advance **by
themselves** on their dates, with a heads-up a few days ahead, and the last step holds.

**Model** (`src/lib/titration.ts`): `Protocol.titration = { steps: [{ doseAmount, weeks }] }`, at
least 2 and at most 12 steps, all in the protocol's `doseUnit`. It's optional and unindexed, so
there's no Dexie bump.
- Steps run in **calendar weeks from the start date**; off weeks in a weeks cycle count. That makes
  each change a fixed date that can be announced ahead, rather than one that drifts with every off
  or paused stretch. The form says so.
- `doseAmount` is kept equal to step 1, so anything not taught about titration still reads a real
  dose. Backup import enforces that too.
- `doseOn(protocol, day)` gives the dose in force on a day; `nextDoseChange` and `doseChangeNotice`
  give the next change and whether to announce it (3 days ahead, and on the day itself).

**Every dose read is now date-aware:**
- Logging (`logProtocolDose` records the dose on the day administered, so a backfill gets that
  day's step).
- Dose cards, History's calendar rows, the protocol card ("2.5 mg → 5 mg from 04/10/2026"), the
  calculator prefill (today's step) and the "next step: reconstitute" prompt.
- Foreground notifications, and the service worker's closed-app text. The service worker carries
  a plain-JS `doseOnDay`. A test lifts it out of the file (`?raw` import) and checks it against
  `doseOn` for every day of a year, at 07:00 and 23:00, including across DST.
- **Vials:** with a titration, doses-left walks the upcoming doses at each one's own amount, so a
  step up shortens the run. In the test, 10 mg covers 3 doses where a fixed 2.5 mg would cover 4.
  A vial that outlasts the 400-day look-ahead counts the rest at the latest step and shows no
  run-out date, the same as the fixed-dose case.
- `formatDose` uses a non-breaking space, so "2.5 mg" never splits across lines at 320px.

**Heads-up:** `computeDoseChanges` (`homeData.ts`) feeds a "Dose changes" section on Home and the
bell panel from one list, and the bell count includes it. `DoseChangeCard` uses the calm accent
tint; a planned change isn't a warning. It isn't pushed.

**Saved mix:** when today's step differs from the dose a saved mix was worked out for, the mix panel
says so and offers **Recalculate**, which opens the calculator at today's dose. This only happens for
titrated protocols. A fixed-dose protocol's mix may be for another dose on purpose, and its summary
already says which.

**Form:** a "Change the dose over time" switch under the dose, which becomes "Starting dose". The
editor (`TitrationEditor`, logic in `src/lib/titrationForm.ts`) shows step 1 from the dose field
plus its weeks. Later steps each have a dose and weeks, except the last ("Then holds until the
end"). There's add/remove, a 12-step cap, and invalid input disables Save.

**Verified:**
- Typecheck, 306/306 tests (new: step boundaries, before-start, single-step, change notices, the
  service-worker parity check, the vial walk, form round-trips and refusals, backup validation),
  lint (known `App.tsx` error only), i18n 379/379, both builds.
- Live in headless Chrome on Peptides CR at 390px and 320px:
  - Heads-ups for a change in 2 days and one today, on Home and in the bell.
  - The due card showed the new step's 5 mg, and Taken logged 5000 mcg.
  - The card showed "→ 5 mg from …", and the vial read 3 doses, enough until the step day.
  - The saved-mix notice's Recalculate opened the calculator at 5.
  - The plan loaded back into the edit form, with no overflow and no console errors.
- A tooling slip was caught by lint: escape sequences typed into tool calls become literal
  characters, so a raw NBSP landed in `formatDose`. It's now `String.fromCharCode(0xa0)`, and a
  test pins the output. The batch-1 store test's right-to-left override character is now explicit
  too.

## Phase 2, batch 2 (4 of 5): injection-site rotation (October 2026)

Opt-in per protocol, as decided with the developer: when it's on, tapping **Taken** opens a picker
with the most-rested site preselected, one more tap to confirm. Protocols without it log exactly as
before. Skipped never asks.

**Sites** (`src/lib/injectionSites.ts`), the developer's "standard set, editable":
- Subcutaneous: the 4 abdomen quadrants, thighs L/R, backs of the upper arms L/R, glutes L/R.
- Intramuscular: deltoids, glutes, thighs L/R.
- Route "other" has none, and the option isn't offered.
- Thigh and glute ids are shared between the two routes. It's the same area of the body, so they
  share rest tracking.

**Rest:** counted across **all** protocols (same patch of skin, whatever went into it), from taken
doses that recorded a site.
- The suggestion is never-used first, then the least recently used; ties go to the fixed order.
- The app shows days ("rested 9 days", "used today", "not used yet") and makes no claim about how
  long a site should rest.

**Data:** `Protocol.siteTracking = { sites }` (present means on) and `DoseLog.site`. Both are
optional and unindexed, so there's no Dexie bump. `logProtocolDose` takes the site; only a taken
dose stores one.

**UI:**
- **Picker:** `SitePickerSheet` shows a Front/Back toggle when the sites span both views, the body
  map, and a full-width row per site with its rest days. A "Log at <site>" button confirms; Cancel
  logs nothing. It's mounted only while open, so each opening starts from a fresh suggestion.
- **Body map:** `BodyMap` is an inline SVG drawn as a **mirror**, so the body's left is on the
  screen's left in both views, marked L/R. Zones are focusable and labelled, but the rows are the
  primary touch targets.
- **Protocol card:** "Next site: Left thigh · rested 9 days".
- **Form:** a "Track injection sites" switch plus chips for the route's sites. Changing the route
  resets the chips to the new route's set, and an empty selection disables Save.
- **History:** rows show the site, and the edit form has a site select (for taken doses whose
  protocol tracks sites, or that already have one).
- The CSV gains an `injectionSite` column.

**Backups:** known site ids are kept; unknown ones are dropped rather than failing the restore.
A tracking list left with no known site turns tracking off.

**Verified:**
- Typecheck, 315/315 tests (new: suggestion order, cross-protocol rest, skipped doses ignored, rest
  days, route filtering, backup handling), lint (known `App.tsx` error only), i18n 410/410, both
  builds.
- Live in headless Chrome on Peptides CR, English at 390px and Spanish at 320px:
  - Taken opened the picker with the longest-rested site preselected; another protocol's use of
    the upper-left quadrant counted.
  - The back view showed the arm and glute sites.
  - Confirming logged the site.
  - The card named the next site and History showed it.
  - The form loaded tracking back, and switching to intramuscular swapped in the IM sites.
  - No overflow and no console errors.
- Two defects were found that way and fixed:
  - With ten sites the sheet's flex column squashed the map to nearly nothing (`shrink-0`, and a
    check now asserts its size).
  - "upper right" + "suggested" read as one word, because only a margin separated them.

## Phase 2, batch 2 (5 of 5): save a protocol as a template (October 2026)

Added to Phase 2 in batch 1, alongside keeping the built-in dosed templates (the developer's call).
The `userTemplates` table has existed since schema v2.
- **Save:** a protocol card's menu has "Save as template". It asks for a name (prefilled from the
  protocol) and stores the compound, dose, schedule, reminder times, route, titration and site set.
  It doesn't store dates, history, the vial or the saved mix: a template is a copy, not a link
  (`src/lib/userTemplates.ts`).
- **Use:** the template picker (the Protocols tab's Templates, "New", and onboarding) shows "My
  templates" above "Starter templates". Search and category chips apply to both, and saved ones
  can be deleted, which never touches protocols made from them.
- **One way into the form:** built-in and saved templates both become a `ProtocolPrefill` before
  reaching `ProtocolForm`. Its `template` prop no longer takes the built-in shape, and onboarding
  uses the same type. Hand-picked custom days already in the past are dropped from a saved template
  when it's used.
- Template rows use `scheduleSummary` ("6 wk on / 2 wk off") and mark a titration "(stepped)". The
  protocol card uses the same helper.

**Verified:**
- Typecheck, 319/319 tests (new: what a template keeps and leaves out, the name rule, both prefill
  paths giving the same shape, past custom days dropped), lint (known `App.tsx` error only), i18n
  parity, both builds.
- Live in headless Chrome on Peptides CR at 390px:
  - Saved a weeks-cycle, titrated, site-tracked protocol under a new name.
  - It appeared under "My templates" as "(stepped) · 6 wk on / 2 wk off".
  - Creating from it prefilled everything, and saving produced an identical plan.
  - Deleting it left both protocols in place, with no console errors.

## Tier 1 (1 of 5): late and early doses (October 2026)

From the competitor review (Shotsy handles this; we didn't). Before this, a dose only counted on its
scheduled calendar day. A weekly shot taken a day late read as missed, and its log matched nothing.

**Matching** (`matchLogsToOccurrences`, `src/lib/schedule.ts`) now has two passes:
1. **Same day, nearest in time.** Unchanged.
2. **Late or early, only between doses at least two days apart.** A leftover log pairs with the
   nearest unmatched dose within half the gap to its neighbours, capped at 3½ days, closest pairs
   first. A weekly dose gets ±3½ days and an every-other-day dose ±1 day. Daily doses stay
   same-day only, so an extra evening log can't stand in for the next morning's dose (an existing
   adherence test pinned that).

**Range helpers:** the gap is measured within the list given, and a log just outside a range has to
be seen. So every caller now goes through `matchLogsInRange` / `findUnloggedInRange`, which match
over ±4 extra days and then trim to the range. That covers due/missed/next, adherence, Home's
today, History's calendar, vial run-out, push and foreground reminders. Pass 2 binary-searches the
leftover logs, so a 400-day horizon against long histories stays cheap.

**UI:**
- **Next up** offers Taken/Skipped whenever logging now would settle the dose (`wouldSettle`), e.g.
  a Monday weekly dose on Saturday, not only on its own day.
- **Catch-up:** Taken on a dose from an earlier day, where logging now still counts for it, opens
  `LateDoseSheet`: **Just now** (the default) or **On schedule** (the old behaviour). With "just
  now", a once-a-week weekday or every-N-days schedule (`shiftScheduleTo`, `src/lib/lateDose.ts`)
  can **keep the schedule** or **move future doses** to that weekday or count from today. Each
  choice shows its resulting next dose.
- Moving restarts tracking at the start of that day, like any schedule edit. Moving an every-N
  schedule moves its start date, so a titration shifts with it.
- If the protocol tracks sites, the site picker follows.

**Verified:**
- Typecheck, 328/328 tests (new: weekly late and early, the 3½-day cap, daily staying strict, logs
  just outside a range, `wouldSettle`, every `shiftScheduleTo` case), lint (known `App.tsx` error
  only), i18n parity.
- Live on the UPD build at 390px. A weekly dose missed two days ago appeared in Catch-up. Next up
  offered logging a weekly dose two days early. Taken asked when; "Just now" plus "Move to
  Saturdays" logged at the real time, moved the schedule to today's weekday, and cleared Catch-up.
  No console errors.

## Tier 1 (2 of 5): results tracking and the Progress tab (October 2026)

Shotsy's core free layer, and present in every top app: what happens to the person, next to what
they took. Lives in a new fifth tab, **Progress**, as the developer chose.

**Data** (`src/lib/results.ts`, Dexie **v3**: two new tables, nothing to upgrade):
- `weights`: any number per day, each with its own time, in whole grams. Switching kg/lb never
  rounds a stored value. Accepted range is 20–400 kg, to catch typos and unit mix-ups.
- `checkIns`: one per day, keyed by its date. It holds:
  - energy, mood, sleep and appetite/"food noise" (1–5);
  - side effects as symptom → severity (mild, moderate, severe; not felt means absent);
  - optional waist (whole mm) and body fat %;
  - a note.
  `cleanCheckIn` keeps only what was answered, and clearing everything deletes the day.
- Settings gains `weightUnit` (unset means the brand default: lb for USA Peptide Depot, kg for
  Peptides CR), `goalWeightGrams`, and `symptoms`, which hides built-ins and adds the user's own
  (up to 30).
- The built-in symptom list includes injection-site reaction and pain when injecting, as the plan
  asked.
- **Start weight** is the earliest weight on record. It's labelled "before your first dose" when
  it predates the first taken dose, which is Shotsy's baseline. An earlier date can be picked
  when logging, so a pre-treatment weight can be added afterwards.

**UI:**
- **Progress tab:**
  - A weight card with the latest weight, change since start (and %), the start line, and a goal
    bar ("Goal 180 lb · 12% of the way").
  - "Today" with the check-in summary or a prompt.
  - Recent check-ins (tap to edit that day) and recent weights (delete).
  - A sliders button opens goal, unit (kg/lb, converting what's typed) and the symptom list.
- **Check-in sheet:** 1–5 chips (tap again to clear), a None/Mild/Moderate/Severe control per
  symptom, measurements behind "Add measurements", and a note.
- **Onboarding step 7, "Your starting point":** weight today and an optional goal. It's only
  shown after a first protocol is saved ("once someone has a protocol"), is skippable, and has no
  back button, since going back into the saved protocol's form invites a duplicate. The progress
  bar is now out of 7.
- **Home:** a quiet "How are you today?" card while there's an active protocol and nothing has been
  recorded today.

**Backup v4** carries weights and check-ins. Check-ins are rebuilt through `cleanCheckIn`, and
implausible weights or duplicate days reject the file. The unit, a plausible goal and a cleaned
symptom list come through settings. v1–v3 still import.

**Verified:**
- Typecheck, 337/337 tests (new: unit round-trips, progress maths, baseline, check-in cleaning,
  the symptom list, backup v4), lint (known `App.tsx` error only), i18n 508/508, UPD build.
- Live on the UPD build at 390px:
  - Went through real onboarding to the new step, which saved 210 lb as 95,254 g with a 180 lb
    goal.
  - Five tabs with no overflow.
  - Logged an earlier 214 lb weight, which became the start "before your first dose", with
    "−4 lb since start (1.9%)" and "12% of the way".
  - The check-in stored only energy 4 and nausea mild, and Today summarised it.
  - Switching to kg showed 95.3 kg. No console errors.
- One fix came out of it: before any dose was taken, the start weight wasn't labelled "before your
  first dose", though it is.

## Tier 1 (3 of 5): charts that connect results to doses (October 2026)

Shotsy's "unique" charts, cheap here because the dose-step and site data already exist. They're
a **Trends** section on Progress, under one filter row (1 mo / 3 mo / 6 mo / All, plus "Doses
of …" when more than one protocol has doses). Everything below the filters follows them. Built
with the dataviz skill's method; hand-rolled SVG, so no chart dependency is added to the bundle.

**Views** (data in `src/lib/progressCharts.ts`, pure and tested; drawing in `ProgressCharts.tsx`):
- **Weight by dose:** a 2px line whose segments, and ≥8px dots with a surface ring, take the
  dose step in force when each weight was measured (`stepOn` → `doseOn`).
  - Weights before the protocol started are "Before first dose", in the muted grey.
  - Hairline solid grid with round ticks (`niceTicks`) and a goal line if it's in view.
  - A crosshair and tooltip that snaps to the nearest point, with arrow keys on focus.
  - A legend when there's more than one step, and "Show as a table".
- **Results by dose:** a table. For each step across the whole protocol: weeks on it, weight
  change (its last weight minus the last one before it), per week, and side-effect days out of
  check-in days with mean worst severity.
- **Side effects and doses:** a timeline with a dose-marker row and one severity row per symptom
  that occurred (most frequent first, 8 shown, the rest in the table).
  - Daily columns up to 60 days, then weekly bins (worst severity of the week), so cells stay
    tappable at 320px.
  - Each whole column is the hit target, with a tooltip and arrow keys.
  - "Show as a table" lists the days and weeks that had anything.
- **Results by injection site:** doses per site, and how many had a site reaction or pain
  recorded that day (with mean severity).
- **Calendar day:** History's month view now shows the selected day's weights and check-in
  (summary and note), with "Add/Edit this day's check-in" opening the same sheet.

**Colour:**
- Dose steps use an **ordinal ramp in each brand's own hue** (`--chart-dose-1..4`), and severity
  a shared amber ramp (`--chart-sev-1..3`), both in `tokens.css` for dark and light.
- Each was run through `validate_palette.js --ordinal` against that mode's card surface; one light
  severity step failed the 2:1 floor and was stepped darker.
- Fewer than four steps **spread across the whole ramp** (two steps get the two ends). A first
  render showed 2.5 mg and 5 mg as nearly the same green, because they'd taken the two lowest
  shades.
- Text never takes the series colour.

**Verified:**
- Typecheck, 347/347 tests (new: step naming and shading, weight points, results by step and by
  site, daily and weekly timelines, focus choice, range starts, ticks), lint (known `App.tsx`
  error only), i18n 553/553, UPD build.
- Live on the UPD build, dark and light at 390px, with six weeks of seeded data:
  - The legend showed Before first dose / 2.5 mg / 5 mg, and the line used two shades.
  - Both steps were in the by-dose table, with the timeline and site table present.
  - Hovering gave "94.8 kg · 02/10/2026 · 5 mg".
  - The calendar day showed "Energy 4" and its note.
  - No overflow and no console errors.
- Fixed on the way:
  - The chart never measured its width when its data arrived after the first render (now a
    callback ref).
  - "6 months" wrapped in the range control (now "6 mo").
  - "Darker when more severe" was wrong on the dark theme, where severe is the brighter step.

## Tier 1 (4 of 5): reorder loop and unopened vials (October 2026)

The first piece of Phase 3, and the client-ROI item: a nudge at the moment a customer would
otherwise go looking for a supplier.

- **Reorder button** in `VialAlertCard`'s empty action slot (Home and the bell). It shows on a
  low-stock or empty alert when there's nothing unopened left.
  - It's a plain link to the product on the brand's own store, taken from the catalogue sync's
    stored links (`Compound.storeProducts`). It prefers the same vial size in stock, then the
    same size, then anything in stock (`reorderProduct`, `src/lib/reorder.ts`).
  - Nothing is written to the store and nothing about the customer leaves the device.
  - No button when the store doesn't sell it.
- **Unopened vials on hand** (`Protocol.spareVials`, a −/+ on the protocol's vial strip). While
  there are some, the alert says "N unopened vials on hand." and doesn't nudge. Starting the next
  vial (`startVial`) uses one up.
- **"Order by <date>"** = the vial's "enough until" date minus `BrandConfig.shippingDays`. As the
  developer chose, it's **unset for both brands until the client confirms shipping times**
  (HANDOVER question 5), so no date shows. Setting the number turns it on.
- Fixed on the way: the alert card didn't re-render when a catalogue sync landed, so the button
  only appeared on Home's next minute tick. It now subscribes (`useCompound`).

**Verified:**
- Typecheck, 352/352 tests (new: product choice, the nudge rule, order-by), lint (known `App.tsx`
  error only), i18n 563/563, PCR build.
- Live on the PCR build against the real store. A tirzepatide vial with one dose left showed
  Reorder, linking to `peptidescostarica.net/product/tirzepatide-10mg/`, with no order-by date.
  Adding one unopened vial switched the alert to "1 unopened vial on hand." with no button. No
  console errors.
- Not exercised live: the spare count dropping when the next vial is started. That's a one-line
  update inside `startVial`'s transaction.

## Tier 1 (5 of 5): report for a doctor (October 2026)

Shotsy's "feel prepared at every appointment". **Report** on Progress opens a full-screen
summary for a chosen period (1 mo / 3 mo / 6 mo / All). **Print or save as PDF** hands it to the
browser's print dialog, which saves a PDF or shares it on a phone. There's no PDF library, and
nothing leaves the device unless the person sends it.

**Content** (`buildReport`, `src/lib/report.ts`, pure and tested). It's a record, not an
interpretation:
- **Protocols:** active ones, plus any that logged a dose in the period. Each shows compound,
  route, start, today's dose and schedule, titration steps, and adherence over the same period
  (taken / skipped / missed).
- **Weight:** start → latest (change), and the weight-by-dose chart with **dose markers**: a tick
  along the bottom for each taken dose (a new `doseMarks` option on `WeightDoseChart`).
- **Side effects reported:** per symptom, days reported out of days checked in, worst and mean
  severity.
- **Dose log:** date and time, compound, dose, status and site.
- Notes are left out on purpose. They can be private, and the person can add context themselves.

**Printing:** the view is portalled to the end of `<body>`. An `@media print` block in `index.css`
hides `#root` only while the report exists (`body:has(.report-portal)`), un-fixes the overlay so it
flows across pages, and hides controls (`.no-print`, including the charts' "Show as a table").
`beforeprint`/`afterprint` switch the page to the light theme and back, so it prints dark on white
in either theme.

**Verified:**
- Typecheck, 355/355 tests (new: period filtering, protocols included, adherence over the period,
  the symptom summary), lint (known `App.tsx` error only), i18n 592/592, PCR build.
- Live on the PCR build with six weeks of seeded data. The report showed all four sections, the
  titration steps ("2.5 mg × 3 weeks → 5 mg") and 7 dose ticks.
- `Page.printToPDF` (the real print path) produced a two-page A4 PDF: light, everything legible,
  the line in two dose shades with ticks, and the dose log with sites.
- The theme was back to dark afterwards. No console errors.

## Site picker redesign (October 2026)

The developer found the Phase 2 site picker clunky and its figure cartoonish: rounded boxes for a
body, a Front/Back toggle, and a 10-row list that pushed the button off-screen. Chosen with them:
**front and back side by side with no list**, a **realistic gender-neutral figure**, and **recently
used sites faded**.

- **Figure** (`BodyMap.tsx`). One outline path, used for both views. It's built from a list of
  points for the right half (`HALF_OUTLINE`), mirrored, and smoothed as a closed Catmull-Rom
  spline, so it stays symmetric and is easy to adjust. Proportions are roughly 8 heads tall. The
  back view adds a faint spine and gluteal folds, the front a navel. It's cropped below the calves
  (the lowest site is the thigh) and fades out there, so it can be drawn larger.
- **Sites** stay as zones on the body. The abdomen quadrants are kept clear of the navel. Each tap
  area is larger than the drawn zone, filling the space up to the next site: about 33×35 px for
  an abdomen quadrant at 390px wide, 31×33 at 320. The chosen site is filled with a soft halo,
  and the suggested one gets a dashed outline once something else is picked. The keyboard focus
  ring outlines the tap area.
- **Fading** (`restEmphasis`, `src/lib/injectionSites.ts`, tested). It's relative: 0 is the site
  used most recently, 1 the one rested longest (never used counts as one day more than the longest
  rest), so it ranks sites against each other without claiming how long one *should* rest. "Faded
  sites were used more recently." explains it once anything has been used.
- **Sheet** (`SitePickerSheet.tsx`). The map scrolls. A card naming the chosen site with
  "Suggested" and its rest, and the **Log dose** button, are pinned below it, so on a short phone
  the button never scrolls away. The button no longer repeats the site name, because "Registrar
  en Abdomen, arriba a la derecha" was cut off at 320px. Each zone's accessible name now carries
  the rest ("Left thigh, rested 3 days"), since the list that showed it is gone.
- Figure width is `min(8.5rem, 40vw, 22dvh)`. A view with none of the protocol's sites is left
  out, so an abdomen-only protocol shows just the front.

**Verified:** typecheck, 357/357 tests, lint (known `App.tsx` error only), i18n 594/594, both
builds. Checked live (`check-bodymap`) on both brands, in dark and light, English and Spanish,
at 390×844, 375×667 and 320×568/640:
- both figures and all 10 zones drawn, with the suggested site preselected;
- recently used sites fainter;
- tapping the body or pressing Enter on a focused zone picks the site;
- the Log button is in view and nothing is clipped or overflowing;
- the dose is logged at the chosen site, and there are no console errors.

An intramuscular protocol (deltoids, glutes, thighs) and a front-only set were also checked.

## Back navigation (October 2026)

Asked for: a back step to whatever the previous page was. Before this, tabs were plain state, so
the phone's or browser's back left the app, and the in-screen chevrons only went "up" (a
protocol opened from Home went back to the protocol list, never to Home). Chosen with the
developer:
- a **back arrow at the top-left of the app bar**, shown whenever there's a previous page;
- the **logo moved to the centre** of the bar, so it never shifts as the arrow comes and goes;
- **system back does the same**;
- back **closes an open sheet or dialog first**.

- **Pages** (`src/lib/pages.ts`, pure and tested). A page is a tab plus its sub-page:
  - the protocol list, the template picker, or a protocol form (new, from a template, for a
    compound, or editing one);
  - the calculator for a protocol;
  - a dose being edited in History.

  App keeps every page visited (capped at 50) and renders the last. This replaces the old tab
  state and its one-shot hand-offs (`calculatorProtocolId`, `newProtocolCompoundId`,
  `editProtocolId`); `ProtocolsScreen`'s mode and History's `editingId` now come from the page.
  Two rules make flows read right:
  - **Saving a new protocol** goes back past the template picker (`popPage(…, isProtocolPicker)`).
    Cancelling is ordinary back, so it returns to the picker to choose again.
  - **"Reconstitute now"** after saving drops the finished form and picker
    (`pushPage(…, isProtocolFlow)`), so back from the calculator never reopens an empty
    "new protocol" form.
- **One back path** (`src/lib/backStack.ts`, tested with a fake history). The app bar's arrow
  and `popstate` both take one step: close the newest open layer, else go back a page.
  - The browser sees a single extra history entry while there's anything to go back from. It's
    put back after each step if more remain, and taken off when nothing is left, so back from the
    first screen still leaves the app.
  - The URL never changes, so there's nothing for Netlify routing or the service worker to
    handle.
  - Our own `history.back()` (taking the entry off) is told apart from the person's, and a new
    entry waits for it to land, so a sheet closing as the next opens can't knock the history out
    of step.
- **Sheets and dialogs** register themselves while open: `Dialog`, `Sheet` and `AlertDialog` in
  `components/ui` now wrap Radix's root with `useBackClosable`, including the one uncontrolled
  `AlertDialog` (with a Trigger). Every existing sheet and dialog picked this up with no change at
  the call site. The doctor's report (a full-screen portal) uses `useBackLayer` directly.
- **Scroll**: a new page starts at the top, and back restores where the page was left. Data loads
  a beat after mount, so the restore retries for up to 30 frames.
- The in-screen back chevrons (template picker, protocol form, History's dose edit) are gone,
  because they would duplicate the app bar's arrow. `AppHeader`'s `onBack` remains for
  onboarding, which has no app bar. `ProtocolForm` shows a chevron only when given `onCancel`,
  which only onboarding passes.
- Not included: onboarding's steps, which have their own back buttons and sit before the app
  (system back there leaves, as before). Dropdowns and pickers also aren't layers; back from
  inside a sheet closes the whole sheet.

**Verified:**
- Typecheck, 369/369 tests (new: page push/pop rules, the back stack's history handling), lint
  (known `App.tsx` error only), both builds.
- Live (`check-back`, 23 checks) on UPD at 390px and Peptides CR at 320px, no console errors:
  - the first screen has no arrow, a centred logo and no extra history entry;
  - tab → back → Home, and the entry is removed again;
  - the list's scroll position is restored after visiting the picker;
  - system back walks form → picker → list → Home;
  - a protocol opened from Home goes back to Home;
  - Settings goes back to the page it was opened from;
  - system back closes the weight sheet and the report first, staying on Progress;
  - a dose edit goes back to History;
  - saving a new protocol lands on the list, not the picker.


## Retention redesign, Part A (October 2026)

The client approved four screens in two brand skins (Home + reorder, Rewards, Refer & earn, the
calculator); the screenshots were in `docs/design/retention/` (removed 2 December 2026; still in git history) and were the visual spec. Part A is the
look and navigation for both brands with every existing feature kept. Part B (store sign-in, Your
usual + reorder, rewards, referrals, the in-app Shop) and Part C (UPD store connection) are later.
No commerce UI is built or shown: only seams, hidden behind `BRAND.features.store`.

**Design system**
- **Tokens** (`src/brand/<brand>/tokens.css`): light values in `:root`, sampled from the screenshots
  with a canvas pixel reader (hero band, page, tint, tier card, attention button, syringe fill, ink).
  New roles: `--brand-tint`, `-tier-dark`, `-attention(-dk/-fg)`, `-accent-light`, `-positive(-lt)`,
  `-on-primary(-muted/-tile)`, `-shadow-card`; mapped into `@theme` in `index.css`. `accent`, `muted`
  and `secondary` are all the soft tint now. Every body-text pairing is >= 4.5:1 in both brands.
- **Deviations from the brief's table, on purpose:** UPD's attention colour is the sampled `#C2410C`
  (the brief said `#BF4F0B`, their store's button colour; both clear 4.5:1 with white). Inactive tab
  labels use `--brand-muted` (the mock-up's `#828eac` is 3.3:1). `--destructive` is `#c81e1e` (the old
  `#dc2626` was 4.4:1 on the PCR page tint) and `--brand-warn` is a shade darker (4.3:1 before).
- **Light only.** *(Superseded: dark mode is back, see "Dark mode alongside the Part A look" below.)* `THEME_SWITCHING_ENABLED = false` in `src/lib/theme.ts` pins every stored mode to
  light (also in the pre-paint script in `index.html`, and the manifest and `theme-color`). The
  Appearance control and the app bar toggle are hidden behind the same flag; `Settings.theme` is left
  alone, so backups still carry it. The old dark palette stays, unreachable, at the bottom of each
  `tokens.css`, with a TODO for the new roles. Theme application moved to `useTheme`
  (`useSyncExternalStore`), which also removed the old `set-state-in-effect` error in `App.tsx`.
  iOS standalone uses the `default` status bar (white text on a light page was invisible).
- **Fonts: not changed.** The screenshots use other faces (UPD's looks like Outfit; PCR's we could not
  identify). Each brand keeps its self-hosted fonts; type sizes were tuned to the mock-ups' density
  instead. Open question in `HANDOVER.md`.
- **Primitives** (`src/components/ui/`): new `HeroHeader` + `HeroOverlap`, `InfoRowCard`,
  `SectionLabel`, `ChipGroup` (equal-width, wraps with the last row stretched, so a trailing Custom is
  full width), `Chip`, `Stepper`, `TierBadge`/`StatusPill`, `StatTile`, `ProgressRing`,
  `SegmentedProgressTrack` (+ `segmentedProgress`, tested). The ring, track, stepper and pills are
  built and unused until Part B. Every existing primitive was restyled (12px controls, 16px cards with
  a soft shadow, tint segmented track, white sheets). `Button` gained `fullWidth` and `attention` /
  `locked` / `tint` variants and now wraps a long label instead of widening the page.
- Found by auditing: `Button` and the dialog overlays are `forwardRef` now (React warned when Radix
  handed them a ref); the switch has a 44px hit area; calendar days are 44px tall; a selected day that
  is also today was primary-on-primary; the dialogs' "Close" label is translated.

**Navigation** (`src/lib/pages.ts`, `App.tsx`, `TabBar.tsx`)
- Tabs: Home - Track - Shop - Rewards - Tools; production shows Home - Track - Tools
  (`visibleTabs`). A page for Shop/Rewards falls back to Home with the flag off (`reachablePage`).
  The active tab shows a filled icon (drawn in `TabBar`, as lucide's are outline-only). Verified with
  3 and 5 tabs at 375 and 320, in Spanish too; the Spanish labels are "Registro" and "Utilidades"
  because "Seguimiento" and "Herramientas" truncated with 5 tabs.
- Page model: `track` carries a segment (today | protocols | history | progress) plus the old
  sub-pages; `tools` carries the tool. **Tab taps and sub-pages push; switching a segment replaces**
  (`replacePage`), so back leaves Track instead of walking through the segments. Pages opened from a
  segment (protocol form, template picker, dose edit) hide the segment control.
- **Where things moved:** old Home's dose cards, streak, summary, next-up and recent activity are
  Track > Today (`TodayView`); Home is the dashboard (`HomeScreen`). Both read `useHomeState`.
  Protocols, History (calendar) and Progress are Track segments. The calculator is Tools.
  Home keeps the get-started checklist, the backup nudge and the "How are you today?" prompt. Settings
  is the gear in the app bar (in the hero on Home); Home has no app bar, so the hero carries the back
  arrow too.
- **Deep links** (`src/lib/deepLinks.ts`): the service worker attaches `data.open` to each reminder
  (`today` for a dose, `home` for a vial) and opens `/?open=<target>` or messages an open window;
  `initialPages`/`App` map it to a page. Foreground notifications carry the same target
  (`targetForReminderTag`; `sw-notifications.js` holds a plain-JS copy). Vial-alert and protocol links
  still open that protocol's edit page under Track > Protocols.
- Tests: `pages.test.ts` (push/pop/replace, segments, sub-pages, the store-flag fallback, visible tabs),
  `backStack.test.ts` (the real wiring: Home > Track > three segments > back is Home; a sheet closes
  first; a deep link; saved-protocol skipping), `deepLinks.test.ts`.

**Home** has the hero (date over the greeting, since there is no name yet), the Next dose card
(`NextDoseCard`: the soonest due or missed dose, else the next upcoming, with Taken / Skipped through
the existing `LogButtons`, so site rotation and the late-dose sheet still apply; a link to Today; an
empty state linking to Protocols), vial alerts with the existing Reorder link, the calculator
shortcut, and `HomeCommerceSlots` (empty, rendered only when the store flag is on).

**Calculator** (`CalculatorScreen`): the approved layout with a Custom chip on every row.
- Presets (`calculatorPresets.ts`): vial mass 2/5/10/15/50 mg, diluent 1/2/3/5 mL, aliquot
  100/250/500/1000 mcg. The compound's own vial sizes are added to the vial row. **Nothing is
  preselected**, so the app still never suggests a dilution or a dose (the compound's first vial size
  is the only default, as before). IU compounds and pre-mixed solutions get no generic presets (an IU
  or mL amount means something different per product): their vial row is the compound's own sizes, and
  an IU dose is just the numeric input. A pre-mixed solution's dose presets keep the unit in use,
  because its concentration shares the mg/mcg unit (a preset used to flip "5 mg/mL" to "5 mcg/mL").
- **The diluent-product quick-fill row (BAC water 3 / 10 mL) is gone**, replaced by the presets and
  Custom; it was the one control without a direct successor. `useDiluents` is still exported.
- **Syringe barrel is now a choice** (1 mL / 0.5 mL / 0.3 mL for U-100), default the 1 mL / 100-unit
  scale of the design; before, the smallest barrel that held the draw was drawn. A draw too big for the
  chosen barrel moves up to the next (`layoutSyringe(..., minCapacityUnits)`). The scale is numbered
  0/25/50/75/100 (`labels`, separate from the ticks). The syringe type (U-100/U-50/U-40) is unchanged.
- Display only: `formatVolumeMlFixed` ("0.100") and `formatGrouped` ("2,500") in `units.ts`, tested.
  No dose maths changed. "Need more BAC water? Add" (`BacWaterCard`) renders nothing until Part B.

**Other screens:** Protocols, History and Progress lost their own big titles (now screen-reader
headings) since Track names them; section headings are `SectionLabel`; one `Chip` replaces five
hand-rolled pills; inputs, pickers and icon tiles are rounded squares; Settings hides Appearance (and,
on UPD, drops the empty preferences card), uses a WhatsApp teal that passes contrast and has 44px
links; Onboarding's install step reuses `InstallInstructions`, which fixed two keys it referenced that
never existed (`settings.install.iosInstructions` / `genericInstructions`); "How it works" now
describes Home, Track and Tools (the old copy described five tabs). The doctor report only picked up
tokens (and a white print background); it prints dark on white.

**Store seams:** `features: { store: boolean }` and `heroLogo` in `BrandConfig`; `src/brand/index.ts`
sets `features.store` from `VITE_STORE_ENABLED === 'true'` (brands.ts is also read in Node, where
`import.meta.env` does not exist); `.env.example` documents it. `src/lib/store/` is types only: the
`StoreAdapter` sketch.

**Deliberately left alone:** `db.ts` and every table, the backup format and validation, schedule,
titration, vial and reconstitution maths; the Phase 2 body-map design (only enlarged: its upper abdomen
zones are 38 x 42 px, under 44, because four zones share a small torso); the calendar's seven day cells
are 44 px tall but 37-44 wide (seven columns cannot all be 44 wide at 320 px); unrelated unused
translation keys.

**Verified:**
- Typecheck, 424/424 tests (was 369), lint (clean: the old `App.tsx` error is gone), i18n parity 623/623
  with no missing keys, and `build:pcr` and `build:upd`. A production build was served and taken
  through real onboarding: 3 tabs, light, no console errors.
- A dependency-free headless-Chrome harness (CDP over Node's WebSocket; kept outside the repo) drove
  both brands at 375, 320 and the screenshots' 338 px: onboarding, Home, every Track segment, Tools,
  Settings and every sheet and sub-page, auditing each for horizontal overflow, touch targets,
  contrast and unnamed controls, and Spanish for English leaks. Home, Tools, the tab bar and the hero
  were compared side by side with the approved screens. Calculator paths checked live: presets,
  Custom, an IU compound, a blend, a pre-mixed solution, syringe type and barrel, the titration
  Recalculate hand-off, saving to a protocol, and Start a vial with this mix.
- Zero console errors in every pass; no horizontal scroll; body-text contrast >= 4.5:1.
- Fixed on the way: a Spanish button label forced a 320 px page wider (buttons wrap now); the report's
  back button shrank to 24 px; hard-coded "Calendar / Hour / Minute" labels are translated.
## Search engines and link previews (October 2026)

The two live sites (`app.usapeptidedepot.com`, `app.peptidescostarica.net`) had just had their
title and description reworked (164a1cd). Everything else was missing:
- `/robots.txt` and `/sitemap.xml` returned 404;
- there was no canonical link, no share tags and no structured data;
- the body was an empty `<div id="root">`, so crawlers that don't run JavaScript read nothing;
- after rendering, Google saw onboarding's first screen: "Welcome to …" (or a language picker)
  and a button;
- neither store's homepage links to its app.

Done on the branch `seo`, off `main` (what's live), not `staging`. The developer chose to let
visible text change: a loading splash, and a description on the first setup screen.

- **Brand data** (`brands.ts`): `headline` (the "what it is" half of the title, now composed as
  `${headline} | ${store.name}`), `siteUrl` (the production address, fixed so the netlify.app
  address and deploy previews never compete with it), and `store` (name and URL, now also the
  source for the contact card's website link).
- **`src/brand/seo.ts`** (pure, tested): robots.txt, sitemap.xml (one URL, `lastmod` = build
  date), JSON-LD, the Open Graph locale, and HTML escaping.
  - robots.txt allows everything but `/api/` (the Netlify functions) and names the sitemap.
  - The JSON-LD is an `@graph` of the store as `Organization`, the site as `WebSite` and the app
    as `WebApplication` (free, any OS, both languages on PCR), linked by `publisher`. There are no
    ratings or offers because there are none to state.
- **vite.config.ts**:
  - `brandHtml` fills the new placeholders, HTML-escaped (the titles contain "&"). JSON-LD is
    inserted raw, made script-safe by `seo.ts`.
  - `seoFiles` emits robots.txt and sitemap.xml and serves them in dev.
  - `isIndexable()` reads Netlify's `CONTEXT`. Anything other than `production` (a deploy preview
    or branch deploy) gets `<meta name="robots" content="noindex">` and a robots.txt with no
    sitemap and no block, because a block would hide the noindex from crawlers. A local build has
    no `CONTEXT` and is treated as production.
- **index.html head**: canonical, `og:*` (`site_name` = store, locale `en_US`/`es_CR`, a 1200×630
  image), `twitter:card` `summary_large_image`, and the JSON-LD.
- **Share image** (`public/<brand>/og-image.jpg`, 54 KB and 71 KB):
  - Rendered with headless Chrome from an HTML composition: the brand's hero gradient, its logo,
    the headline in its display font, a one-line tagline and the app's address.
  - The tagline only names what's on `main` (schedules, reminders, mixing math), not the
    Progress tab, which is still on `staging`.
  - It's a JPEG at the site root, so the service worker's precache (png/svg under `brand/` and
    `globPatterns`) doesn't download it to every phone.
  - To change it: rebuild an HTML page the same way and screenshot it at 1200×630, DPR 1.
- **Splash**: `#root` now holds a static `<main>` (logo, `<h1>` headline, the description), so the
  HTML alone carries real text. React replaces it on start with `BootSplash` (identical markup)
  while settings load, which used to be a blank div, so the hand-over shows one steady splash
  instead of splash → blank → app. Both copies are in the default language (Spanish on PCR).
- **Onboarding**: the first screen (the welcome on UPD, the language picker on PCR) now has
  `onboarding.welcome.body` under its title. That's what Google indexes after rendering.

**Verified:**
- Typecheck, 192/192 tests (new: `seo.test.ts`, 7), lint (the known `App.tsx` error only, also
  present on `main` without this change), i18n 286/286, both builds.
- The build output has robots.txt, the sitemap and the head tags; `og-image.jpg` is absent from
  `sw.js`. A `CONTEXT=deploy-preview` build gets noindex and a sitemap-less robots.txt.
- Live (`check-seo`) on UPD at 390px and PCR in Spanish at 320px:
  - with JavaScript off: one visible, styled `<h1>` with the headline;
  - with a Googlebot user agent: the first screen shows the welcome/language title plus the
    description, one `<h1>`, the canonical, share image and parseable JSON-LD, and no noindex;
  - `/robots.txt`, `/sitemap.xml` and `/og-image.jpg` return 200;
  - a returning user lands on Home with no splash text left behind;
  - no console errors.

**Favicon in Google results (follow-up).** Once the site was indexed, results showed Google's
plain globe instead of the logo. Google's favicon service had nothing stored for either app
subdomain (`google.com/s2/favicons?domain=…` returned 404), though it had icons for both store
domains. Google uses one icon per host, and it must be square and a multiple of 48px. The head
listed a 32×32 icon first, the 192 second (which does qualify), and an Apple icon at 180×180,
while `/favicon.ico` returned 404. Changes:
- a `brand/favicon-96.png`, listed first;
- a real `/favicon.ico` with 16, 32 and 48px PNG frames;
- the 192px icon kept;
- `favicon-32.png` removed (the .ico covers the browser tab).

Both new files were made from `icon-512.png` (Chrome's `createImageBitmap` with high-quality
resampling; the .ico is the PNGs wrapped in an ICO header). Checked in the browser: every
declared icon returns 200 at its stated size, and the .ico decodes. Google only refreshes
favicons when it recrawls, so the logo shows up later, not on deploy; "Request indexing" in
Search Console speeds that up.

**Not code:** the two biggest levers are the client's. They're in HANDOVER: link to each app from
its store's site, and add the app to Search Console and Bing Webmaster Tools, then submit the
sitemap.
## Client requests, October 2026: four items, on `main` (not the redesign)

The client asked for four things to go live. Some existed on `staging` (Phase 2), which also
carries the unreleased Part A redesign, so this is a separate branch off `main`
(`release/client-requests-oct-2026`) with only these four, each its own commit(s).

1. **Back to Home after saving a mix to a new protocol.** The flow is: save the protocol, "Reconstitute
   now", save the mix to the protocol. `CalculatorScreen` takes an optional `onSavedToProtocol`; `App`
   passes it (`goToTab('home')`) only when the calculator was opened from that offer
   (`calculatorProtocolId` set). Opening the calculator directly, or saving a mix to an existing
   protocol from there, stays put. That scope is a judgement call; to redirect every save, pass the
   callback unconditionally.
2. **Custom compounds ("add a peptide that isn't in the list").** Ported from Phase 2's batch 1
   (7f5ea94), without its vials/alerts/adherence parts.
   - Stored in the existing Dexie `compounds` table (`isCustom: true`, id `custom-<uuid>`), so no schema
     bump. `src/lib/customCompounds.ts` mirrors them into the in-memory registry in `content/compounds.ts`
     (`startCustomCompoundSync`, called from `main.tsx`); `App` waits for the first load so a saved
     protocol never renders before its compound exists.
   - "Add your own compound" is the footer of the compound list in the calculator and the protocol form
     (`Combobox` `footerAction`); Settings → Your compounds lists, edits and deletes. A compound used by a
     protocol or a logged dose can't be deleted.
   - The calculator has no size chips for a custom compound, so it shows a number field for the vial size.
   - **Backups are now format v2**: an optional `customCompounds` list. v1 files still import; a Phase 2
     v2 file imports too (its vials and templates are ignored on `main`). Ids must start `custom-`, so a
     file can't overwrite a catalogue entry.
3. **3 mL syringe.** *(Changed the same week: it first shipped as a fourth syringe type; it is now a barrel
   size. See "Syringe sizes" below.)*
4. **Several doses a day.** Already worked (a protocol gives one dose per reminder time). The form now says
   so ("Dose times", "Add another dose"), suggests a free time instead of repeating 08:00, caps at 12 (the
   backup limit), refuses the same time twice, saves times earliest first (`src/lib/doseTimes.ts`), and the
   card shows "3 doses/day".

**Merging this into `staging` later.** Expect conflicts in `backupValidation.ts`/`backup.ts` (both bump to
v2; staging's also carries vials/templates), `customCompounds.ts` (staging's is the fuller one), and the
compound/protocol screens. Keep staging's versions of the overlapping files and re-apply: the `'3mL'`
entry (staging's `BARRELS: Record<SyringeType, …>` in `syringe.ts` needs a '3mL' key or it won't
compile), `doseTimes.ts`, and `onSavedToProtocol`.

**Verified:** typecheck, 212 tests, lint (only the known `App.tsx` error), i18n parity, both builds;
in a headless browser on UPD (375px) and PCR in Spanish (320px): the full new-protocol flow with three
doses/day ends on Home with "0 of 3 doses logged", a 3 mL calculation, a custom compound created,
persisted over a reload, calculated with and listed in Settings, no console errors.
## October release merged into staging (after Part A)

`origin/main` (the four client requests, PR #2, plus the SEO work) was merged into `staging`. Where
staging already had the fuller Phase 2 version, staging's won, and only what `main` added was re-applied:
- **Kept staging's:** custom compounds (sheet, registry, `Combobox` footer), backup v2 (with vials and
  templates), `App.tsx` (page history), the restyled calculator and protocol form, HANDOVER's scope text.
- **Re-applied on top:**
  - the `'3mL'` syringe in backup validation and `syringe.ts`: one 3 mL barrel of thirty 0.1 mL marks, numbered
    0 to 3 in mL on the graphic. In the calculator's result panel it leads with the volume ("DRAW TO 0.4 mL",
    "4 marks of 0.1 mL on a 3 mL syringe"), the barrel-size row is hidden (there is one), and the protocol
    card's mix summary reads in mL;
  - dose times (`doseTimes.ts`): free-time suggestion, no duplicates, cap of 12, earliest first, "3 doses/day";
  - the return to Home: `CalculatorScreen` takes `onSavedToProtocol`, and `App` passes it only when the
    calculator was opened from "Reconstitute now" (`page.protocolId`), going to Home and dropping the pages
    above it so back doesn't re-enter the flow.
- **Not carried over:** `main`'s number field for a custom compound's vial size. Staging's calculator has a
  Custom option on the vial row, which covers it.
- SEO: `brands.ts` has both staging's `features`/`heroLogo` and main's `siteUrl`/`store`; `vite.config.ts` has
  both the catalogue API plugin and the robots/sitemap/noindex ones.

Verified on the merged tree: typecheck, 443 tests, lint, i18n parity, both builds; in a headless browser the
3-doses-a-day protocol, "Reconstitute now", save the mix → Home (UPD at 375, PCR in Spanish at 320), and a 3 mL
calculation, with no console errors.
## Polish: the body map's tap areas

The site picker's tap areas were sized in SVG units, so on a phone they were smaller than 44px in one
direction: the deltoids and arms 35px wide at 375px (29px at 320px), the abdomen zones 38-40px. They are now
cut from the space the sites don't use (the front's abdomen takes the band from the shoulder line to the hip,
the deltoid the band above it, the back's arm and glute the bands beside and below), and the svg is
`overflow-visible` so a few can reach past the figure's box. Measured in the picker: at least 44x46px at 320px
and 54x55px at 375px, no two overlapping, no sideways scroll, the drawn zones unchanged.

**Not changed: the calendar days at 320px.** They are a uniform 37.4px wide there (48px tall): seven columns in
a 288px card, and even with no padding at all they could only reach about 41px. They are 45.3px at 375px.
`ui/calendar.tsx` already says so.
## Dark mode alongside the Part A look

The developer decided to keep both modes, so Part A's light-only pin was undone.

- **Switch on:** `THEME_SWITCHING_ENABLED = true` (and `SWITCHING = true` in `index.html`'s pre-paint script). The
  Appearance control (Light / Dark / System) and the app bar's quick toggle are back; `System` is the default and
  follows the device live. `Settings.theme` was never touched, so existing choices and backups carry over.
- **Palettes:** each brand's dark block in `tokens.css` now gives every role a dark value: `--brand-tint`,
  `--brand-tier-dark`, `--brand-positive*`, `--brand-shadow-card`, `--brand-hero`, the severity chart colours, and a
  stronger card border for PCR. Attention, accent-light and on-primary stay as in light (a white-on-rust button and
  mint/sky on the hero band work on both). Checked with a script (`dark-contrast.mjs` in the session scratchpad,
  not in the repo): every text pairing is at least 4.5:1 on the page, card and tint, chart colours at least 3:1. The
  amber `--brand-warn` was lightened in dark (#efa86c) because 4.18:1 on the accent card failed the audit.
- **Hero surfaces:** in dark, `--brand-primary` is the light button/link colour, so a hero band can't be `bg-primary`.
  A new `--color-hero` (`bg-hero`) is used for the three of them (`HeroHeader`, Today's summary, the calculator
  result) and stays the brand's deep colour in both modes, so the ivory/white text on it is unchanged.
- **Not themed:** the manifest's `background_color`/`theme_color` (one value, so the light page background), and the
  doctor's report, which prints light on purpose.

**Verified:** typecheck, 443 tests (theme tests now expect switching on), lint, builds. In a headless browser, dark at
UPD 375 and 320 and PCR (Spanish) 375 and 320, across Home, Today, Protocols, History, Progress, Tools and Settings,
plus the calculator with a result and the body-map sheet: no low-contrast text, no horizontal scroll, no
sub-44px targets, no untranslated strings, no console errors. Light re-checked at UPD 375 and PCR 320 (unchanged).
`System` resolves to dark or light with the device and follows it while the app is open.
## Syringe sizes: 3 mL is a barrel size, not a syringe type (October 2026)

The 3 mL syringe first shipped as a fourth `SyringeType` (0.1 mL marks, read in mL). That was the wrong
shape: a syringe type says what a *unit* is (U-100, U-50, U-40), and a 3 mL syringe is just a bigger barrel of
one of those. It is now a **size** you pick under the type.

- **Model:** `SyringeType` is back to U-100 / U-50 / U-40. New `SyringeSizeMl = 0.3 | 0.5 | 1 | 3` and
  `syringeCapacityUnits(type, size)` in `units.ts`: a 3 mL holds 300 units of U-100, 150 of U-50, 120 of
  U-40, and a 0.3 mL U-100 holds 30. The barrels follow how they are sold (`SYRINGE_SIZES_BY_TYPE`): U-100 has
  0.3 / 0.5 / 1 / 3, U-50 and U-40 have 0.5 / 1 / 3 (no 0.3 mL in those scales, as on staging). Changing the type
  to one that doesn't come in the chosen size falls back to 1 mL (`syringeSizeFor`). The size never changes
  what a unit is, so the draw maths and its rounding are untouched. 5 and 10 mL are left out on purpose: they
  are for drawing water or big volumes, not the dose this calculator works out; add them to the table if asked.
- **Calculator:** a "Syringe size (mL)" row (the sizes above, as plain numbers so they fit a 320px phone) under the type. The result gets an "On a 3 mL syringe:
  40 of 300 units" row, and a warning when the draw is more than the barrel holds (for a 1 mL as well, which
  had no such warning before). The choice is remembered in `Settings.syringeSizeMl`, and the card on a
  protocol says "· 3 mL syringe" when a saved mix used one (`SavedReconstitution.syringeSizeMl`; absent = 1 mL).
  Both fields are optional, so there is no Dexie version bump.
- **A bug fixed on the way:** the calculator never restored the saved syringe choice. Its own settings query is
  empty on the first render, so the initial state always won, and a saved U-50 opened as U-100. The saved type
  and size are now read once, when settings arrive.
- **Data that already used the old type** (a few days on `main`): `migrateLegacySyringeData` in `migrations.ts`
  runs on every open and rewrites settings and saved mixes as a 3 mL U-100, turning marks of 0.1 mL into
  U-100 units (4 marks → 40 units, the same 0.4 mL). Backups made in that window import the same way
  (`syringeLegacy.ts`, shared by both). The helpers are pure and tested; the migration itself was checked in the
  browser by writing old-shaped rows and reloading.
- **Merging into `staging`:** staging has the 3 mL *type* (a 3 mL barrel in `syringe.ts`, a 3 mL branch in the
  result panel, the `'3mL'` validation). Replace those with sizes: staging already has the barrel row
  (1 / 0.5 / 0.3 mL, 0.3 for U-100 only), and `main` now offers the same set, so 3 mL is one more barrel per
  type (300 / 150 / 120 units), not a type.

**Verified:** typecheck, 220 tests, lint (only the known `App.tsx` error), both builds. In a headless browser on
UPD (375px) and PCR in Spanish (320px): the migration of old-shaped settings and a saved mix, the size row and
capacity line, the overflow warning (a 1.6 mL draw warns on 1 mL and not on 3 mL), the choice surviving a
reload, the protocol card, no untranslated strings, no console errors.

## Syringe sizes merged into staging

`main`'s syringe sizes (PR #3) replaced staging's short-lived 3 mL type. Staging already had a barrel row and a
to-scale syringe graphic, so 3 mL became one more barrel per type in `syringe.ts` (300 units of U-100 marked every
10, 150 of U-50 every 5, 120 of U-40 every 4, numbered every 1 mL), and the barrel row is now driven by `main`'s
saved size (`Settings.syringeSizeMl`, sizes from `SYRINGE_SIZES_BY_TYPE`), so the choice is remembered and 1 mL is
the default instead of "the biggest". The calculator's result panel lost its 3 mL-in-mL branch; the protocol card
draws a saved mix on the barrel it was worked out for and says "· 3 mL syringe" when it isn't 1 mL. `main`'s
migration and legacy backup reading came over unchanged. Checked: 455 tests, lint, parity; in the browser on UPD
375 and PCR Spanish 320, the legacy migration, the barrel row per type, the 3 mL graphic, the fallback to 1 mL
and the size surviving a reload.

## Part B, phase B0 (October 2026)

What was agreed with the developer: the stores keep accounts, points, credit and referral records (Option A;
the app shows them and we write the API spec their developers build), guest checkout comes before accounts,
and B0 is shippable to the live sites on its own while the rest continues on `staging`. Live builds have the
store flag off, so of B0 a customer only sees the theme toggle on Home and the "order by" dates.

- **Theme toggle on Home's top bar**, beside the bell and Settings (`HeroHeader` `onToggleTheme`), as every
  other page has in its app bar. With the back arrow and four buttons on a 320px phone the logo shrinks
  (UPD's wordmark to about 80px) instead of pushing the row off screen.
- **Shipping time:** `shippingDays: 3` for both brands (the client said 2–3 days), so low-vial alerts now show
  the last day to order.
- **Catalogue with shop fields:** `/api/catalogue` products gain optional `id`, `price` / `regularPrice` (with
  their currency: PCR's WooCommerce feed is in colones, UPD's in dollars; display only), image links, a plain-text
  description (`descriptionEn`/`Es` where UPD gives them), `stock` and `coaUrl`. Still public feeds only: **B0
  needs no keys.** PCR's partner API (USD prices, Spanish descriptions, the product ids its order endpoint needs)
  comes in with checkout. Until then PCR's product text and category names are the store's own English.
- **Shop, browse only**, behind `VITE_STORE_ENABLED`: grid with image, price, "was" price, stock; the store's
  categories as chips; accent-insensitive search; a product sheet with description, COA and a button to the
  product on the store (WhatsApp when there's no page). `src/lib/shop/catalogue.ts` is the data side, tested.
- **Signing helpers** (`netlify/lib/signing.ts`, unused until checkout): PCR's partner HMAC and the ChargX
  webhook check as UPD documents it (`timestamp.body`, `v1=` hex, five-minute replay window, constant-time),
  plus an environment reader that never prints a value. Tests use made-up secrets. Whether PCR's webhooks use the
  same scheme is to be confirmed against a real sandbox event.
- **Rules as data** (`src/lib/store/rules.ts`): $50 = 1 point, 1 point = $1; referrals per the head of growth's
  spreadsheet ($20, +$25 at 5, +$75 at 10, Lab tier for 12 months at 25, no friend discount, affiliate wins).
  The helpers reproduce the spreadsheet's payout table. **Unconfirmed:** tier thresholds (placeholders $2,500 /
  $7,500 of spend a year, since point thresholds no longer make sense at $50 a point) and the friend's minimum
  first order ($100 in the sheet, $75 in the client's summary).
- **Keys:** the store API documents carry live keys. None is in the repo, and none should be: live and sandbox
  keys go into Netlify's environment variables, entered by whoever holds them.

**Also merged first:** `main`'s syringe sizes into `staging` (see "Syringe sizes merged into staging").

**Verified:** typecheck, 484 tests, lint, i18n parity, both builds (the store flag compiles to `false`). In a
headless browser with the flag on: UPD at 375 (light) and 320 (dark), PCR in Spanish at 320 — products, images,
categories, search, the sheet and its store link, no horizontal scroll, no small targets, no low contrast, no
console errors. The Home toggle on both brands at 320, with and without the back arrow.

**Next (B1, guest checkout), waiting on the client:** whether test orders and leads hit their real CRM and
staff; how a UPD card payment is tied to an order (ask for a `paymentUrl` like PCR's); order status (paid,
delivered, refunded); the webhook setup on both sides; PCR's display currency.

## Part B, phase B1: guest checkout (October 2026, on `staging`)

Cart, customer details, order with the store, payment on the store's own page, "paid" when ChargX says so.
No accounts yet: both stores' customers check out as guests today. Behind `VITE_STORE_ENABLED` like the rest
of the Shop, and **off on every site unless its runtime environment turns it on** (below).

**Read from the API docs, not asked of the client:** orders and leads on both stores are live (staff alerts,
emails, CRM), with no test mode; PCR holds a card order's notifications until it's paid; the only payment
event either names is `payment.succeeded`, and neither has an order-status endpoint; PCR charges in USD.
**Working assumption (agreed with the developer):** UPD's order API will return a `paymentUrl` like PCR's.
Its doc shows none today, and ChargX's own checkout has no field to tie a payment to a UPD order, so the app
never charges through ChargX directly. Until UPD adds the link, a UPD card order says the store will contact
the customer to take payment.

- **Server** (`netlify/lib/checkout.ts`, function `/api/orders`): validates the cart and details per store
  (PCR: international phone, free-text address, card or WhatsApp; UPD: US state and ZIP, card only; both: the
  research-use confirmation, 1–50 lines of 1–100), builds each store's documented order (PCR signed over the
  exact body; no prices ever sent), and reads the answer into placed / refused (the store's message, shown as
  it is, as PCR asks) / **unconfirmed**. A timeout or an unclear answer is "unconfirmed", never "failed": the
  order may exist, so the app offers no retry and points to the store instead. Payment links are kept only on
  the store's own hosts or ChargX's. Same-origin requests only; Netlify rate limit of 5 a minute per visitor.
  Logs name the order number and outcome, never a key, a body or a customer's details.
- **The safety switches** (`checkoutSettings`, runtime environment only, see `.env.example`):
  `STORE_CHECKOUT=sandbox` is the only value accepted (there is no live mode in the code; adding one is a
  deliberate change); PCR needs its **sandbox** partner key, and a `pk_live_` key is refused; UPD, whose order
  API has no sandbox at all, also needs `UPD_LIVE_ORDERS_OK=true`, to be set only once the store agrees how
  test orders are handled.
- **Catalogue:** with PCR's sandbox key set, products come from the partner API (ids the order API takes, USD,
  descriptions in both languages). The partner endpoint answered 404 on 27 October, so the parser follows the
  documented shape and falls back to the public feed, browse-only, if the API fails. Products carry an
  `orderRef` (PCR's partner id, UPD's slug) only from sources the store takes orders against, and the response
  says `checkout: true` only when the site can take orders, so the app never shows a cart it can't send.
- **Payments** (`netlify/lib/payments.ts`): `/api/chargx-webhook` verifies the signature (`CHARGX_WEBHOOK_SECRET`)
  and records `payment.succeeded` against the order number, found by its prefix (`PTR-` / `USP-`) wherever
  it sits in the event, since neither doc shows the payload. SKU fields are never read (UPD's SKUs also
  start `USP-`). An event without one logs its field names, not values, so the first real sandbox event shows
  the shape. `/api/order-status?order=` answers `{ paid }` and nothing else.
- **App:** `src/lib/shop/cart.ts` (references and quantities in localStorage; prices always from today's
  catalogue), `src/lib/shop/checkout.ts`, `useOrderPaid` (polls every 5 s while visible, for up to 30
  minutes), `CheckoutSheet` (cart → details → result) and the Shop's cart bar, add-to-cart in the product
  sheet, and the last order's card for a day. "Pay now" opens the store's page from the customer's own tap.
  No receipt or confirmation is ever sent from the app: both stores send their own.
- **Local testing:** `STORE_CHECKOUT_MOCK=1` with `VITE_STORE_ENABLED=true` on `npm run dev:pcr` / `dev:upd`
  serves `/api/orders` and `/api/order-status` from a pretend store (`netlify/lib/mockStore.ts`) that never
  touches a network. Orders count as paid after 8 seconds, and a customer named "Refuse" is refused.

**Verified:** typecheck, 520 tests (the server tests use a fake store; nothing in them reaches a network),
lint, i18n parity, both builds (store flag `false`, no mock code in the bundle). Against the mock store in a
headless browser: UPD at 375 (light) and PCR in Spanish at 320 (dark) through cart, validation, order,
"Pay now" (not followed), paid, and the last-order card; the store's refusal message. No horizontal scroll,
small targets, low contrast or console errors.

**Before the first real sandbox order (`staging` deploy):** the client agrees how test orders are handled
(they reach real staff); the keys go into the staging site's environment; the webhook URL goes to PCR, and
for UPD a webhook is created in its sandbox ChargX store (dashboard access needed); UPD adds `paymentUrl`.
Then check against real responses: the partner product list's envelope, UPD's error shape, the webhook payload
and its order reference, and whether PCR's webhook signature matches UPD's documented scheme.

### Fixes after first use of B1 (October 2026)

- **Reorder sent UPD users to Peptides CR.** The store catalogue's once-an-hour throttle was one timestamp per
  address, not per brand, so where one address served both builds (local dev, a shared staging domain) a PCR
  sync blocked UPD's and its links stayed. The timestamp now carries the brand (`upd:<time>`; an old bare number
  counts as no sync), and when the last sync was the other brand's, store compounds the new catalogue no longer
  lists keep their ids but lose their links. A site serving one brand is unaffected.
- **Shop on desktop:** the page is capped at `max-w-6xl` and centred, and the grid goes 2 → 3 → 4 → 5 columns
  (cards about 215px wide at 1280px instead of two huge ones).
- **Shop categories:** the sideways chip row is now a dropdown with product counts, beside the search on wider
  screens. The store's category names are long (up to 50 characters) and a side scroll hid most of them.

- **Reorder button on phones:** the solid dark button took about a third of the alert's row and stretched to
  its height, squeezing the message onto two lines. It is now an outlined 44px icon button on phones (its
  aria-label still names the product) and keeps the word "Reorder" from `sm` up.

### Your usual and one-tap Reorder on Home (November 2026, on `staging`)

From the client's approved Home screen: a **Your usual** card (the last order's products, a stepper on each, "Reorder ·
$total") whose button opens a **Confirm reorder** sheet (lines, estimated total, Ship to, Arrives, then the button), then
"Placing your order…" and the order result. Same checkout sheet as the Shop, with a second way in (`variant="reorder"`).

- **No account needed:** the phone remembers the last order's references and quantities (`PlacedOrder.lines`, from the
  order onward; older saved orders have none, so no card until the next order) and the customer's details
  (`shop-customer-v1`, never the research-use confirmation). A first order still goes through the details form.
- **The Shop's cart is never touched** by a reorder: the sheet takes its cart as a prop (`CartSource`; the Shop passes its
  own, Home passes a local one). Quantities on the card apply to that reorder only.
- **Arrives** is today plus `shippingDays` (3), shown as "By <date>"; without `shippingDays` the tile shows the payment method.
- **The research-use confirmation is asked again on every order**, as a checkbox on the confirm sheet. The design has none;
  both stores' order APIs require it, and it isn't something to tick for the customer. "Forget my saved details" clears the rest.
- **Left out of the design for now:** the "Free BAC water + earns N pts" chip, the bundle-discount and free-shipping lines, the
  Apple Pay button and the points animation: none has data behind it (points and credit wait for the stores' accounts; the
  stores price the order, so the estimate is shelf prices and the sheet says so). Payment is still the store's own page.
- Also fixed: the Shop's product sheet kept the previous quantity after "Add to cart" (the next product opened at 2).
- **Checked:** typecheck, lint, 526 tests, i18n parity (742 keys), both production builds (flag off, no mock code). Against the
  mock store: UPD at 375 (light) and PCR in Spanish at 320 (dark): first order, card appears on Home, stepper, confirm sheet,
  untick refusal, order, Shop cart untouched, Forget details. No overflow, untranslated text or console errors.

### Every screen against the approved designs (November 2026, on `staging`)

Compared with the client's four boards (Home, Rewards, Refer & earn, Calculator: the artifact's source files and the
approved screenshots in `docs/design/retention/`, both brands) at the design's 390x844, then at 320, light and dark.
The artifact itself can't be played in an automated browser (claude.ai puts a bot check in front of it), so the
comparison is against its source and the screenshots.

- **Home** now matches: no Next dose card (doses live in Track > Today, and the bell lists what is due, as the proposal
  has it), the points ring card straddling the hero, Your usual with its "Free BAC water + earns N pts" chip, the credit
  banner, then the calculator shortcut; the hero greets by name. `HeroHeader` gained `overlap` (less padding when nothing
  straddles the band, which is what Home is without an account). This changes the live Home when it ships: with the store
  features off it now has no overlapping card at all.
- **Rewards** (hero with the track, Redeem, Tier perks) and **Refer & earn** (credit card, ladder, invite link, share,
  activity) are built. **Calculator** gained "Need more BAC water? Add" (finds the store's BAC water, adds it to the
  Shop's cart). **Reorder** ends in the design's "Order placed" screen (check, number, arrives-by date, Done).
- **They draw a `StoreAccount`** (`src/lib/store/account.ts`), which nobody supplies yet: the stores have no customer
  accounts. For real customers every account-dependent piece is simply absent (Rewards and Refer say so). A SAMPLE
  account with the designs' numbers (940 points, $45 credit, 3 referrals) is there for review builds only:
  `VITE_STORE_DEMO=true` with the store features on (since replaced by the staging test sign-in, below). It is not in the production bundle (checked).
- **Known differences from the designs:** the 44px stepper buttons (the design's are 34px; 44 is the touch-target floor);
  the Rewards locked state is quieter through colour rather than 60% opacity (opacity fails text contrast); the "next
  rung" on Refer uses the app's soft amber, not the red/orange of the design; the UPD logo in the designs carries a
  "LIMITLESS POTENTIAL" tagline our logo file doesn't (needs the client's file); the design's "bundle discount",
  "shipping" and points-animation lines wait on the stores' rules and accounts.
- **Numbers on screen are the sample's, not the rules'.** The designs' scale (1 point per $1, 50 points = $1, tiers at
  1,500 and 5,000) differs from the client's later answers and `rules.ts`; which wins is still the client's to confirm.

### Notifications: one shape, grouped and filterable (November 2026, on `staging`)

The bell's panel used to stack five different cards (an outlined enable-notifications card, an amber backup banner, amber
vial pills with a cart button, a tinted dose-change row, and large red-bordered dose cards) in one long scroll with the
due and missed doses at the bottom.

- **`NoticeRow`** (`src/components/ui/notice-row.tsx`) is now the one shape: an icon tile coloured by tone (amber `warn`,
  calm `info`, `due`, red `missed`), an optional status line, a title, a muted line, then a chevron when it opens something,
  a separate trailing action (Reorder) and room underneath for buttons (Taken / Skipped, Enable). Vial alerts, dose changes
  and the backup nudge (new `BackupNudge`) use it, so Home, Today and the panel match. Today's and History's big dose cards
  (`DueCard`) are unchanged.
- **The panel is a bottom sheet** (like the app's other lists, closes on back) with a summary ("8 things need your
  attention"), filter chips with counts (All / Doses / Vials / Dose changes / Reminders; shown when there is more than one
  kind), sections in order of urgency (doses first), and a "Notification settings" link. A filter whose group empties
  (a dose was just logged) falls back to All; closing resets it.
- Checked at 390 and 320, light and dark, English and Spanish: no overflow, small targets or contrast problems.

- **Vials are off Home** (November 2026): Home no longer lists vial alerts. They live in Track > Today and on each protocol's
  vial strip, and in the bell's panel (the badge counts them). Reminders outside the app: low and empty alerts fire a system
  notification once each time they are newly raised, while the app is open (`notifyVialAlerts`); a vial's discard-by and
  label-expiry dates are pushed at 09:00 (3 days ahead and on the day) even when the app is closed. A closed-app "running
  low" push does not exist: it depends on doses being logged, which the server never sees.

## Store connection, ready for sandbox testing on staging (November 2026, on `staging`)

Built so the developer can place test orders on the staging sites; store-side pieces that don't exist yet are stood
in by a staging-only test account. Decisions were the developer's (plan: rules from the Referral Model; points from
the client's answer; Bench and Lab only; one balance applied at checkout; payment inside the app where allowed;
Peptides CR prices in dollars with colones under; test sign-in until the stores have accounts).

**What the specs and the stores' own sites showed (checked, not assumed):**
- Both specs have a sandbox for **card payments only**. Neither documents a test mode for orders; UPD's says the
  moment an order is created its emails fire and staff are notified. Whether PCR's sandbox partner key reaches real
  staff is unknown (asked).
- UPD's order reply shows no payment link, and none is needed: its spec says to take the card through ChargX with
  the sandbox keys. UPD's own website places the order (`POST /api/orders`, reply `data.order` + `data.payment.token`)
  then calls `/api/checkout/card` for a `paymentUrl` (read from its public checkout code). Which of the two the live
  app should use is a question for UPD; sandbox uses the spec's direct ChargX path.
- ChargX (docs.chargx.io): `POST /v1/payment-request` with the publishable key returns `checkout_url`; the form takes
  `external_order_id` and billing details as query parameters, and the webhook carries
  `data.object.external_order_id`. Webhooks are created in the dashboard only; the secret is shown once. No API for
  taking a card on our own page, so cards are always typed on ChargX's form.
- ChargX's form sends no anti-framing header, so it can be shown inside the app. **Peptides CR's `pay-card` page sends
  `X-Frame-Options: SAMEORIGIN`**, set by PCR's own server, so it opens full-screen unless PCR allows our address or
  the page forwards to ChargX's form (the server checks where it forwards).
- **Peptides CR's documented product list (`/api/partner/products`) answers 404, with or without the sandbox key, and
  its old WooCommerce feed now answers 403** (PCR rebuilt its site on Next.js). So PCR has no product source we may
  use: its Shop can't take orders, and the live app's PCR catalogue sync (compound list, Reorder links) no longer
  refreshes either; it keeps what it had and doesn't fail. Asked of PCR.
- Remote `main` has had the clean `eslint.config.js` since PR #5 (3 November).

**Built:**
- Rules (`src/lib/store/rules.ts`): $20 per referral (friend's first order at least $100, paid and delivered), +$25 at
  5, +$75 at 10, Lab at 25 (10% off and free delivery for 12 months), no friend discount, one reward per order;
  points $50 = 1, worth $1. Tiers: Bench and Lab (`types.ts`). `loyaltyView.ts` works out the screens' numbers.
- Account (`account.ts`): points, credit, Lab until a date, referrals. A **test sign-in** (`VITE_STORE_TEST_SIGNIN=true`;
  vite.config.ts forces it off when `CONTEXT=production`, checked in builds) with a sample account whose balance lives
  on the device so it can be spent. Settings has an account row; Rewards and Refer offer the sign-in when signed out.
- Home's points card (referrals to Lab around the points), credit banner (next bonus), Rewards (Available to spend /
  Tier perks), Refer (the model's ladder at 1, 5, 10, 25), Your usual's "Earns N points". The mock-ups' redeem menu,
  Institute and "Free BAC water" are gone.
- Checkout: "Use my points and credit" (all or part, credit first then points); sent as a discount under assumed field
  names (`DISCOUNT_FIELD`: `discount_usd` for PCR, `discountUsd` for UPD) until the stores document theirs; the store's
  returned total is what's shown. Consent boxes (PCR: WhatsApp offers, posted signed to its customers API only when
  ticked; UPD: `smsConsent` / `callConsent`), never remembered.
- UPD: both reply shapes read; both ZIP spellings sent (`postalCode`, `postal_code`) until the first sandbox order shows
  which is read; per-field error messages; then `startChargxPayment` (total, `external_order_id`, prefilled details,
  return page); a production payment request is refused while in sandbox; a failure leaves the order standing.
- In-app payment: `PaymentFrame` shows ChargX's form in a tall sheet; `/pay-return.html` (generated by vite.config.ts,
  kept out of the service worker's fallback) tells the app paid or cancelled; "Paid" still comes only from the webhook,
  which now reads `external_order_id` first.
- Peptides CR shows colones under dollar prices (`altPrice` from the partner list's `priceCrc`).
- Low-vial alerts add the product to the cart when the store takes orders in the app.
- Privacy text rewritten for orders, payment, details kept on the device and store accounts; `LEGAL_VERSION` 5 (PCR)
  and 6 (UPD), so everyone re-accepts once. Needs the client's lawyer.
- Local mock mode serves a pretend ChargX form and, when a store's real list fails, sample products.

**Checked:** typecheck, lint, 552 tests, i18n parity (865 keys), production builds (no test account or mock code with
`CONTEXT=production`). In a browser against the mock store: UPD at 390 (light) through test sign-in, Rewards, Refer,
order with the balance applied, pay inside the app, "Paid"; PCR in Spanish at 320 (dark) through consent, balance,
order, full-screen payment link; low-vial add to cart on both. No overflow, contrast problems, untranslated text or
console errors. Tests need `VITE_BRAND=upd` when a local `.env` sets `pcr`.

**To test on staging:** the staging URLs, the settings in `.env.example` scoped to branch deploys, our webhook on the
sandbox ChargX store (UPD now; PCR's sandbox store when the client provides it), and for PCR a working product list.
The first real sandbox order settles the UPD reply shape and ZIP spelling, and whether UPD's own webhook marks a
sandbox-paid order paid.

**Staging is a branch deploy (18 November 2026).** A separate Netlify project building `staging` (`updstaging`) is
that project's production, so Netlify builds it with `CONTEXT=production` and the test sign-in is switched off there
("coming soon"). Staging is a **branch deploy of `staging` on each live project** (`staging--<project>.netlify.app`,
`CONTEXT=branch-deploy`), with the store settings set for the Branch deploys context only. No code checks which
build it is beyond the existing `CONTEXT` rule. Netlify Blobs (`order-payments`, `push-schedules`) are per project,
so staging shares them with the live site; harmless for testing.

**Rewards from a purchase, on the test account.** When `useOrderPaid` first hears an order is paid, the test account
earns `pointsForSpend` of the amount paid (the store's total, after any balance applied: our reading of "$50 spent"),
once per order number (`earnForPaidOrder`; the numbers are kept with the account). "Order placed" shows "You earned N
points". Refer has staging-only test tools (+1 / +5 friends: `simulateReferrals` → `withReferrals`, $20 each, the 5
and 10 bonuses, Lab for 12 months at 25). The test account now keeps referrals, activity and the Lab date on the
device (`store-test-account-v2`); signing out and in resets it to the sample. Lab's 10% off and free delivery are
not applied at checkout: the store does that; the app only shows the tier. Checked in a browser against the mock
store (390 light, 320 dark): sign in → order → pay in the app → Paid + 1 point → reload doesn't count it twice →
Rewards 19 points → +5 friends $185 credit → 25 friends Lab until 18/11/2027 on Home and Rewards.

**Late payments show as Paid (18 November 2026).** On staging, an order placed before a long detour and paid later
stayed on "waiting for payment" although the webhook had recorded it (`/api/order-status` answered `{"paid":true}`):
`useOrderPaid` stopped asking 30 minutes after the order was placed. Now (developer's choice) it still polls every 5 s
for those 30 minutes, and also asks once each time the app opens or comes back, for an unpaid card order up to 7
days old: `paidCheck` decides, `checkLastOrderPaid` runs from App, and `markPaid` saves "paid" only onto the order
still kept on the phone (never a newer one) and earns the test account its points once. Checked against the mock
store: an order backdated 2 hours, paid in its own tab, shows Paid and +1 point on reopening Home. Also learned on
staging: WiPay (ChargX's card step) refused to load behind a VPN (it answered with its home page, which can't be
framed); turning the VPN off fixed it. Nothing in our request was involved.

## UPD sign-in, promo code and the points proposal (18 November 2026, on `staging`)

UPD's lead developer answered our questions (18 November): use their Supabase sign-in (project address and public
key given to the developer); he'll build `GET /api/customer/rewards` and the `redeem` object on `POST /api/orders` with
our names and shapes; referral codes today belong only to affiliates and sales agents (customer referral credit is
part of what he's building; the friend keeps whatever the code gives); order statuses are pending, paid, processing,
shipped, delivered, completed, cancelled, refunded ("delivered" means delivered); no test copy, test customers once
the endpoint exists; **live card payments go through `/api/checkout/card`** like the website; send `promoCode`,
`shippingProtection` and attribution like the website. The developer chose to build the three items below.

**Sign in with a UPD account** (`src/lib/store/session.ts`, `src/components/shop/StoreSignIn.tsx`):
- Supabase's official client (`@supabase/supabase-js` 2.118.0, pinned exactly; its new dependencies come from
  Supabase's own repositories and none runs an install script), loaded only on sign-in or when a session is kept on
  the phone. Email and password; "Forgot password?" and "Create an account" open UPD's `/my-account`.
- Settings: `VITE_UPD_SUPABASE_URL` and `VITE_UPD_SUPABASE_ANON_KEY` (build time; Netlify, Branch deploys context;
  never committed). Without both, the build has no real sign-in.
- Settings shows the customer (name or email) and signs out on this phone only. Rewards and Refer, signed in, say
  rewards are coming until UPD serves them; signed out, they offer "Sign in" and, on staging, the test account.
  One account at a time: signing in with UPD signs the test account out.
- Checkout fills the email from the account, says "Ordering as …", and sends the customer's access token; our
  `/api/orders` passes it to UPD as `Authorization: Bearer` (token-shaped only, UPD only, never logged), so the
  order is linked to the account as the website's are.

**Order extras (UPD):** `promoCode` (a box in checkout, UPD only; 2–40 letters, digits, `-`, `_`; UPD checks it and
its refusal message is shown), `shippingProtection: false` (the app doesn't offer it; UPD shows it only when its admin
sets a price), and `firstTouch` / `lastTouch` = `{ source: 'app', medium: 'app', landing: '/app', at }` in the
website's attribution shape. UPD's admin has no "app" channel yet: suggest one to their developer. The mock store
refuses the code `BAD` and takes $9 off any other.

**Rules switched to the marketing proposal** (`rules.ts`): 1 point per $1; 100 points = $3 (3¢ each); points spendable
once there are 250; fixed rewards (free delivery 300, Reconstitution Solution vial 400: **placeholder prices**, shown
but not yet choosable at checkout); tiers on the last 12 months' spend: Bench, Lab at $1,500 or 25 referrals (5% off
+ free delivery; a referral Lab lasts 12 months from the 25th), Institute at $5,000 (10% off, free delivery, 1.5×
points, early restock access). Tier discounts stack on the store's volume discounts, which the store applies. The
referral credit is still the Referral Model's ($20, +$25 at 5, +$75 at 10). The test account now also keeps its
12-month spend (sample: 900 points, $900, so one order of $600 reaches Lab) under `store-test-account-v3`; an old
v2 balance starts over. It earns on payment (the developer's call: "credit on payment for now"); UPD will earn on
"delivered". Home's ring fills towards the next tier (spend, or referrals for Lab, whichever is further);
Rewards shows the Bench → Lab → Institute track, the fixed rewards and three tier cards.

**Also fixed:** the checkout's checkbox rows could be squeezed shorter than their text in the scrolling sheet on
narrow phones (`min-h-11` replaced the flex minimum); they no longer shrink.

**Checked:** typecheck, lint, 584 tests (`VITE_BRAND=upd`). In a browser against the mock store, with a made-up
Supabase address (the form never submitted; no request reached it): 390 light and 320 dark through the signed-out
Rewards, the sign-in sheet, the test account's new numbers on Rewards, Tier perks and Home, a malformed promo code,
`BAD` refused with the store's message, a good code taking $9 off; and with a made-up session on the device: "rewards
are coming", Settings' account row, the email filled in, "Ordering as …", and the order reaching the server signed in.
No overflow, contrast problems or unexpected console errors. **Not yet checked: a real sign-in**, which needs UPD's
address and key in the settings.

**Live payments, not built yet:** live mode will call UPD's `/api/checkout/card` with `{ orderNumber, token: the
order reply's data.payment.token, method: 'card' }` and use its `data.paymentUrl` (read from UPD's checkout code).
Staging keeps the ChargX sandbox path: UPD's endpoint charges real cards. To ask UPD then: whether that link may be
shown inside the app, and how the app learns a live order was paid.

## UPD's real rewards connected (20 November 2026, on `staging`)

UPD's developer shipped the rewards side (19 November): `GET /api/customer/rewards` (Bearer token) with `enabled`,
`points` (balance and dollar value), `storeCreditUsd`, `tier`, `referral`, `rewards`, `rules` and `history`;
"don't hard-code any numbers ... always read them from rules"; every app order sends `"channel": "app"` and the
token when signed in; rewards apply only to app orders under the signed-in email; a 401 means refresh the session
and retry; `redeem: { points, creditUsd, rewards }` (UPD checks the balance, applies tier discounts, uses only what
the order needs, returns the breakdown in `order.rewards`, gives it back on cancel or refund); earning on delivery;
referral credit only on app orders, with `ref` sent; card payments through `/api/checkout/card`. The developer chose:
switches for spending, the email locked when signed in, the test account kept for now, and the ChargX sandbox kept
on staging until UPD says whether its card route has one.

**Reading rewards** (`netlify/lib/rewards.ts`, `src/lib/store/storeRewards.ts`): UPD's server sends no CORS
permission (checked: its preflight answers 204 without `Access-Control-Allow-Origin`), so the app asks our
`/api/rewards`, which passes the token to UPD and the answer back (401 passed on; never logs the token; logs the
answer's field NAMES once). Read on open, on return (at most every 30 s), on sign-in and after an order; a 401 is
refreshed once (`refreshStoreSession`) and asked again, then "sign in again". **The field names are our reading of
the developer's description** (his words first, a few likely spellings inside); when the core rules or the balance
are missing, the screens say rewards couldn't be loaded instead of using numbers of our own. Confirm against the
first real answer (Netlify function log `rewards: upd answer fields: …`) or a sample from UPD.

**No numbers in the code:** `StoreAccount` (account.ts) now carries the store's tier status, fixed rewards, history
and rules; `rules.ts` holds the shape and functions that take rules; `loyaltyView.ts` reads everything off the
account. The staging test account uses `TEST_RULES` (the placeholders). Tier names: ours for known ids, else the
store's name, else the id. `enabled: false` hides the Home cards, Rewards, Refer, spending and point estimates.

**Orders** (`netlify/lib/checkout.ts`): UPD orders send `channel: 'app'`; `ref` (from a `?ref=` link: kept 30 days
on the phone, `src/lib/store/referral.ts`, as UPD's website does); `redeem` (validated, only with a token; a
redeem without one is refused before reaching UPD); UPD's 401 comes back as `unauthorized` (no order made) and the
app refreshes and sends once more; `order.rewards` is read into the totals ("Includes 900 points, $25 credit, Free
delivery"; names read loosely and logged once). `UPD_CARD_PAYMENT=store` starts card payments through UPD's
`/api/checkout/card` (`{ orderNumber, token: payment.token, method: 'card' }` → `data.paymentUrl`, checked
against the store's and ChargX's hosts); unset (the default), staging keeps the ChargX sandbox.

**Checkout:** signed in, the email is the account's and can't be edited; "Use my credit" and "Use my points"
switches and a box per fixed reward the points can pay for (`src/lib/store/spend.ts`); a real account sends what's
available and UPD uses what's needed, the test account a discount estimate as before. "Order placed" says what the
order should earn once delivered (store accounts) or what it earned (test account). Rewards shows the store's
recent changes; Refer shows the store's share link and activity, and hides the test tools for real accounts.

**Referral links:** the app is an installable web app at `https://app.usapeptidedepot.com` (scope `/`), so the
link to give UPD is `https://app.usapeptidedepot.com/?ref=CODE`: it opens the app (or its site in the browser), and
the code goes with the friend's orders. On iPhone a home-screen web app has its own storage, so a code saved while
browsing isn't seen by an app installed afterwards (inference from how iOS separates them; not tested).

**Checked:** typecheck, lint, 603 tests (`VITE_BRAND=upd`). Against the mock store (a made-up session on the device;
the mock answers `/api/rewards` with `src/lib/store/rewardsSample.ts`): opened from `/?ref=friend42` (kept, address
tidied); Home, Rewards (balance, fixed rewards, recent changes, three tiers) and Refer from the store's data; checkout
with the email locked, credit + points + free delivery; the order sent with the token, `ref` and `redeem`; the totals
show what was applied; the test account's walkthrough unchanged. 390 light and 320 dark, no overflow, contrast
problems or console errors. **Not yet checked against UPD itself:** a real sign-in and real rewards answer (needs the
Supabase settings on staging), the `enabled: false` and 401 paths in a browser (unit-tested only).

## In-app sign-up and reset with Turnstile; signed-in orders only (20 November 2026, on `staging`)

UPD's developer (20 November): Cloudflare Turnstile now guards sign-up and password reset; the app may do both with
UPD's site key (action `signup` / `recover`, token sent as `turnstileToken`, one token per try) to
`/api/customer/auth/register` `{ email, password, fullName, phone, marketingOptIn, turnstileToken }` and `/recover`
`{ email, turnstileToken }`; after sign-up the customer confirms by email, then signs in. App orders: signed-in
customers only, with `channel: "app"` and the token; guest orders (and the newsletter, popup, restock and contact
forms) are blocked from the app. `app.usapeptidedepot.com` may call these from the browser. The developer chose to
build sign-up and reset in the app (reversing the earlier "on the website" choice).

**Checked first:** Cloudflare's docs (hostname management, testing, client rendering, server validation): a site
key works only on the hostnames listed for it (and their subdomains), so `staging--udpapp.netlify.app` must be added
by UPD; localhost needs Cloudflare's test keys (`1x00000000000000000000AA` always passes), whose dummy token UPD's
real secret rejects; tokens last 300 s and validate once. UPD's CORS allows `https://app.usapeptidedepot.com` only
(preflight from the staging address has no `Access-Control-Allow-Origin`), so on staging the two forms fail until
UPD allows that address too. UPD's API still answers our server normally (no bot challenge), so orders and rewards
keep going through our functions.

**Built:** `src/lib/store/accountForms.ts` (the website's checks: full name, valid email, password of 12+ typed twice,
the 21+/research confirmation, optional phone and "Email me product and research updates"; UPD's message shown on
refusal), `src/components/shop/Turnstile.tsx` (explicit rendering, script loaded on first use, theme follows the
app, compact under 300 px, reset after every try), and sign-in / create account / reset as three modes of the same
sheet (`StoreAccountForms`). Without `VITE_UPD_TURNSTILE_SITE_KEY` the app keeps the website links. Checkout (UPD)
asks the customer to sign in, or create an account, inside the sheet before the details; our `/api/orders` refuses a
UPD order without a token (401) so it never reaches UPD. The staging test account can no longer place orders (UPD
needs a real sign-in); it still shows the rewards screens.

**Checked:** typecheck, lint, 607 tests. In a browser with Cloudflare's test key and UPD's two endpoints answered
inside the page (nothing sent to UPD): checkout asks to sign in; create an account (short password caught and
focused; the widget's token; the request body as UPD specified; "check your email"); reset (request body; the
neutral answer); the widget fits at 320 px dark and 390 px light; the signed-in checkout unchanged. **Not checked
against UPD:** real sign-up/reset (needs UPD to list the staging address for both its Turnstile key and CORS, or the
live app address).

## UPD's exact field names (20 November 2026, on `staging`)

UPD's developer sent sample replies with the exact field names (made-up values). The readers now take those names
only, instead of our guesses. `src/lib/store/rewardsSample.ts` is his rewards sample word for word. Our guesses
would have lost several fields: the tier discount (`extraDiscountPercent`), what's left to the next tier
(`spendNeededUsd`, `referralsNeeded`), history amounts (`kind` + `amount`) and the referral rules
(`referralCreditUsd`, `referralBonuses`).

**Rewards** (`GET /api/customer/rewards`):
- The reply is wrapped in `data`.
- `configured: false` → "Rewards are coming soon"; `enabled: false` hides earning and spending, as before.
- `tier`: `key`, `name`, `earnedBy`, `until`, `spend12MonthsUsd`, `referrals12Months`, `benefits`, and `next`
  (`key`, `name`, `spendNeededUsd`, `referralsNeeded`; `next` is null at the top).
- `rewards[]`: `available: false` shows "Not available right now", and the checkout box can't be ticked.
- `history[]`: `kind` (points/credit), `amount` (negative when spent), `reason` (7 codes, each with its own title),
  `note` (shown after the date).
- `rules`:
  - `minimumRedeemPoints`, `referralCreditUsd`, `referralBonuses`, `tierWindowMonths`;
  - `countsFrom`, shown as "Counting started on …";
  - `tiers[]`: `key`, `name`, `spendUsd`, `referrals`, `extraDiscountPercent`, `freeDelivery`, `pointsMultiplier`,
    `earlyRestockAccess`. A tier with `referrals` (Lab at 25) becomes the referral ladder's last rung.
- No minimum first order is sent, so that line isn't shown.

**Orders** (`POST /api/orders`):
- `order.rewards` = `{ tierDiscount, freeDeliveryBy ("tier" | "points" | null), rewards, rewardPoints, points,
  pointsValue, creditUsd }`. "Free delivery with your tier" is shown when the tier made delivery free.
- `discountTotal` includes the tier discount, points and credit.
- When nothing is left to pay, UPD leaves `payment` out. A 0 total is then real, and "Order placed" says "Nothing to
  pay: your rewards covered this order"; no payment is started.
- Errors (no order is created for any of them):
  - 401 `{ error: "<sentence>" }`: refresh and retry, as before;
  - 400 `{ error: "bad_request", message, fields: { redeem: "Not enough points for that." } }`;
  - 403 `bot_check`;
  - 429 `rate_limited`.

  The customer now sees the field's message, then `message`; an `error` code like "bad_request" is never shown.
  Before, "bad_request" itself would have been shown.

**Card route:** UPD says `/api/checkout/card` is for the live app only and charges real cards (reply `{ data: {
paymentUrl, orderNumber, mode: "live" } }`, token good for 30 minutes). This code has no live mode, so a link not
marked `mode: "sandbox"` is never handed to the customer, even with `UPD_CARD_PAYMENT=store`. Staging keeps the
ChargX sandbox.

**Checked:**
- Typecheck, lint, 611 tests (`VITE_BRAND=upd`), which include his order sample, the nothing-to-pay case, the error
  messages and the live-card refusal.
- Locale keys match in en and es-CR.
- The mock store answers in his shapes, including "Not enough points" (400) and an order with no `payment` when fully
  covered.

**Not checked:**
- The new history lines and "coming soon" in a browser.
- Against UPD itself.

## Production vs staging from Netlify's deploy context, not switches (20 November 2026, on `staging`)

Four variables used to answer "is this production or staging?" one switch at a time: `STORE_CHECKOUT`,
`UPD_LIVE_ORDERS_OK`, `UPD_CARD_PAYMENT` and `VITE_STORE_TEST_SIGNIN`. They are gone; the code now reads Netlify's
own deploy context (`src/lib/environment.ts`), so there is nothing to set and a production deploy can't claim to be
staging. The build reads it as `CONTEXT` (`vite.config.ts`, given to the app as `VITE_APP_ENV`); functions read it as
`context.deploy.context`, because Netlify doesn't give `CONTEXT` to functions at runtime. Earlier sections that
mention the four variables describe how it worked before this.

| Netlify context | Environment | Orders | Test account | UPD card payment |
|---|---|---|---|---|
| `production` | production | refused (no live mode in the code yet) | off | UPD's `/api/checkout/card`, once live mode exists |
| `branch-deploy` | staging | sandbox credentials only | on | ChargX sandbox |
| `deploy-preview` | preview | refused, so a PR preview can't send orders to staff | on | — |
| none / `dev` | development | the local mock store only | on | pretend form |

- **Credentials keep one name everywhere** (`PCR_PARTNER_KEY`, `PCR_SIGNING_SECRET`, `CHARGX_PUBLISHABLE_KEY`, …),
  with a value per deploy context in Netlify: sandbox values under Branch deploys, nothing under Production until live
  mode. Outside production a PCR key must still be `pk_sandbox_…`.
- **`VITE_STORE_ENABLED` stays**: showing the Shop is a business decision, not an environment.
- **UPD's card route** (real cards) is the production route only; a link whose `mode` doesn't match the environment
  (`live` in production, `sandbox` elsewhere) is never handed on.
- **In Netlify:** delete the four variables (they're ignored now, so order doesn't matter), and keep the keys' values
  under Branch deploys only.

**Checked:** typecheck, lint, tests (`VITE_BRAND=upd`), including each environment's rules and that the old switches
change nothing. **Not checked:** a deploy; Netlify's docs don't say what `context.deploy.context` is under
`netlify dev` (this project's local mock doesn't use it).

## Peptides CR's product list (22 November 2026, on `staging`)

PCR's old WooCommerce feed now answers 308 (the site was rebuilt), so both PCR apps showed "Store unavailable",
including the live one (`app.peptidescostarica.net`). PCR's developer added
`https://peptidescostarica.net/api/products/` in UPD's format, plus `sizes: [{ size: "10 mg", price, in_stock }]`
(one product, every size on the same `/product/<slug>/` page).

- `fromPcrProduct` turns each size into one product named the way PCR's own site names it ("GLPTZ 10 mg", slug
  `glptz-10-mg`), since the app expects one product per vial size. A size marked `in_stock: false` is out of stock.
- Prices are **US dollars**: the site shows the same prices in colones at one steady rate (₡68,839 for $155, ₡82,162
  for $185). No colones are shown beside them, since the list gives no rate.
- `stock_count` is for the whole product, so it's kept only for a one-size product.
- **Browse only:** no `orderRef`, so no cart, even on staging. PCR's sign-up, sign-in and orders for the app aren't
  open yet; its developer will send the details.
- The old WooCommerce reader is removed. The partner API path (with a key) is unchanged and falls back to this list.
- Checked against the live list on 22 November: 55 products → 92 sizes, all priced, 77 in stock.

**For the client:** PCR's names changed (GLPTZ, GLP3R, "GLP-1 (RT) Pen", "Tirzepatide – USA Manufactured", KLOW,
GLOW…). Unlisted names become their own store compounds, which is safe. The existing alias `glp-1` → Retatrutide
(`src/content/storeAliases.ts`) dates from the old store; confirm it still holds now that GLP3R is listed too. Old
store compounds that dropped out of the list stay, unlisted, so saved protocols keep working.

## One Turnstile variable for both brands (22 November 2026, on `staging`)

`VITE_UPD_TURNSTILE_SITE_KEY` is now `VITE_TURNSTILE_SITE_KEY`. Each brand's Netlify site holds its own store's key
(UPD's on the UPD site, PCR's on the PCR site). PCR's key does nothing until PCR's in-app sign-in exists (`STORE_SIGN_IN`
is UPD-only today). Earlier sections that mention the old name describe how it was before. The Supabase variables are
still `VITE_UPD_SUPABASE_*`.

## Going live: Phase 2 and the retention redesign (October 2026, `release/phase-2-redesign`)

Everything on `staging` up to the Part A look and dark mode, without Part B (no Shop, cart, checkout or order
code; the Shop and Rewards tabs stay hidden because `features.store` is off). Two later fixes ride along: the
catalogue sync no longer lets one brand's sync block another's on a shared address (a vial alert could link to
the other store), and the vial alert's Reorder button is compact on phones. `shippingDays` is left unset, as on
`main`, so there are still no "order by" dates.

**Checked before release:** typecheck, lint, 455 tests, translation parity (628 keys each), both production
builds (store flag off, no other-brand text, no shop code in the bundle). A copy of `main`'s current build wrote a
protocol and six dose logs, and the new build opened the same browser data: schema 10 → 30, nothing lost, no
legal re-acceptance, both brands. Every screen at 320, 375 and 1280px, every sheet at 320 and 375px, and the
first-run onboarding, both brands: no overflow, small targets, low contrast, unlabelled controls or console
errors. The catalogue endpoint answered for both real stores (PCR 81 products, UPD 28, each linking to its own
store's site).

**After the deploy, on each site:**
1. `/api/catalogue` answers with that site's own brand (`pcr` or `upd`). The function reads `VITE_BRAND` at run
   time; if the site's variable were limited to builds, the app would reject the mismatched answer and simply
   not sync (no wrong links), but it would never get the store's products.
2. Open the installed app once and reload: the service worker takes over (autoUpdate) and the data is there.
3. A low vial with no unopened ones shows Reorder, and it opens that brand's own store.

**Rolling back is not a plain redeploy of the old build.** Saved data moves to schema version 30, which the
old app cannot open, so anyone who has already opened the new version would see it fail. Fix forward, or ask
for a plan before rolling back.

## Live UPD orders in production (27 November 2026, on `staging`)

The user asked for live orders in this release, without testing with real money. Production (`main`) now takes
UPD orders: `ordersAllowed` is true everywhere but PR previews. `checkoutSettings` gives UPD `cardRoute: 'store'`
in production: the order goes to UPD's `POST /api/orders` with the customer's token, then UPD's own
`/api/checkout/card` (real cards, `mode: "live"`; any other mode is refused). Production ignores
`CHARGX_PUBLISHABLE_KEY`. Peptides CR stays refused in production ("not open yet") until its developer opens app
orders and sign-in. Staging is unchanged (sandbox ChargX, sandbox PCR key).

**Paid status.** UPD's live payments run on UPD's live ChargX store, so the user adds our webhook there
(`https://app.usapeptidedepot.com/api/chargx-webhook`, `payment.succeeded`) and puts its secret in
`CHARGX_WEBHOOK_SECRET` under Production. The handler finds the `USP-…` number (`external_order_id` first, then by
shape). Not yet seen: whether UPD's live payment requests carry it. If the first live order stays "Waiting for
payment", the function log line `payment.succeeded without a USP- order number; fields: …` shows where it is. The
live store also reports website payments; they're recorded and never asked about. After paying, the form returns
to wherever UPD's route sends it (not our `/pay-return.html`), so the payment sheet doesn't close by itself; the
customer closes it and the status follows the webhook.

**Checked:** typecheck, lint, 612 tests, including the production path: order → UPD card route, never the ChargX
sandbox, and a sandbox-mode link refused. Not checked end to end: a real live payment (no real-money tests, by
the user's choice). The first real customer order is the first live run, so watch the function log then. No
schema change since `main`, so rolling back is a plain redeploy.

## Peptides CR: sign-in, rewards, invites and orders (27 November 2026, on `staging`)

PCR's developer opened the same API shapes as UPD's, at `https://catalog.peptidescostarica.net`, with PCR's own
Supabase project (UPD accounts don't exist there). Both brands now share one code path:

- **Sign-in** (`session.ts`): `STORE_SIGN_IN` is no longer UPD-only. The variables are now `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY` on both sites (were `VITE_UPD_SUPABASE_*`). The session key stays `upd-store-auth` on
  UPD, so signed-in UPD customers stay signed in.
- **Sign-up and reset** (`accountForms.ts`): to `BRAND.store.apiUrl` (new; PCR's is the catalog host). PCR's body
  adds `lang` and has no marketing opt-in (the box is hidden on PCR); its reply is `{ ok, sent, message }`.
- **Rewards** (`netlify/lib/rewards.ts`): PCR's `/api/customer/rewards`; the reader takes the fields bare or in
  `data`. PCR's points buy only `free_delivery` for now (the list comes from the answer).
- **Invites** (`referral.ts`): PCR's links are `?invite=CODE` (PCR uses `ref` for ad tracking); sent as `referralCode`.
- **Orders** (`netlify/lib/pcrOrders.ts`): `POST /api/orders/create` with the Bearer token: a `dryRun` quote, then
  the order with the quote's `pricing` totals (one retry on 409 price_changed). Our order number `APP-` + 16.
  Items carry name and shelf price read on the server from PCR's product list, never from the app. New: ID number
  (cédula/DIMEX/passport, the courier needs it), SINPE and bank transfer (PCR's pay-bank page), card (pay-card
  page). The old partner API (keys, signed orders, CRM consent post, partner products) is gone.
- **Paid status**: the app waits for a payment only when the server says `paymentTracked` (a card, on a site with
  `CHARGX_WEBHOOK_SECRET`). Otherwise the order shows "Placed" and the store emails; no endless "Waiting".

**Items and price changes** (PCR's developer, 1 December 2026): the quote answers with PCR's exact names ("GLPTZ
10mg", ours is "GLPTZ 10 mg") and lists a free BAC water gift. The real order sends only the customer's products
with PCR's names; PCR adds the gift itself and ignores one sent. 409 `price_changed` means PCR's exchange rate
refreshed (about hourly) between quote and order: the app quotes again and places with the new totals, once.
The 500s on 29–30 November were PCR's bug (the order's `lang` field broke their save), fixed on their side.

**PCR has no sandbox.** An order placed from staging is real and its pay pages take real money. PCR's lead
developer (29 November 2026): `"dryRun": true` in the `orders/create` body returns the full quote (totals,
points, credit) and saves nothing. Real test orders are allowed with "Test" as the name, left unpaid; PCR cancels
them on request.

**No customer cancel.** PCR has no cancel for customers yet. To cancel, send the order number to PCR's developer;
they cancel it on their side. Points and credit spent on it come back on the next rewards load
(`GET /api/customer/rewards`), and points earned on it are taken back. The app has no Cancel button.

**Not done:** "if `enabled` is false, still show the balance" (PCR's ask). The app still shows "Rewards are
paused" then, as for UPD. **Checked:** typecheck, lint, 618 tests for UPD, 617 of 618 for PCR (the old
`brands.test` appName failure), both brands build. Not clicked through in a browser against PCR (needs a PCR
sign-in, which only the user has).

## Orders view in the Shop; the test account removed (27 November 2026, on `staging`)

**Orders.** The Shop tab has a Products | Orders switch. Orders lists the customer's past orders, newest first:
- **Peptides CR:** read straight from PCR's Supabase with the customer's session, as its developer said (no
  endpoint; same as PCR's account page): `from('orders').select('id,order_number,created_at,status,tracking_number,
  items,total_usd,total_crc,currency,payment_method,shipping_address')`, newest first, 50 at most. RLS returns only
  that customer's orders; app orders sent with the token are linked automatically, website orders are there too.
  `items`' shape wasn't given: read as `{ product | name, qty | quantity, price }` (`src/lib/shop/storeOrders.ts`).
  A store order opens its lines, total, tracking number, payment method and address.
- **UPD:** the same query on UPD's Supabase (the user: "UPD should be the exact same as PCR"). `/api/customer/orders`
  is 404 at both stores; a first try at a server endpoint guessing one was removed. On UPD staging that query was
  refused: `column orders.items does not exist` (42703). UPD's lines are in `order_items`, so UPD now asks for
  `*, order_items(*)` (then `*` alone if the join is refused), which can't fail on a column name; the total is read
  from `total_usd` or `total`, an item's name also from `product_name`. UPD's column names are still unconfirmed.
- Otherwise (signed out, or the read fails), the orders placed in the app on that phone (`loadOrderHistory`, `shop-orders-v1`, up to 30; the old
  last order is included). A phone order opens the same "Order placed" sheet (pay, status); a store order opens its
  lines and total. "Paid" now updates the list as well as the last order (`markOrderPaid`).

**Test account removed.** Both stores have test customers on their own accounts, so the app's own test account went:
`TEST_SIGN_IN`, the sample balance on the phone, points earned on "paid", Refer's +1/+5 friends tools, and the
`discountUsd` field it sent with orders (server and client). `StoreAccount` no longer has `source`. The sample rules
and account live on as test fixtures only (`src/lib/store/testFixtures.ts`). Sign-in buttons now show only the
store's sign-in; a build without the store's Supabase settings shows "sign-in coming". Old `store-test-account-v3`
data left on phones is inert.

**Checked:** typecheck, lint, 611 tests for UPD, 610 of 611 for PCR (the old `brands.test` failure), both brands
build with no test-account code in the bundle. Not clicked through in a browser.

## Peptides CR sign-in sends a Turnstile token (28 November 2026, on `staging`)

PCR's developer: PCR's Supabase has captcha on for sign-in, so a sign-in without a token is refused
(`captcha_failed`; the app showed it as "email and password don't match"). PCR's sign-in form now shows the Turnstile
check (same site key as sign-up/reset, `VITE_TURNSTILE_SITE_KEY`, action `login`) and sends
`signInWithPassword({ email, password, options: { captchaToken } })`; a failed try resets the check (one token per
try). `captcha_failed` now has its own message. Per store: `BRAND.store.captchaOnSignIn` (PCR true, UPD false: UPD's
sign-in is unchanged). The Turnstile widget logs Cloudflare's error code to the console (`turnstile: error <code>`).

## Pay now on pending orders (1 December 2026, on `staging`)

A store order still `pending` that was placed from this phone shows "Waiting for payment" in the Orders list, and
its details offer Pay now with the payment link the store gave when the order was placed (ChargX's form inside the
app when there is one, else the store's page). Orders placed on the website or another phone have no link here.
After the payment form says it went through, the sheet says so instead of offering Pay now again.

**Stale links:** UPD's live card token lasts 30 minutes (its developer), so on UPD production the link isn't
offered after that and the customer is told to contact the store (`paymentLinkFresh`). The ChargX sandbox form has
no stated lifetime. UPD has no way to get a fresh link yet (asked).

**Peptides CR: a fresh link each time** (its developer, 2 December 2026). PCR's links run out (card 30 minutes,
SINPE or bank 7 days) and it asked that they aren't kept, so the phone saves PCR orders without the link. Whenever
an unpaid PCR order is opened (its details in Orders, or the "Order placed" sheet later), the app asks
`/api/orders/pay` (our function, `netlify/lib/pcrPay.ts`), which posts `{ orderNumber, lang }` with the customer's
token to PCR's `POST /api/orders/pay` and passes `paymentUrl` on exactly. Refusals come with PCR's `errorCode` and
its own message, shown as it is; `already_paid` shows nothing. Any of the customer's PCR orders that isn't settled
(paid, processing, shipped, delivered, completed, cancelled, refunded) or a WhatsApp order asks, website orders
too. **Not confirmed:** the layout of PCR's two-language message (section 4 of its doc isn't in the repo); it's read
as `message` (string or `{ es, en }`), `message_es`/`message_en` or `messageEs`/`messageEn`.

**Not checked in a browser** (needs a store sign-in with a pending order). Typecheck, lint and tests pass.

## Promotions by push, from an admin page (9 December 2026, on `staging`)

The marketing lead writes, edits and sends promotional notifications from **`/admin/promotions/`** on each site
(the user's choice over a third-party service or a Supabase table). The page is one file, `src/admin/promotions.html`,
filled in per brand at build time (`adminPromotionsPage` in `vite.config.ts`), outside the app bundle; the service
worker neither caches it nor answers it with the app.

- **Who gets them:** every phone that allowed notifications. There is no separate opt-in (the user: "everyone should
  get promotions"). The app's usual reminder sync (`POST /api/push/schedule`) now also sends the app's language and
  keeps the phone in the `promo-subscribers` Blobs store, even when it has no reminders; a language switch syncs
  again. A customer stops them by turning the app's notifications off; the push service then reports the phone
  gone and it's dropped. Phones that already allowed notifications join the next time the app opens.
- **The page:** password `PROMO_ADMIN_PASSWORD` (Netlify env var per site, Functions scope; constant-time check, 30
  tries a minute). Title and text per language (UPD English; PCR Spanish required, English optional and falling
  back to Spanish), "When tapped": the app, the Shop (`/?open=shop`), Rewards (`/?open=rewards`) or a page on the
  store's own domain. Save draft, Send test to this phone (one per language written), Send to everyone (confirm with
  the phone count), and the list of what was sent with counts. **Send now only**; scheduling later.
- **Sending:** "Send to everyone" snapshots the phone list (`promotion-queues`, its own key per send), marks the
  promotion `sending` and delivers it in that same request, 50 phones at a time, saving its place after each step,
  for up to 20 s (an estimated few thousand phones; not measured). A longer list carries on from the open page, which calls `continue` until
  it's done, and on the live site from the every-minute `push-send`. **Netlify runs scheduled functions only on the
  published deploy, never on branch deploys or locally** (docs, checked 10 December 2026), so sending must not
  depend on `push-send`: the first version did, and would have stayed at "Sending" forever on staging.
  One sender at a time: a sender takes a 60 s lease on the promotion with a conditional write (Blobs ETag,
  `onlyIfMatch`), and every save is conditional on its own last write, so the page, a second tab and `push-send`
  never send the same step together; Send, and saving a draft, are conditional too (a double press sends once).
  A sender that dies frees the promotion when its lease runs out; the next one repeats at most the step cut off.
  The promotion stores are strongly consistent (the default, eventual, can read an old value for up to a minute).
  Payload `{ type: "promo", id, title, body, url? }`; `sw-notifications.js` shows it and opens the link.
- **iPhone:** push only reaches the installed app, so "Send test to this phone" works from Android Chrome or a
  computer, not from Safari on an iPhone.
- **Wording:** the terms (both brands, both languages) and Settings → Notifications' note now say the app's language
  is sent and that notifications include the store's offers and news.

- **Locally (`npm run dev`):** Netlify's own Vite plugin (`@netlify/vite-plugin`, dev dependency; the user's choice
  over Netlify CLI, 10 December 2026) runs the promotions API and the push sign-up, with a local Blobs store in
  `.netlify/` (git-ignored). Only those two (`localFunctions` in `vite.config.ts`): every other `/api` path the local
  mock didn't answer is refused, because the order functions place real orders and allow them in development only
  on the understanding that the mock alone serves them locally. The plugin doesn't read `.env`, so
  `PROMO_ADMIN_PASSWORD` and the VAPID keys are copied from it, and the functions get the brand being run. The
  page needs both VAPID keys in `.env` locally (`npx web-push generate-vapid-keys`; a local pair, not the sites').
  Dev server only: builds are unchanged. At start the plugin looks up a rough location from Netlify's
  `netlifind.netlify.app` (cached a day), as `netlify dev` does; nothing else leaves the computer while the project
  isn't linked. Before this, `npm run dev` served the app's HTML for `/api/admin/promotions`, which the page showed
  as "Something went wrong (200)"; it now says plainly when the service isn't answering.

**Checked (10 December 2026):** typecheck, lint, tests (UPD 643/643, PCR 642/643 with the old `brands.test`
failure), both brands build unchanged (page emitted, kept out of the offline cache, no Netlify plugin output). On
`npm run dev` with the plugin: save, edit, list right after a write (strong reads and ETag writes work in the local
store), Send delivering at once with no schedule, a second Send and an edit after sending refused, delete, wrong
password, other origin refused, `/admin/*` headers, and `/api/orders`, `/api/orders/pay`, `/api/rewards` and
`/.netlify/functions/orders` refused locally. In headless Chrome: the page's messages for a non-JSON answer, no
connection and a wrong password; sign-in, save, Send (buttons off meanwhile; a double click sends once), and the page
continuing a long send to the end. **Not checked:** a real push to a phone, and the live Netlify Blobs service (the
local emulation only).

**In Netlify (user):** add `PROMO_ADMIN_PASSWORD` on each site (staging first), then open `/admin/promotions/`.

## Tracking data saved to the store account (10 December 2026, on `staging`)

Signed-in customers' tracking data is kept in the store's Supabase, table `app_user_data` (both projects): `id`
(text, no default), `user_id`, `collection`, `data` (json), `created_at`, `updated_at`, `deleted_at`. The unique key
is (`user_id`, `collection`, `id`), checked on Peptides CR's project. So it holds one row per record: `id` is the
record's own id (a check-in's date; `settings` for the settings row) and `data` is the record. A record deleted on
the phone gets `deleted_at` set (no sign customers may delete rows). ASSUMED: the collection names are the JSON's keys
(protocols, doseLogs, vials, weights, checkIns, userTemplates, customCompounds, settings), and the settings row's id.
`updated_at` is set to when the phone's data last changed. Only changed records are sent. Code:
`src/lib/store/accountSync.ts` (the rules) and `src/lib/store/accountData.ts` (the table).

- **The switch:** "Save my data to my account", on by default, in Settings' account card and on the sign-in form.
  Turning it off stops syncing. Signing out keeps the phone's data.
- **Signing in on a phone that never matched this account** (or turning the switch on there): if the account has
  tracking data, it replaces the phone's. If not, the phone's data is saved to the account. The same customer signing
  in again on this phone gets the "comes back" rule below instead (11 December 2026).
- **Before the current terms are accepted on the phone,** nothing is saved to the account; its data can still come
  down (11 December 2026).
- **While signed in:** each change is saved about 3 seconds later.
- **When the app opens or comes back** (at most once a minute): whichever side changed since they last matched wins.
  If both changed, the newer one wins (the newest row's `updated_at` against the phone's last change). The account wins a tie.
- **Nothing is merged.** Before the phone's data is replaced, a copy goes into the local snapshots. There's no restore
  button for those yet.
- **Checks:** incoming data passes the backup checks (`parseBackup`) first. If it fails them, or the account can't be
  read, nothing changes on either side.
- **Terms:** rewritten in both languages; `LEGAL_VERSION` bumped (Peptides CR 7, UPD 8).

The table's columns were found with the public key on 10 December 2026; Supabase lists the full schema only to the
service role. Not confirmed yet, because each needs a signed-in customer:
- that customers may insert and update their own rows (row-level security);
- the collection names and the settings row's id;
- that UPD's table has the same unique key (only its column names were checked).

## The whole app behind the store sign-in, with the client's onboarding (11 December 2026, on `staging`)

The client asked for both apps to be fully behind the store login, with a new onboarding copied from their two
designs (UPD in English, Peptides CR in Spanish). Wherever the build can sign in (`STORE_SIGN_IN`: the store on, and
the Supabase address and key set), nothing in the app shows until the customer is signed in. Builds without them work
as before.

- **Signed out:** the onboarding (`src/components/welcome/`, words in `src/content/welcome.ts`). It has 4 slides to
  swipe or tap through, with Skip at the top. Then a sheet: "Continue with Google", or email and password. Layout,
  text, Lucide icons and GSAP animations are the designs'. The designs are phone screens; on wider screens (13
  December 2026, the user: "adapt it to web") there's no phone frame: tablets get the same column, larger; wide or
  sideways screens put the illustration beside the words and buttons; the sheet is a centred dialog from 640px wide.
  Arrow keys and the dots move between slides, Escape closes the sheet. It is loaded on its own (`React.lazy`), with GSAP and the two
  fonts (Archivo Black, DM Sans, from `@fontsource`, OFL).
- **Changed from the designs, on purpose:**
  - Creating an account asks what the store requires: full name, the password twice (12 characters at least), the
    age and research-use box, and the Turnstile check. It then says to confirm the email.
  - Log in has "Forgot password?", and PCR's captcha.
  - The fourth slide's "Restock alerts" (the app has none) is "Dose reminders".
  - The welcome card shows the customer's real store credit from the rewards endpoint, not a fixed $10. With no
    credit, it says "Welcome".
- **The welcome card** shows once, at the first sign-in of a new account (`justSignedUp` in
  `src/lib/store/session.ts`). A new account is either one made in the last 10 minutes (Google makes it on the spot),
  or the email last signed up for in the app (however long the email confirmation took).
- **After signing in,** the app waits up to 10 seconds for the account's data to come down. It then decides from the
  settings: the setup wizard on a phone that never finished it, re-accepting changed terms, or straight in. So a
  returning customer on a new phone skips the wizard. "Start shopping" on the welcome card opens the Shop when nothing
  needs setting up first.
- **Signing out** (Settings, or the session ending elsewhere) goes back to the onboarding. The session stays on the
  phone otherwise, so the onboarding shows only the first time or after signing out. Customers who used the app
  without an account see it once, sign in or sign up, and their phone's data goes up to the new account (after they
  accept the new terms).
- **Google:** Supabase's standard PKCE redirect. The app goes to Google, then comes back to `/?code=…`, which
  `finishGoogleSignIn` swaps for a session before the app decides what to show. Each store's Supabase project must
  have the Google provider switched on, and the app's addresses in its redirect allow list (steps given to the client).
  Not tried yet in an app installed to the home screen; if it fails there, the fallback is Google's own sign-in button.
  The app's own sign-in sheet (`src/components/shop/StoreSignIn.tsx`: Settings, an expired sign-in on Rewards or
  Refer & earn, checkout) has "Continue with Google" too (17 December 2026). Coming back from Google always opens
  the app at Home, wherever the customer started.
- **Terms:** they now say an account is required, mentioning Google. No new `LEGAL_VERSION` (7 and 8 had only been on
  staging).

## After the first live week: promotions reach every phone, translated pages, the install step (17 December 2026, on `staging`)

- **Every phone with notifications on counts for promotions**, signed in or not, whatever terms it has accepted (the
  marketing lead's wish, through the user). Production showed 3 phones for PCR, because a phone only signed up once it
  was inside the app (past the new sign-in and the terms). Now:
  - the app signs the phone up as soon as it opens, on any screen (`startPushSignUp` in `src/lib/push.ts`, started by
    `App`), again whenever it comes back to the screen and when the language changes. The reminder checks themselves
    (`startReminderLoop`) still start only inside the app;
  - the promotions page also takes in the phones already on the reminder list (`adoptReminderPhones` in
    `netlify/lib/promotions.ts`), when it loads and when a promotion is sent. They get the brand's first language until
    their app sends theirs. A phone the push service says is gone leaves both lists, so it isn't taken back in.
  - Still not counted: a phone that never allowed notifications, or an iPhone using the app in Safari rather than from
    the home screen.
- **Chrome's translator blanked the app** (Peptides CR translated to English: "Awards" (Premios), another tab, Awards
  again, then an empty page). Translators swap the page's text for their own `<font>` elements; when React later
  removes that text or inserts next to it, the browser throws and React unmounts everything.
  `src/lib/translationGuard.ts`, called first in `src/main.tsx`, makes those two DOM calls skip a node that's been
  moved (the usual workaround, facebook/react#11538). Checked in a browser with React itself: without the guard both
  cases blank the page with "NotFoundError: … not a child of this node"; with it the page stays. I couldn't reproduce
  the exact Rewards moment headlessly (an imitated translator didn't hit it); the guard covers every such moment.
- **Install instructions are gone once the app runs from the home screen:** Settings' Install section is hidden, and
  the setup wizard skips its install step (its progress counts 6 steps then). In a browser they show as before.
- **Peptides CR orders refused with "Prices moved while this cart was open"** (production, 17 December 2026). PCR's
  409 now puts that sentence in `error` instead of the documented `price_changed` code (log: `orders: pcr order
  refused (409 Los precios cambiaron mientras el carrito estaba abierto. Revise el nuevo total.)`), so the app never
  quoted again and logged no figures. `isPriceChanged` in `netlify/lib/pcrOrders.ts` now takes any order-step 409
  that isn't a redeem code; each one is logged as `orders: pcr-price_changed (try N; sent …; pcr …; keys: …)`
  with the totals sent and the reply's field names and money figures. If PCR refuses on every try, the cause is on
  PCR's side (its quote and its order check disagree); the week's "Deal of the Week" ($20 off from $200) is the
  likely trigger, not confirmed.
- **Each PCR size can have its own picture and COA.** PCR's list has one `image` and `coa_url` per product, so every
  size showed the same vial (GHK-Cu 100 mg showed the 50 mg label). `fromPcrProduct` now takes a size's own
  `sizes[].image` / `sizes[].coa_url` when PCR sends them (names asked of PCR's developer, 17 December 2026; not in
  the list yet), else the product's as before.
- **Why PCR refused: deals apply to exact names only.** The staging log (17 December 2026, the retry placed the
  order): `sent 200/88472 [GHK-CU 100mgx2@100]; pcr 180/79625 …; pricing.promoDiscount=20`, same exchange rate. The
  first quote, sent with our name "GHK-Cu 100 mg", priced it without the Deal of the Week; the order, sent with PCR's
  exact "GHK-CU 100mg", was checked with the $20 off. The 409 also has `errorCode` next to the sentence in `error`.
  The app now quotes a second time with PCR's exact names whenever they differ from ours, so the order goes in with
  the deal's total on the first try; the 409 retry stays as a fallback.
- **Peptides CR's real total, with its deal, before Place order.** The app can't price the deal itself (the deal's
  product names don't match the list's, and the "as low as" prices don't follow the volume tiers), so it asks PCR:
  `POST /api/orders/quote` (`netlify/functions/order-quote.ts`, 30 a minute, apart from the orders function's 5) runs
  the same checks as an order, except the research box, and answers with PCR's `dryRun` quote as lines
  (`pcrTotals` in `netlify/lib/pcrOrders.ts`): products (`subtotal`), the deal (`promoDiscount`, named after
  `data.promotion.deal.name_en/es` when `dealOffer` is set), the volume discount, shipping, points and credit, total.
  Lines that don't add up to PCR's total are left out. The checkout asks once the details are complete and again when
  the products, payment, points and credit or address change, and shows the lines in its existing totals box above
  Place order, whose button then carries the total; the placed order's summary shows the same lines. A quote needs a
  real phone number (checked 17 December 2026), so it can't be shown in the cart. UPD has no quote: no change there.
  Checked in a browser with a stand-in quote: "Products $200 · Deal of the Week −$20 · Shipping $0 · Total $180",
  "Place order · $180", asked again when the payment changed, no order placed.

## Orders tab shows only the signed-in account's orders (18 December 2026, on `staging`)

A Peptides CR Supabase admin signed in to the app and saw other customers' orders in Shop → Orders. The app read
`orders` with no filter and relied on row-level security, which lets an admin read every row. Now, on Peptides CR,
`fetchStoreOrders` (`src/lib/shop/storeOrders.ts`) adds `.eq('customer_user_id', <session user id>)`; with no user id
it reads nothing and the phone's own orders show instead. The column was found by name with the public key (PCR's
`orders` has `customer_user_id` and `customer_email`, and no `user_id`); that it holds the Supabase user id is
inferred from its name, to be confirmed on staging (the account's own orders still show). Orders placed before the
account existed (guest orders under the same email) won't show if their `customer_user_id` is empty. UPD is
unchanged (row-level security only) until its column is known. Account sync already filtered on `user_id`.
Checked: typecheck, lint, tests for both brands (the old `brands.test` failure on PCR only).

## Checked against Peptides CR's app doc (18 December 2026, on `staging`)

PCR's developer sent "Peptides CR app sign-up, login, orders and rewards" (a PDF, kept outside the repo): base URL
`https://catalog.peptidescostarica.net`, browser calls allowed from `app.peptidescostarica.net` and
`*--peptidescr.netlify.app`, PCR's own Supabase, and a Turnstile site key (never written here: it lives only in the PCR
site's Netlify `VITE_TURNSTILE_SITE_KEY`). The app already followed it for: sign-up and reset (paths, fields, `lang`,
Turnstile actions, the generic reply), login with Supabase (plus the captcha token PCR asked for on 28 November),
rewards (every number from `rules`, unavailable rewards can't be chosen: only free delivery on PCR now), invites
(`?invite=`, never `?ref=`, sent as `referralCode`), the order body and quote-then-order flow, the pay-card and
pay-bank links (never kept), and pay later. Changed:
- **Orders tab:** PCR's ownership rule is "a confirmed account with the same email as the order", so the filter from
  earlier today became `customer_user_id = <user id> OR customer_email = "<account email>"` (`pcrOwnerFilter`); an
  email with a quote or backslash falls back to the user id; nothing is read without a user id.
- **Pay later:** PCR's message is in `error` ("a message to show, Spanish and English"); `pickMessage` now reads it
  when it's a sentence, so the customer sees PCR's words instead of the app's generic "can't be paid here".
- **Sign-up:** PCR's empty phone is left out (`phone?`); passwords over 128 characters are refused in the form
  ("Use 128 characters or fewer"); `bot_check` and `rate_limited` without a message show the app's existing "security
  check didn't go through" / "too many tries" instead of "couldn't create the account" (`formProblemKey`, both forms).
- **Wrong password on PCR** adds: customers who only used the website's emailed code have no password yet and can
  make one with "Forgot password?" (the doc's heads-up).
- **Rewards switched off** (`enabled: false`): "Rewards are paused" now also says the kept balance (points, their
  value, credit), as the doc asks.
Not done: paying in colones (the doc allows `currency: CRC`), which would change the checkout. The doc's test account
has $100 credit and 5,000 points once signed up in the PCR app. Checked: typecheck, lint, tests for both brands (the
old `brands.test` failure on PCR only).

## UPD's real total before Place order (18 December 2026, on `staging`)

UPD's developer: "the price check is live". `POST /api/orders` with the order's body plus `dryRun: true` (only `items`
is required; signed in with `channel: "app"` and the Bearer token, the tier and rewards apply; the address gives live
shipping, card adds the card fee if one is set); nothing is saved, spent or sent. The reply is at the top level:
`{ ok, dryRun, totalUsd, shippingUsd, pricing: { subtotal, volumeDiscount, dealSaving, deal, promoDiscount, promoCode,
businessDiscount, shipping, protection, rewardsDiscount, giftCard, cardFee, total }, rewards, giftCard, items }`. Show
`totalUsd` as the total ("on big carts dealSaving can look odd"); placing sends the same body without dryRun and no
total. Errors as an order's (400 with field messages, 401).
- `/api/orders/quote` now quotes UPD too (`quoteUpdOrder`, `readUpdQuote` in `netlify/lib/checkout.ts`), with the body
  `buildStoreRequest` builds for the order plus `dryRun`. Lines: products, volume discount, the deal (by `pricing.deal`
  when it's a name), the promo code (new `promo` kind, "Promo code SAVE5"), other savings, points and credit
  (`rewardsDiscount`), shipping, the card fee (new `cardFee` row), total. Lines that don't add up to `totalUsd` are
  left out. A reply not marked `dryRun: true` is no quote and is logged (`upd-quote-not-dry-run`): it would mean UPD
  ignored the flag.
- The checkout asks on both brands now, in the same existing totals box; on UPD the promo code is sent with the quote
  and a new code asks again. A code UPD refuses leaves the estimate; placing the order shows UPD's message as before.
- Placing a UPD order is unchanged. The mock store answers `dryRun` in UPD's shape.
Checked: typecheck, lint, tests for both brands (the old `brands.test` failure on PCR only). Not clicked through in a
browser. **First staging check:** UPD has no sandbox, so after reaching checkout's last step once, confirm in UPD's
admin that no order was created.

## Peptides CR: the real total in the cart, and the promo code (18 December 2026, on `staging`)

PCR's developer: "PCR price check now works with just the cart. Send channel: "app", dryRun: true and only order.items
with the Bearer token, no name/phone/order number needed. Add payment_method, promo_code or redeem if the customer
picked them. Card fee (10% now) isn't in totalUsd, it's added on the card page."
- **The cart** (PCR only, approved by the user): signed in, the cart step asks `/api/orders/quote` with
  `{ cart: true, items, language }` and shows PCR's own totals (deal, volume discount, total) where "Estimated
  subtotal" was; the estimate stays while it loads or if PCR gives no total. Server: `parseCartQuote` in
  `netlify/lib/checkout.ts`; `buildPcrOrderBody` sends exactly `{ channel: 'app', dryRun: true, order: { items } }`,
  plus `payment_method`, `promo_code` and `redeem` when given. UPD refuses a cart quote (400). Client: `quoteCart`.
- **The promo code box on PCR too** (approved by the user): sent with the quote and the order as `order.promo_code`.
  The quote names it ("Promo code SAVE10") when PCR answers `promoApplied: true` and there's no deal; with both, one
  "Discount" line. **Inferences, to confirm with PCR:** that `promo_code` sits inside `order` (like `payment_method`),
  and that `promoDiscount`/`promoApplied` carry the code's saving.
- **The card fee** is not shown: the user chose to ask PCR to send it in the quote rather than hard-code 10%.
Checked: typecheck, lint, tests for both brands (the old `brands.test` failure on PCR only). Not clicked through in a
browser.

**21 December 2026, PCR's developer answered:**
- "the quote now has cardFee: { pct, feeUsd, feeCrc, totalUsd, totalCrc, applies }. applies is true when payment_method
  is card. Card is charged in USD, so cardFee.totalUsd is the exact one." The checkout, the placed order and its result
  now show a "Card fee" line and `cardFee.totalUsd` as the total when it applies and adds up (`pcrCardFee` in
  `netlify/lib/pcrOrders.ts`). The order still sends PCR `pricing.totalUsd` (without the fee), as before. Read at the
  quote's top level, or in `pricing` (where it sits wasn't said).
- "yes order.promo_code is right. If the code wins you get pricing.promoApplied: true and the saving in
  pricing.promoDiscount. With a deal running too, the bigger saving wins, never both. If the deal wins, promoApplied is
  false and promoDiscount shows the deal's saving. A bad code gives a 400." So `promoApplied: true` is always the
  code's line (named by the code), otherwise the deal's. A bad code: the quote has no total (the estimate stays), and
  Place order shows PCR's message; nothing is placed.
- PCR gave a test code (5%, until 25 December; not written here). Quotes don't use it up, but staging uses PCR's live
  database: an order placed with it is a real order.
Checked: typecheck, lint, tests for both brands (the old `brands.test` failure on PCR only), both builds.

## The promo code checked while typing, and why a code wasn't used (21 December 2026, on `staging`)

Approved by the user: a wrong code shows the store's message under the code box while typing, not only at Place
order; and when PCR's deal beats the code (PCR's rule, "the bigger saving wins, never both"), a line under the box
says so. The user kept PCR's rule rather than asking PCR to stack the two.
- **A wrong code:** PCR's 400 body for a bad code wasn't shown, so the app doesn't read it for a code. Instead, when a
  quote with a code is refused with a 400, `/api/orders/quote` asks again without the code; if that one is priced, the
  code was the problem: it answers `{ ok: true, totals, promo: { status: 'refused', message } }` (the totals without
  the code, the store's message when it sent one, else "{{store}} didn't accept this code…"). Both stores (UPD's 400
  has field messages). A 429, another 4xx, or a second refusal says nothing about the code. With a refused code, Place
  order goes back to the code box instead of sending.
- **The deal won:** PCR's quote with a code, `promoApplied` false and `dealOffer` set: `promo: { status:
  'deal-better', deal }`, shown as "Your code isn't used on this order: “Deal of the Week” saves you more." It doesn't
  stop the order.
- The hint under the box now says the store checks the code and shows its saving in the total.
Checked: typecheck, lint, tests for both brands (the old `brands.test` failure on PCR only). Not clicked through in a
browser.

## The store's offers in the Shop (23 December 2026, on `staging`)

Asked for by the user: discounts shown as the stores' sites show them. Only the store's own numbers are shown.
- **Peptides CR's list** now has `data.promotion` (the deal with `headline`, `note`, `starts_at`/`ends_at`,
  `spend_tiers`; and `volume_tiers`) and `as_low_as` on each size. On 23 December all 91 priced sizes matched: the
  price per vial at 10 vials, with the better of the deal and the volume discount. BAC water has none.
- **The Shop:** a deal banner above the search, only between its start and end; "As low as $105 / vial" under the
  price on cards and the product sheet; the volume tiers on the sheet. One vial still costs the full price, so that
  price isn't struck through. Once a cached list's deal is over, its "as low as" prices are left out too.
- **USA Peptide Depot:** its sale prices were already struck through. Its cards say "As low as … at 10+", but its list has
  no volume tiers to read (`bulk_pricing` is empty on 35 of 41 products and out of date on others), so nothing is shown.
  `readPromotion` and `as_low_as` are read for UPD too: they show as soon as its list sends them in PCR's shape.
Checked: typecheck, lint, tests for both brands (the old `brands.test` failure on PCR only), and the PCR Shop at phone
width in English and Spanish with PCR's live list.

## UPD checkout: one line for the deal (24 December 2026, on `staging`)

UPD's quote splits a winning deal in two: `volumeDiscount`, then `dealSaving`, the extra on top of it. Ten vials at $79
showed "Volume discount -$158" and "Christmas -$42". The store gives one or the other, never both, so when there is a
`dealSaving` the app now shows their sum as the deal's line (-$200). With none, the volume discount shows alone. The
total is unchanged (`totalUsd`).

## UPD live card payments: the new payment page (24 December 2026, on `staging`)

The first live card order seen got no Pay now: UPD's `/api/checkout/card` answered (`mode: "live"`), but its link was on
`dashboard.givver.cards`, not on the store or ChargX, so `isAllowedPaymentUrl` dropped it. `givver.cards` and its
subdomains are now allowed, for UPD only. The page opens in the browser, not in the app's payment sheet. UPD's developer confirmed (24 December): cards are taken by Givver, which picks the address; bank transfers use
ChargX; they will say before changing payment company.
- **Paid status:** ChargX doesn't report Givver's payments, so UPD adds our same webhook address (`/api/chargx-webhook`,
  `payment.succeeded`) on Givver too. Givver signs the same way with its own secret, `GIVVER_WEBHOOK_SECRET` (udpapp,
  Production); an event signed with either secret is accepted. Until it's set, card orders aren't marked `paymentTracked`:
  the app says the receipt comes by email.
- Website payments arrive there too: only their order number and time are kept, and nothing asks about them.
A refused link's log line now gives its host (never its path or query).

## Code clean-up and checks before going live (24 December 2026)

Asked for: best practices, no dead code, efficient code, and rules that keep bugs off the live apps. No change to how
orders, prices or payments work; every screen was compared before and after, pixel for pixel, on both brands.

- **Removed:** about 40 unused or test-only functions, 4 files, 4 strings and 4 packages. `export` only where another file
  uses the name.
- **Shared:** `src/lib/untrusted.ts` (checks for outside data, app and functions) and `netlify/lib/storeAnswers.ts`. The import
  loops left are types only, gone from the build. `toIsoDate` stays in two places on purpose: only one throws on a bad date.
- **Splash:** `BootSplash` is used again while settings load. A merge on 26 October had dropped it, so the app flashed blank.
- **Crash screen:** `ErrorBoundary`: a message and Reload instead of an empty page.
- **Screens load on demand** (`lazyScreen`), except Home and Today; the rest load 1.5 seconds after the app opens. A file gone
  after an update reloads the app once (`reloadOnce`), then the crash screen, never a loop. The start is about 23% smaller
  (UPD: 348 KB to 267 KB compressed).
- **Rules:** lint now fails on a forgotten `await`, an unhandled `switch` case, `any` and `==`.
- **Headers** (`netlify.toml`): only our own pages may show the app in a frame. If a store ever wants to embed the app in its
  website, `frame-ancestors` must name that site.
- **Browser tests** (`e2e/`): both built apps, signed in with a made-up session, `STORE_CHECKOUT_MOCK=offline`, every other site
  blocked. No real store is reached.
- **GitHub** (`.github/workflows/checks.yml`): the same checks on every pull request. `npm run check` runs them here.
- **Local builds:** `.env` can set `VITE_BRAND`, which wins over `--mode`. Set `VITE_BRAND` in the shell to be sure which app is
  built.
- **Left as they are:** the large files (the checkout sheet, the protocols screen, the order function). Development tools
  have known vulnerabilities (`npm audit`); what customers download has none (`npm audit --omit=dev`).
- **Working with Claude Code:** `CLAUDE.md`, `.claude/skills/verify` and `docs/PRODUCT.md`, `DESIGN.md`, `SECURITY.md` hold the
  rules already agreed. Keep them short; a correction made twice belongs there.

## The store's reason for refusing an order shows at once (24 December 2026, on `staging`)

UPD refuses bac water on its own below its minimum (found on live: `/api/orders/quote` answered 422). The checkout dropped
the message and kept the estimate, so the reason only showed after Place order. Now a refused quote's message shows above
the button on every checkout step, in the existing error style, and goes when the cart is fixed. The words are the
store's; nothing about the minimum is in our code. A 429's message is left out: it says nothing about the order.

## Product pages (24 December 2026)

Asked for by the owner, like the stores' own product pages: a product in the Shop opens a page instead of a sheet
(`src/components/shop/ProductPage.tsx`; `{ tab: 'shop', product }` in `src/lib/pages.ts`). The Shop stays mounted, so back
returns to the list with its search and position.
- **Quantities** are 1 and each of the store's `volumeTiers` (`lotsFor`), only on products with an "as low as" price. The
  week's deal isn't counted in; checkout's price check has the last word.
- **Overview, specifications, storage and lab report** show only when the store sends them. UPD's `/api/products` has
  `specs`, `storage`, `purity`, `appearance`, `molar_mass`, `formula`, `cas_number` and `sequence` (read by `readSpecs`).
  Peptides CR's has none of them; it would send the same names plus `specs_es` / `storage_es`. A purity that isn't a
  percentage is left out: UPD has "9" (AOD9604), "71.83 mg" (a blend) and "16004 IU" (HCG).
- **Left out**, as the stores don't send them to the app: reviews, "ordered together", the lab video.
- 38 of Peptides CR's 86 descriptions use dosing-type words (daily subcutaneous use, insulin syringes); for PCR to reword.
- **Back's scroll position:** the browser's own scroll restoring undid the app's on the phone's back button, on every
  screen. It's off now (`src/main.tsx`).

GitHub's checks now run on pull requests, and once on `main` after a merge, no longer on every push to `staging`; the
installed packages are kept between runs.

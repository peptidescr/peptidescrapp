# Design

The client's designs are approved. Follow what's there; a new look, layout or wording needs the owner's yes first.

- **Phone first:** design at 375 px. Everything tappable is at least 44 px.
- **Brand:** colours and fonts come from `src/brand/<brand>/`. Use the tokens (`bg-primary`, `text-muted-foreground`), never a
  colour written in a component. Check both brands, light and dark.
- **Reuse** `src/components/ui` before making a new component.
- **Words:** short and plain, from `src/locales`, in both languages. Spanish runs longer: check that it fits.
- **When something fails,** say what happened and what to do next. Never a blank screen or a silent button.
- **Accessible:** real buttons and labels, focus that shows, errors next to their field.

**Code:** the server's logic is in `netlify/lib`, with thin files in `netlify/functions`. Logic lives in `src/lib` with tests
beside it; screens stay thin. Data from outside goes through the checks in `src/lib/untrusted.ts` first.

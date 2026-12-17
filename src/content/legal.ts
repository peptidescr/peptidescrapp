/**
 * Legal copy, per brand (see src/brand/brands.ts).
 *
 * USA Peptide Depot's seller notice was re-sourced for the September 2026
 * rebrand from their own site (usapeptidedepot.com), whose entry gate states
 * products are "supplied strictly for in-vitro laboratory research by
 * qualified institutions, universities and licensed laboratory personnel,"
 * "NOT for human consumption, clinical use, or veterinary application," and
 * requires the visitor to represent "an institution, university, corporate
 * R&D facility, or qualified researcher."
 *
 * Peptides Costa Rica's seller notice sticks to what their own site
 * (peptidescostarica.net) states: products are "research use only, not for
 * human or veterinary use." Before the rebrand this app only ever had
 * placeholder legal text for them, so this wording is new — it needs the
 * same lawyer review as USA Peptide Depot's before that site ships.
 *
 * The rest (what the app is, what it stores, what it isn't) is the same for
 * both brands, with only the names filled in. This app is a personal
 * record-keeping tool that helps someone organize schedules and do
 * reconstitution arithmetic for choices they have already made — it is not
 * medical guidance, and this text says so plainly, but it doesn't attribute
 * anything to either seller beyond what their own site actually says. The
 * underlying tension between those notices and an app that helps track
 * personal use is real and is the client's to resolve with their own
 * lawyer, not something drafted here can paper over. Ship only after that
 * review.
 *
 * Kept out of the normal i18n locale files on purpose — legal text has its
 * own review/versioning cadence, separate from ordinary product copy.
 *
 * Bump a brand's LEGAL_VERSION whenever its wording changes so re-acceptance
 * is enforced (Settings.legalAcceptedVersion is compared against this).
 * November 2026: both bumped (Peptides CR 4 → 5, USA Peptide Depot 3 → 6, so
 * neither reuses a number the other brand has shipped) for
 * the store connection: what an order sends to the store, that cards are paid
 * on the provider's page, what the app keeps on the device, and where points
 * and credit come from. Like the rest, it needs the client's lawyer's review
 * (the proposal excludes legal review). The two brands' numbers stay apart, so
 * an install that accepted a different brand's text on the same origin (e.g.
 * if a domain is ever repointed) is asked again.
 * December 2026: both bumped again (Peptides CR 5 → 7, USA Peptide Depot 6 → 8)
 * because signed-in customers' tracking data is now saved to their store
 * account unless they turn off "Save my data to my account"
 * (src/lib/store/accountSync.ts); the terms no longer say it stays only on the
 * device or is never shared with the store. Then, before 7 and 8 went live, the
 * whole app was put behind the store sign-in (email and password, or Google),
 * so the terms say an account is required; no further bump, as 7 and 8 had
 * only been on staging.
 */
import type { Locale } from '../lib/units'

interface LegalText {
  disclaimerTitle: string
  disclaimerBody: string
  termsTitle: string
  termsBody: string
  acceptCta: string
}

interface LegalNames {
  /** The seller, in prose ("una declaración de …"). */
  seller: string
  /** What the app calls itself inside the legal text ("… (esta aplicación)"). */
  app: string
  sellerNotice: Record<Locale, string>
}

function buildLegal({ seller, app, sellerNotice }: LegalNames): Record<Locale, LegalText> {
  return {
    'es-CR': {
      disclaimerTitle: 'Aviso legal',
      disclaimerBody: `${sellerNotice['es-CR']}\n\n${app} (esta aplicación) es una herramienta personal de organización: te ayuda a llevar el registro de horarios y a calcular la matemática de una reconstitución (cuánto diluyente agregar y cuánto extraer) para decisiones que vos ya tomaste por tu cuenta. Nada en esta aplicación —incluidas las plantillas de protocolo, sus dosis de ejemplo, ni los resultados de la calculadora— constituye asesoría médica, una recomendación de uso, ni una declaración de ${seller} sobre el uso personal o humano de sus productos. Vos sos la única persona responsable de qué compuestos usás, en qué cantidad y con qué frecuencia. Consultá a un profesional de la salud calificado antes de usar cualquier compuesto.`,
      termsTitle: 'Términos de uso',
      termsBody: `Para usar ${app} necesitás una cuenta de ${seller}: entrás con el correo y la contraseña de tu cuenta de ${seller}, o con tu cuenta de Google a través del inicio de sesión de ${seller}, y la sesión queda iniciada en este dispositivo hasta que la cerrés. Tus protocolos, dosis registradas y ajustes se guardan en este dispositivo y también en tu cuenta de ${seller} cada vez que cambian; lo guardado ahí reemplaza lo que hay en un dispositivo cuando iniciás sesión en él, o cuando es más reciente, salvo que desactivés «Guardar mis datos en mi cuenta» (Ajustes → Cuenta de ${seller}); ${seller} guarda esa copia según sus propias políticas. Aparte de eso, no hay copia en un servidor a menos que instales la aplicación y actives las notificaciones, en cuyo caso este dispositivo envía a nuestro servidor una dirección de notificaciones anónima, el idioma de la aplicación y las horas de tus próximos recordatorios —nunca el nombre de un compuesto ni una dosis— para poder avisarte incluso con la aplicación cerrada y enviarte ofertas y novedades de ${seller}; desactivar las notificaciones de la aplicación en tu dispositivo detiene ambas cosas (más detalle en Ajustes → Notificaciones). Si comprás en la aplicación, tu nombre, teléfono, correo, dirección de entrega y los productos que elegís se envían a través de nuestro servidor a ${seller} para hacer el pedido, junto con los puntos o el crédito que apliques y los permisos de contacto que marques; desde ese momento ${seller} maneja el pedido, sus correos y tus datos según sus propias políticas. Los pagos con tarjeta se hacen en la página del proveedor de pagos, nunca se escriben en esta aplicación. La aplicación guarda tus datos y tu último pedido en este dispositivo para completar el próximo (podés olvidarlos al pagar). Tus puntos, crédito y referidos vienen de ${seller}. Hacer respaldos periódicos (Ajustes → Respaldo) es tu responsabilidad; desinstalar la aplicación, borrar los datos del navegador o perder el dispositivo elimina de forma permanente la información que hay en él, salvo lo guardado en tu cuenta de ${seller}. El catálogo de compuestos y las plantillas de protocolo son contenido informativo, no dosis clínicamente validadas. Al usar esta aplicación aceptás este aviso legal y estos términos.`,
      acceptCta: 'Entiendo y acepto',
    },
    en: {
      disclaimerTitle: 'Legal disclaimer',
      disclaimerBody: `${sellerNotice.en}\n\n${app} (this app) is a personal organizing tool: it helps you keep track of schedules and do reconstitution arithmetic (how much diluent to add and how much to draw) for decisions you have already made on your own. Nothing in this app — including protocol templates, their example doses, or the calculator's results — is medical advice, a recommendation to use anything, or a statement by ${seller} about personal or human use of its products. You are solely responsible for what you choose to use, in what amount, and how often. Consult a qualified healthcare professional before using any compound.`,
      termsTitle: 'Terms of use',
      termsBody: `Using ${app} requires a ${seller} account: you sign in with your ${seller} account's email and password, or with your Google account through ${seller}'s sign-in, and you stay signed in on this device until you sign out. Your protocols, logged doses and settings are stored on this device and are also saved to your ${seller} account each time they change; what is saved there replaces what's on a device when you sign in on it, or when it's newer, unless you turn off "Save my data to my account" (Settings → ${seller} account); ${seller} keeps that copy under its own policies. Apart from that, nothing is copied to a server unless you install the app and turn on notifications, in which case this device sends our server an anonymous notification address, the app's language and the times of your upcoming reminders, never a compound name or dose, so you can be reminded even with the app closed and receive ${seller}'s offers and news; turning off the app's notifications on your device stops both (see Settings → Notifications for detail). If you shop in the app, your name, phone, email, delivery address and the products you choose are sent through our server to ${seller} to place the order, along with any points or credit you apply and the contact choices you tick; from then on ${seller} handles the order, its emails and your data under its own policies. Card payments are made on the payment provider's page and are never typed into this app. The app keeps your details and your last order on this device to fill in your next order (you can forget them at checkout). Your points, credit and referrals come from ${seller}. Backing up regularly (Settings → Backup) is your own responsibility; uninstalling the app, clearing your browser data, or losing the device deletes the information on it permanently, except what was saved to your ${seller} account. The compound catalogue and protocol templates are informational content, not clinically validated doses. By using this app you accept this disclaimer and these terms.`,
      acceptCta: 'I understand and agree',
    },
  }
}

// A literal VITE_BRAND ternary with each brand's text inline in its own
// branch, so the bundler drops the other brand's text outright — see
// src/brand/index.ts.
const LEGAL =
  import.meta.env.VITE_BRAND === 'pcr'
    ? {
        version: 7,
        content: buildLegal({
          seller: 'Peptides Costa Rica',
          app: 'Peptides CR',
          sellerNotice: {
            'es-CR':
              'Los productos de Peptides Costa Rica se ofrecen exclusivamente para uso en investigación. No están destinados al uso humano ni veterinario.',
            en: "Peptides Costa Rica's products are sold for research use only. They are not intended for human or veterinary use.",
          },
        }),
      }
    : {
        version: 8,
        content: buildLegal({
          seller: 'USA Peptide Depot',
          app: 'UPD',
          sellerNotice: {
            'es-CR':
              'Los productos de USA Peptide Depot se ofrecen exclusivamente para investigación de laboratorio in vitro, dirigidos a instituciones, universidades, centros de investigación y desarrollo corporativos y personal de laboratorio calificado. No están destinados al consumo humano, uso clínico diagnóstico ni uso veterinario, y son solo para uso de laboratorio e investigación.',
            en: "USA Peptide Depot's products are supplied strictly for in-vitro laboratory research, intended for institutions, universities, corporate R&D facilities and qualified researchers. They are not intended for human consumption, clinical diagnostic use, or veterinary application, and are for laboratory and research use only.",
          },
        }),
      }

export const LEGAL_VERSION = LEGAL.version
export const LEGAL_CONTENT = LEGAL.content

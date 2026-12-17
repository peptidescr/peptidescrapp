/**
 * The sign-in onboarding's words, per brand, exactly as the client's designs give them (December 2026): USA Peptide
 * Depot in English, Peptides Costa Rica in Spanish. The figures on the slides ($45, +250, 35%, $129, +$15) are the
 * designs' illustrations, not anyone's account; the welcome screen shows the customer's real credit instead
 * (src/components/welcome/WelcomeOnboarding.tsx).
 *
 * One change from the designs, for accuracy: the fourth slide's "Restock alerts" (the app has none) is "Dose
 * reminders", which the app has, keeping the design's bell icon and colours.
 *
 * Words the designs don't have (the store's required sign-up fields, errors, "check your email") come from the
 * locale files (signIn.*), in the app's language.
 *
 * A literal VITE_BRAND ternary with each brand's text inline, so the bundler drops the other brand's (see
 * src/brand/index.ts).
 */

/** A headline: `before`, then a line break when `br`, then the highlighted `em`. */
export interface Headline {
  before: string
  em: string
  br: boolean
}

export interface WelcomeCopy {
  skip: string
  slides: {
    one: { credit: string; points: string; memberPrices: string; memberPricesSub: string; freeShipping: string; freeShippingSub: string; title: Headline; body: string }
    two: { memberPrice: string; was: string; deals: string; pointsEarned: string; onThisOrder: string; early: string; title: Headline; body: string }
    three: { credit: string; fromLastOrder: string; freeShipping: string; zero: string; unlocked: string; tracked: string; title: Headline; body: string }
    four: { tools: [string, string][]; title: Headline; body: string }
  }
  next: string
  getStarted: string
  haveAccount: string
  fine: string
  auth: {
    signUpTitle: string
    signUpSub: string
    logInTitle: string
    logInSub: string
    perks: [string, string, string]
    google: string
    or: string
    email: string
    password: string
    createAccount: string
    logIn: string
    toLogIn: [string, string]
    toSignUp: [string, string]
  }
  done: { gift: string; creditAdded: string; welcome: string; start: string }
}

export const WELCOME: WelcomeCopy =
  import.meta.env.VITE_BRAND === 'pcr'
    ? {
        skip: 'Saltar',
        slides: {
          one: {
            credit: 'Saldo a favor',
            points: 'Puntos',
            memberPrices: 'Precios de miembro',
            memberPricesSub: 'Hasta 35% menos',
            freeShipping: 'Envío gratis',
            freeShippingSub: 'Desbloqueado para miembros',
            title: { before: 'Tu investigación,', em: 'por menos', br: true },
            body: 'La app exclusiva para miembros de Peptides Costa Rica. Saldo, puntos, precios de miembro y tus herramientas en un solo lugar.',
          },
          two: {
            memberPrice: 'Precio de miembro',
            was: '$129',
            deals: 'Ofertas solo para miembros',
            pointsEarned: 'Puntos ganados',
            onThisOrder: 'en este pedido',
            early: 'Acceso anticipado',
            title: { before: 'Gana puntos.', em: 'Paga menos.', br: true },
            body: 'Cada pedido suma puntos, y los miembros ven ofertas que el público nunca ve.',
          },
          three: {
            credit: 'Saldo a favor',
            fromLastOrder: '+$15 de tu último pedido',
            freeShipping: 'Envío gratis',
            zero: '$0',
            unlocked: 'Desbloqueado',
            tracked: 'Envío con seguimiento a todo Costa Rica',
            title: { before: 'Saldo en tu ', em: 'billetera', br: false },
            body: 'Tu saldo se descuenta de tu próximo pedido, y como miembro desbloqueas el envío gratis.',
          },
          four: {
            tools: [
              ['Calculadora de concentración', 'Reconstitución en segundos'],
              ['Certificados de análisis', 'Resultados de cada lote'],
              ['Repetir pedido en 1 toque', 'Tus pedidos guardados'],
              ['Recordatorios de dosis', 'A tiempo, siempre'],
            ],
            title: { before: 'Tus herramientas,', em: 'en tu bolsillo', br: true },
            body: 'Todo lo que usan los investigadores, a un toque.',
          },
        },
        next: 'Continuar',
        getStarted: 'Empezar',
        haveAccount: 'Ya tengo cuenta',
        fine: 'Solo para investigación de laboratorio. Mayores de 18.',
        auth: {
          signUpTitle: 'Crea tu cuenta',
          signUpSub: 'Solo para miembros. Toma 10 segundos.',
          logInTitle: 'Bienvenido de nuevo',
          logInSub: 'Inicia sesión para ver tu saldo y precios de miembro.',
          perks: ['Saldo a favor', 'Envío gratis', 'Precios de miembro'],
          google: 'Continuar con Google',
          or: 'o con tu correo',
          email: 'Correo',
          password: 'Contraseña',
          createAccount: 'Crear cuenta',
          logIn: 'Iniciar sesión',
          toLogIn: ['¿Ya eres miembro? ', 'Inicia sesión'],
          toSignUp: ['¿Nuevo aquí? ', 'Crea una cuenta'],
        },
        done: { gift: 'Regalo de bienvenida', creditAdded: 'Saldo agregado a tu billetera', welcome: 'Bienvenido', start: 'Empezar a comprar' },
      }
    : {
        skip: 'Skip',
        slides: {
          one: {
            credit: 'Store credit',
            points: 'Points',
            memberPrices: 'Member prices',
            memberPricesSub: 'Up to 35% off',
            freeShipping: 'Free shipping',
            freeShippingSub: 'Unlocked for members',
            title: { before: 'Your research,', em: 'for less', br: true },
            body: 'The members-only USA Peptide Depot app. Credit, points, member prices and your lab tools in one place.',
          },
          two: {
            memberPrice: 'Member price',
            was: '$129',
            deals: 'Members-only deals',
            pointsEarned: 'Points earned',
            onThisOrder: 'on this order',
            early: 'Early access',
            title: { before: 'Earn points.', em: 'Pay less.', br: true },
            body: 'Every order earns points, and members see deals the public never does.',
          },
          three: {
            credit: 'Store credit',
            fromLastOrder: '+$15 from your last order',
            freeShipping: 'Free shipping',
            zero: '$0',
            unlocked: 'Unlocked',
            tracked: 'Tracked shipping across the USA',
            title: { before: 'Credit in your ', em: 'wallet', br: false },
            body: 'Store credit comes off your next order, and free shipping unlocks as a member.',
          },
          four: {
            tools: [
              ['Concentration tool', 'Reconstitution math in seconds'],
              ['COA database', 'Batch results for every vial'],
              ['1-tap reorder', 'Your past orders, saved'],
              ['Dose reminders', 'On schedule, every time'],
            ],
            title: { before: 'Your lab tools,', em: 'in your pocket', br: true },
            body: 'Everything researchers use, one tap away.',
          },
        },
        next: 'Continue',
        getStarted: 'Get started',
        haveAccount: 'I already have an account',
        fine: 'For laboratory research use only. 21+.',
        auth: {
          signUpTitle: 'Create your account',
          signUpSub: 'Members only. Takes 10 seconds.',
          logInTitle: 'Welcome back',
          logInSub: 'Log in to see your credit and member prices.',
          perks: ['Store credit', 'Free shipping', 'Member prices'],
          google: 'Continue with Google',
          or: 'or with email',
          email: 'Email',
          password: 'Password',
          createAccount: 'Create account',
          logIn: 'Log in',
          toLogIn: ['Already a member? ', 'Log in'],
          toSignUp: ['New here? ', 'Create an account'],
        },
        done: { gift: 'Welcome gift', creditAdded: 'Store credit added to your wallet', welcome: 'Welcome', start: 'Start shopping' },
      }

/** The designs' logo for each brand's onboarding (public/<brand>/brand). */
export const WELCOME_LOGO: { src: string; alt: string } =
  import.meta.env.VITE_BRAND === 'pcr'
    ? { src: '/brand/onboarding-logo.jpg', alt: 'Peptides Costa Rica' }
    : { src: '/brand/onboarding-logo.png', alt: 'USA Peptide Depot' }

// Everything that differs between Zippy cities lives here. The city is picked at
// build time with NEXT_PUBLIC_CITY (set it in the Vercel project's env vars).
// Unset or unknown → Tarikere, so the original site behaves exactly as before.

export type CityConfig = {
  slug: 'tarikere' | 'kadur'
  name: string
  state: string
  siteUrl: string
  supportEmail: string
  // 10 digits, no country code
  supportWhatsapp: string
  // Where riders' UPI QR payments go. Leave empty to hide the QR / online option.
  upiId: string
  upiName: string
  // true  → UPI/card pays the whole order online.
  // false → UPI/card pays 50% online and 50% cash on delivery.
  fullOnlinePayment: boolean
  // ISO time (with offset) before which customers see a "coming soon" lock screen. null = already open.
  launchAt: string | null
  // ISO time until which online (Cashfree) payment is switched off: customers pay the delivery partner
  // by UPI or cash on arrival instead. null = online payment normal.
  onlinePausedUntil: string | null
}

export function onlinePaymentPaused(c: { onlinePausedUntil: string | null }): boolean {
  return !!c.onlinePausedUntil && Date.now() < new Date(c.onlinePausedUntil).getTime()
}

const CITIES: Record<CityConfig['slug'], CityConfig> = {
  tarikere: {
    slug: 'tarikere',
    name: 'Tarikere',
    state: 'Karnataka',
    siteUrl: 'https://www.zippytarikere.com',
    supportEmail: 'zippytarikere@gmail.com',
    supportWhatsapp: '8277802605',
    upiId: 'Q072600719@ybl',
    upiName: 'Zippy',
    fullOnlinePayment: false,
    launchAt: null,
    onlinePausedUntil: null,
  },
  kadur: {
    slug: 'kadur',
    name: 'Kadur',
    state: 'Karnataka',
    siteUrl: 'https://www.zippykadur.in',
    supportEmail: 'zippykadur@gmail.com', // TODO: confirm Kadur support email
    supportWhatsapp: '8277802605', // TODO: confirm Kadur support WhatsApp number
    upiId: 'paytm.s4bj94k@pty',
    upiName: 'Sahil Pasha',
    fullOnlinePayment: true,
    launchAt: '2026-12-26T11:50:00+05:30',
    onlinePausedUntil: '2026-12-27T00:00:00+05:30', // today only: pay the delivery partner by UPI/cash
  },
}

const key = (process.env.NEXT_PUBLIC_CITY ?? 'tarikere').toLowerCase() as CityConfig['slug']

export const CITY: CityConfig = CITIES[key] ?? CITIES.tarikere

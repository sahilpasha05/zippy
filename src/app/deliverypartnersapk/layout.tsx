import type { Metadata } from 'next'

// Private page for delivery partners: kept out of Google.
export const metadata: Metadata = {
  title: 'Zippy Delivery app',
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

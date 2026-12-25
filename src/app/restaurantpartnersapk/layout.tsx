import type { Metadata } from 'next'

// Private page for partner restaurants: kept out of Google.
export const metadata: Metadata = {
  title: 'Zippy Restaurant app',
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

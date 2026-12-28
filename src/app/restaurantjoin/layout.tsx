import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'List your restaurant on Zippy',
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

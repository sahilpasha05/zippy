'use client'

import { useEffect } from 'react'
import { loadMenu } from '@/lib/restaurantMenu'
import { loadCategory } from '@/lib/groceryCategory'

// Starts loading a restaurant menu or grocery category as soon as its link is
// pressed, a moment before the page opens. A press that turns into a scroll is
// cancelled by the browser inside the delay, so scrolling loads nothing.
const DELAY_MS = 80

export default function PrefetchOnTouch() {
  useEffect(() => {
    let timer: number | undefined
    const cancel = () => window.clearTimeout(timer)
    const press = (e: PointerEvent) => {
      cancel()
      // Links, and buttons that open a page themselves and say which in data-prefetch.
      const link = (e.target as Element | null)?.closest?.('a[href], [data-prefetch]')
      if (!link) return
      const href = link.getAttribute('data-prefetch') ?? (link as HTMLAnchorElement).href
      const match = new URL(href, location.origin).pathname.match(/^\/(restaurants|essentials)\/([^/]+)$/)
      if (!match) return
      const [, kind, slug] = match
      timer = window.setTimeout(() => {
        (kind === 'restaurants' ? loadMenu(slug) : loadCategory(slug)).catch(() => {})
      }, DELAY_MS)
    }
    document.addEventListener('pointerdown', press, { passive: true })
    document.addEventListener('pointercancel', cancel, { passive: true })
    return () => {
      cancel()
      document.removeEventListener('pointerdown', press)
      document.removeEventListener('pointercancel', cancel)
    }
  }, [])
  return null
}

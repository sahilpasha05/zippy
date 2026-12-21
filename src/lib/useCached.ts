'use client'

import { useEffect, useState } from 'react'
import { peekCache } from '@/lib/pageCache'

/**
 * Data for a page: the saved copy at once if there is one, then the latest.
 * `load` must go through loadCached with the same key.
 */
export function useCached<T>(key: string, load: () => Promise<T>): { data: T | undefined; loading: boolean } {
  const [result, setResult] = useState<{ key: string; data?: T; failed?: boolean }>()

  useEffect(() => {
    let stale = false
    load().then(
      (data) => { if (!stale) setResult({ key, data }) },
      () => { if (!stale) setResult({ key, failed: true }) },
    )
    return () => { stale = true }
  // `load` is fully described by `key`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const mine = result?.key === key ? result : undefined
  const data = mine?.data ?? peekCache<T>(key)
  return { data, loading: data === undefined && !mine?.failed }
}

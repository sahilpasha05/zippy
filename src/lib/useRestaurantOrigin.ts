'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { LatLng } from '@/lib/deliveryZones'

const cache = new Map<string, LatLng | null>()

// Where a restaurant is on the map (null if it has no pin), for per-km delivery pricing.
export function useRestaurantOrigin(restaurantId: string | null): LatLng | null {
  const [origin, setOrigin] = useState<LatLng | null>(restaurantId ? cache.get(restaurantId) ?? null : null)
  useEffect(() => {
    if (!restaurantId) { setOrigin(null); return }
    if (cache.has(restaurantId)) { setOrigin(cache.get(restaurantId) ?? null); return }
    let alive = true
    createClient().from('restaurants').select('latitude, longitude').eq('id', restaurantId).maybeSingle()
      .then(({ data }) => {
        const lat = Number(data?.latitude), lng = Number(data?.longitude)
        const pin = data && data.latitude != null && data.longitude != null && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
        cache.set(restaurantId, pin)
        if (alive) setOrigin(pin)
      })
    return () => { alive = false }
  }, [restaurantId])
  return origin
}

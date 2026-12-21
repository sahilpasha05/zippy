'use client'

import { sortRestaurantsForDisplay } from '@/lib/restaurantOrder'
import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import RestaurantCard from '@/components/RestaurantCard'

type Restaurant = {
  id: string
  name: string
  slug: string
  cuisine: string[]
  rating: number
  rating_count: number
  distance: number | null
  delivery_time: number
  is_open: boolean
  cover_url: string | null
  logo_url: string | null
  min_order: number
}

function RestaurantSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-[#E5E7EB] overflow-hidden animate-pulse">
      <div className="h-40 bg-[#F3F4F6]" />
      <div className="p-4 space-y-3">
        <div className="flex gap-3">
          <div className="w-10 h-10 bg-[#F3F4F6] rounded-xl shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-4 bg-[#F3F4F6] rounded w-3/4" />
            <div className="h-3 bg-[#F3F4F6] rounded w-1/2" />
          </div>
        </div>
        <div className="h-3 bg-[#F3F4F6] rounded" />
      </div>
    </div>
  )
}

export default function FeaturedRestaurants() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('restaurants')
      .select('id, name, slug, cuisine, rating, rating_count, distance, delivery_time, is_open, cover_url, logo_url, min_order')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .then(({ data }) => {
        if (data) setRestaurants(sortRestaurantsForDisplay(data as Restaurant[]).slice(0, 4))
        setLoading(false)
      })
  }, [])

  if (!loading && restaurants.length === 0) return null

  return (
    <section>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-[22px] font-[800] text-[#111827] tracking-tight" style={{ fontWeight: 800 }}>
            Top restaurants nearby
          </h2>
          <p className="text-[13px] text-[#6B7280] mt-0.5">
            {loading ? 'Loading…' : `${restaurants.length} restaurants delivering to you`}
          </p>
        </div>
        <Link href="/restaurants" className="flex items-center gap-1 text-[13.5px] font-[600] text-[#16A34A] hover:text-[#15803D] transition-colors" style={{ fontWeight: 600 }}>
          View all <ChevronRight className="w-4 h-4" />
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {loading
          ? [...Array(4)].map((_, i) => <RestaurantSkeleton key={i} />)
          : restaurants.map((r) => <RestaurantCard key={r.id} r={r} />)}
      </div>
    </section>
  )
}

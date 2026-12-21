'use client'

import { useState, useEffect, useRef } from 'react'
import { Search, ChevronRight, Filter } from 'lucide-react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import Navbar from '@/components/layout/Navbar'
import { sortRestaurantsForDisplay } from '@/lib/restaurantOrder'
import CartSidebar from '@/components/layout/CartSidebar'
import ViewCartBar from '@/components/layout/ViewCartBar'
import { createBrowserClient } from '@supabase/ssr'
import SiteFooter from '@/components/layout/SiteFooter'
import { CITY } from '@/lib/city'
import RestaurantCard from '@/components/RestaurantCard'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

const CUISINES = ['All', 'Biryani', 'Pizza', 'South Indian', 'Chinese', 'North Indian', 'Desserts']

type Restaurant = {
  id: string
  name: string
  slug: string
  cuisine: string[]
  rating: number
  rating_count: number
  distance: number
  delivery_time: number
  is_open: boolean
  cover_url: string | null
  logo_url: string | null
  min_order: number
  delivery_fee: number
}

function RestaurantSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-[#E5E7EB] overflow-hidden animate-pulse">
      <div className="aspect-[16/10] bg-[#F3F4F6]" />
      <div className="p-4 space-y-3">
        <div className="flex gap-3">
          <div className="w-11 h-11 bg-[#F3F4F6] rounded-xl shrink-0" />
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

export default function RestaurantsPage() {
  const [search, setSearch] = useState('')
  const [activeCuisine, setActiveCuisine] = useState('All')
  const [restaurants, setRestaurants] = useState<Restaurant[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const supabase = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    supabase
      .from('restaurants')
      .select('id, name, slug, cuisine, rating, rating_count, distance, delivery_time, is_open, cover_url, logo_url, min_order, delivery_fee')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .then(({ data }) => {
        if (data) setRestaurants(sortRestaurantsForDisplay(data as Restaurant[]))
        setLoading(false)
      })
  }, [])

  const filtered = restaurants.filter((r) => {
    const matchCuisine = activeCuisine === 'All' || r.cuisine.some((c) => c === activeCuisine)
    const matchSearch = r.name.toLowerCase().includes(search.toLowerCase()) || r.cuisine.some((c) => c.toLowerCase().includes(search.toLowerCase()))
    return matchCuisine && matchSearch
  })

  return (
    <>
      <Navbar />
      <CartSidebar />
      <ViewCartBar />
      <div className="min-h-screen bg-[#F8FAFC]">
        {/* Header */}
        <div className="bg-white border-b border-[#E5E7EB]">
          <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-6">
            <div className="flex items-center gap-2 text-[13px] text-[#6B7280] mb-4">
              <Link href="/" className="hover:text-[#16A34A]">Home</Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-[#111827] font-medium">Restaurants</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-[28px] font-[800] text-[#111827] tracking-tight" style={{ fontWeight: 800 }}>Restaurants near you</h1>
                <p className="text-[14px] text-[#6B7280] mt-1">
                  {loading ? 'Loading…' : `${restaurants.length} restaurants delivering to ${CITY.name}`}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 px-4 py-2.5 bg-[#F8FAFC] border border-[#E5E7EB] rounded-xl focus-within:border-[#16A34A] transition-all">
                  <Search className="w-4 h-4 text-[#9CA3AF]" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search restaurants..." className="bg-transparent text-[13.5px] outline-none w-48 placeholder:text-[#9CA3AF]" />
                </div>
                <button className="flex items-center gap-2 px-4 py-2.5 border border-[#E5E7EB] rounded-xl text-[13px] font-medium text-[#374151] hover:border-[#D1D5DB] bg-white">
                  <Filter className="w-4 h-4" /> Sort
                </button>
              </div>
            </div>
          </div>
          {/* Cuisine tabs */}
          <div className="max-w-[1440px] mx-auto px-6 lg:px-10">
            <div className="flex gap-2 overflow-x-auto pb-4 scrollbar-hide">
              {CUISINES.map((c) => (
                <button key={c} onClick={() => setActiveCuisine(c)} className={cn('px-4 py-2 rounded-xl text-[13px] font-medium whitespace-nowrap transition-all shrink-0', activeCuisine === c ? 'bg-[#16A34A] text-white shadow-[0_2px_8px_rgba(22,163,74,0.3)]' : 'bg-[#F8FAFC] text-[#374151] border border-[#E5E7EB] hover:border-[#D1D5DB]')}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Grid */}
        <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-8">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {Array.from({ length: 8 }).map((_, i) => <RestaurantSkeleton key={i} />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-24">
              <span className="text-5xl">🍽️</span>
              <p className="font-semibold text-[#374151]">No restaurants found</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {filtered.map((r) => <RestaurantCard key={r.id} r={r} />)}
            </div>
          )}
        </div>
      </div>
      <SiteFooter />
    </>
  )
}

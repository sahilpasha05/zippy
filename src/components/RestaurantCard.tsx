'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Star, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'

export type RestaurantCardData = {
  id: string; name: string; slug: string; cuisine: string[] | null
  rating: number | null; rating_count: number | null; delivery_time: number
  is_open: boolean; cover_url: string | null; logo_url: string | null; min_order: number
}

// A picture that falls back to the restaurant's first letter, over a soft
// background that also shows while the photo is still loading.
function Photo({ src, name, sizes, className, letter }: { src: string | null; name: string; sizes: string; className?: string; letter: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <>
      <span aria-hidden className={cn('absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#FFF7ED] to-[#FFEDD5] font-[800] text-[#EA580C]/30', letter)}>
        {name[0]?.toUpperCase()}
      </span>
      {src && !failed && (
        <Image src={src} alt="" fill unoptimized sizes={sizes} className={className} onError={() => setFailed(true)} />
      )}
    </>
  )
}

export default function RestaurantCard({ r }: { r: RestaurantCardData }) {
  const rated = (r.rating_count ?? 0) > 0
  return (
    <Link href={`/restaurants/${r.slug}`}
      className="group block overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.08),0_6px_20px_rgba(17,24,39,0.05)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_14px_32px_rgba(17,24,39,0.13)] active:scale-[0.98]">
      <div className="relative aspect-[16/10] overflow-hidden">
        <Photo src={r.cover_url} name={r.name} letter="text-6xl" sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
          className={cn('object-cover transition-transform duration-500 group-hover:scale-105', !r.is_open && 'grayscale brightness-[0.7]')} />
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/55 to-transparent" />
        <span className="absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11.5px] font-[700] text-[#111827]">
          <Clock className="h-3 w-3" />{r.delivery_time} min
        </span>
        {!r.is_open && (
          <span className="absolute left-3 top-3 rounded-full bg-[#111827]/90 px-3 py-1 text-[11.5px] font-[700] text-white">Closed now</span>
        )}
      </div>

      <div className="flex items-center gap-3 p-3.5">
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-[#E5E7EB]">
          <Photo src={r.logo_url} name={r.name} letter="text-lg" sizes="48px" className={cn('object-cover', !r.is_open && 'grayscale')} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="line-clamp-2 text-[15.5px] font-[800] leading-tight text-[#111827]">{r.name}</h3>
            {/* A star score only means something once someone has rated. */}
            {rated && (
              <span className="flex shrink-0 items-center gap-0.5 rounded-lg bg-[#15803D] px-1.5 py-0.5 text-[11.5px] font-[700] text-white">
                {r.rating}<Star className="h-2.5 w-2.5 fill-white" />
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[12.5px] text-[#6B7280]">{(r.cuisine ?? []).join(' • ')}</p>
          <p className="mt-0.5 text-[11.5px] text-[#9CA3AF]">Min order ₹{r.min_order}</p>
        </div>
      </div>
    </Link>
  )
}

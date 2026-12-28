'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Loader2, Phone, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import AdminSidebar from '@/components/admin/AdminSidebar'
import TimeAgo from '@/components/TimeAgo'

const supabase = createClient()

type Status = 'new' | 'contacted' | 'hired' | 'rejected'
type Base = { id: string; phone: string; area: string | null; city: string | null; status: Status; created_at: string }
type Delivery = Base & { name: string; work_type: 'part_time' | 'full_time'; has_vehicle: boolean }
type Restaurant = Base & { restaurant_name: string; owner_name: string; food_type: string | null }
type Kind = 'restaurant' | 'delivery'

const STATUS: Record<Status, { label: string; color: string; bg: string }> = {
  new: { label: 'New', color: '#B45309', bg: '#FEF3C7' },
  contacted: { label: 'Called', color: '#1D4ED8', bg: '#DBEAFE' },
  hired: { label: 'Onboarded', color: '#15803D', bg: '#DCFCE7' },
  rejected: { label: 'Not now', color: '#6B7280', bg: '#F3F4F6' },
}
type Filter = Status | 'all'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'new', label: 'New' }, { id: 'contacted', label: 'Called' }, { id: 'hired', label: 'Onboarded' }, { id: 'rejected', label: 'Not now' }, { id: 'all', label: 'All' },
]
const TABLE: Record<Kind, string> = { restaurant: 'restaurant_enquiries', delivery: 'delivery_enquiries' }

export default function AdminOnboardingPage() {
  const [kind, setKind] = useState<Kind>('restaurant')
  const [rest, setRest] = useState<Restaurant[]>([])
  const [del, setDel] = useState<Delivery[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('new')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('restaurant_enquiries').select('*').order('created_at', { ascending: false }).limit(1000),
      supabase.from('delivery_enquiries').select('*').order('created_at', { ascending: false }).limit(1000),
    ])
    if (a.error || b.error) setError('Could not load requests. Are you signed in as admin?')
    setRest((a.data as Restaurant[]) ?? []); setDel((b.data as Delivery[]) ?? [])
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  async function setStatus(id: string, status: Status) {
    setBusyId(id)
    const { error: err } = await supabase.from(TABLE[kind]).update({ status }).eq('id', id)
    if (err) setError('Could not save.')
    else if (kind === 'restaurant') setRest((p) => p.map((x) => x.id === id ? { ...x, status } : x))
    else setDel((p) => p.map((x) => x.id === id ? { ...x, status } : x))
    setBusyId(null)
  }
  async function remove(id: string, label: string) {
    if (!window.confirm(`Delete the request from ${label}?`)) return
    setBusyId(id)
    const { error: err } = await supabase.from(TABLE[kind]).delete().eq('id', id)
    if (err) setError('Could not delete.')
    else if (kind === 'restaurant') setRest((p) => p.filter((x) => x.id !== id))
    else setDel((p) => p.filter((x) => x.id !== id))
    setBusyId(null)
  }

  const rows: (Restaurant | Delivery)[] = (kind === 'restaurant' ? rest : del).filter((r) => filter === 'all' || r.status === filter)
  const newRest = rest.filter((r) => r.status === 'new').length
  const newDel = del.filter((r) => r.status === 'new').length

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-[#F8FAFC]">
      <AdminSidebar />
      <main className="flex-1 overflow-auto">
        <div className="bg-white border-b border-[#E5E7EB] px-6 py-5 sticky top-0 z-10">
          <h1 className="text-[18px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>Onboarding requests</h1>
          <p className="text-[12.5px] text-[#9CA3AF]">
            Forms to share: <span className="font-semibold">/restaurantjoin</span> (restaurants) · <span className="font-semibold">/deliveryjobs</span> (delivery partners)
          </p>
        </div>
        <div className="p-6 space-y-4">
          <div className="flex gap-2">
            {([['restaurant', `Restaurants (${newRest} new)`], ['delivery', `Delivery partners (${newDel} new)`]] as [Kind, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setKind(k)}
                className={cn('px-4 py-2 rounded-xl text-[13px] font-[700] transition-all', kind === k ? 'bg-[#16A34A] text-white' : 'bg-white border border-[#E5E7EB] text-[#374151]')}>{l}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button key={f.id} onClick={() => setFilter(f.id)}
                className={cn('px-4 py-1.5 rounded-xl text-[12.5px] font-medium transition-all', filter === f.id ? 'bg-[#7C3AED] text-white' : 'bg-[#F3F4F6] text-[#6B7280] hover:bg-[#E5E7EB]')}>{f.label}</button>
            ))}
          </div>
          {error && <p className="text-[13px] text-[#DC2626]">{error}</p>}
          {loading && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-[#9CA3AF]" /></div>}
          {!loading && rows.length === 0 && <p className="text-[13.5px] text-[#9CA3AF] py-8 text-center">No requests here.</p>}
          {rows.map((r) => {
            const st = STATUS[r.status]
            const isRest = 'restaurant_name' in r
            const title = isRest ? (r as Restaurant).restaurant_name : (r as Delivery).name
            return (
              <div key={r.id} className="bg-white rounded-2xl border border-[#E5E7EB] p-5">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="text-[15px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>{title}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold" style={{ color: st.color, background: st.bg }}>{st.label}</span>
                  <span className="ml-auto text-[11.5px] text-[#9CA3AF]"><TimeAgo date={r.created_at} /></span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#374151]">
                  {isRest && <span className="font-semibold">Owner: {(r as Restaurant).owner_name}</span>}
                  <a href={`tel:+91${r.phone}`} className="flex items-center gap-1 text-[#16A34A] font-semibold hover:underline"><Phone className="w-3.5 h-3.5" />{r.phone}</a>
                  {isRest ? (r as Restaurant).food_type && <span>Sells: {(r as Restaurant).food_type}</span> : (
                    <>
                      <span className="font-semibold">{(r as Delivery).work_type === 'full_time' ? 'Full time' : 'Part time'}</span>
                      <span>{(r as Delivery).has_vehicle ? 'Has a bike / scooter' : 'No vehicle'}</span>
                    </>
                  )}
                  {r.area && <span>{isRest ? 'Address' : 'Area'}: {r.area}</span>}
                  {r.city && <span className="text-[#9CA3AF] capitalize">{r.city}</span>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <select value={r.status} disabled={busyId === r.id} onChange={(e) => setStatus(r.id, e.target.value as Status)}
                    className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-[12.5px] font-medium text-[#374151]">
                    {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                  </select>
                  <button disabled={busyId === r.id} onClick={() => remove(r.id, title)} className="flex items-center gap-1 rounded-xl px-3 py-2 text-[12.5px] font-medium text-[#DC2626] hover:bg-[#FEF2F2]">
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </main>
    </div>
  )
}

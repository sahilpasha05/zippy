'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Loader2, Phone, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import AdminSidebar from '@/components/admin/AdminSidebar'
import TimeAgo from '@/components/TimeAgo'

const supabase = createClient()

type Enquiry = {
  id: string; name: string; phone: string; work_type: 'part_time' | 'full_time'
  has_vehicle: boolean; area: string | null; city: string | null; status: 'new' | 'contacted' | 'hired' | 'rejected'; created_at: string
}

const STATUS: Record<Enquiry['status'], { label: string; color: string; bg: string }> = {
  new: { label: 'New', color: '#B45309', bg: '#FEF3C7' },
  contacted: { label: 'Called', color: '#1D4ED8', bg: '#DBEAFE' },
  hired: { label: 'Hired', color: '#15803D', bg: '#DCFCE7' },
  rejected: { label: 'Not now', color: '#6B7280', bg: '#F3F4F6' },
}
type Filter = 'new' | 'all' | Enquiry['status']
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'new', label: 'New' }, { id: 'contacted', label: 'Called' }, { id: 'hired', label: 'Hired' },
  { id: 'rejected', label: 'Not now' }, { id: 'all', label: 'All' },
]

export default function AdminDeliveryEnquiriesPage() {
  const [rows, setRows] = useState<Enquiry[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('new')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('delivery_enquiries').select('*').order('created_at', { ascending: false }).limit(1000)
    if (err) setError('Could not load enquiries. Are you signed in as admin?')
    setRows((data as Enquiry[]) ?? [])
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  async function setStatus(r: Enquiry, status: Enquiry['status']) {
    setBusyId(r.id)
    const { error: err } = await supabase.from('delivery_enquiries').update({ status }).eq('id', r.id)
    if (err) setError('Could not save.'); else setRows((p) => p.map((x) => x.id === r.id ? { ...x, status } : x))
    setBusyId(null)
  }
  async function remove(r: Enquiry) {
    if (!window.confirm(`Delete the enquiry from ${r.name}?`)) return
    setBusyId(r.id)
    const { error: err } = await supabase.from('delivery_enquiries').delete().eq('id', r.id)
    if (err) setError('Could not delete.'); else setRows((p) => p.filter((x) => x.id !== r.id))
    setBusyId(null)
  }

  const shown = rows.filter((r) => filter === 'all' || r.status === filter)
  const newCount = rows.filter((r) => r.status === 'new').length

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-[#F8FAFC]">
      <AdminSidebar />
      <main className="flex-1 overflow-auto">
        <div className="bg-white border-b border-[#E5E7EB] px-6 py-5 sticky top-0 z-10">
          <h1 className="text-[18px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>Delivery enquiries</h1>
          <p className="text-[12.5px] text-[#9CA3AF]">
            {loading ? 'Loading…' : `${rows.length} total · ${newCount} new`} · Form link: <span className="font-semibold">/deliveryjobs</span>
          </p>
        </div>
        <div className="p-6 space-y-4">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button key={f.id} onClick={() => setFilter(f.id)}
                className={cn('px-4 py-1.5 rounded-xl text-[12.5px] font-medium transition-all',
                  filter === f.id ? 'bg-[#7C3AED] text-white' : 'bg-[#F3F4F6] text-[#6B7280] hover:bg-[#E5E7EB]')}>
                {f.label}
              </button>
            ))}
          </div>
          {error && <p className="text-[13px] text-[#DC2626]">{error}</p>}
          {loading && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-[#9CA3AF]" /></div>}
          {!loading && shown.length === 0 && <p className="text-[13.5px] text-[#9CA3AF] py-8 text-center">No enquiries here.</p>}
          {shown.map((r) => {
            const st = STATUS[r.status]
            return (
              <div key={r.id} className="bg-white rounded-2xl border border-[#E5E7EB] p-5">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="text-[15px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>{r.name}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold" style={{ color: st.color, background: st.bg }}>{st.label}</span>
                  <span className="ml-auto text-[11.5px] text-[#9CA3AF]"><TimeAgo date={r.created_at} /></span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#374151]">
                  <a href={`tel:+91${r.phone}`} className="flex items-center gap-1 text-[#16A34A] font-semibold hover:underline"><Phone className="w-3.5 h-3.5" />{r.phone}</a>
                  <span className="font-semibold">{r.work_type === 'full_time' ? 'Full time' : 'Part time'}</span>
                  <span>{r.has_vehicle ? 'Has a bike / scooter' : 'No vehicle'}</span>
                  {r.area && <span>Area: {r.area}</span>}
                  {r.city && <span className="text-[#9CA3AF] capitalize">{r.city}</span>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <select value={r.status} disabled={busyId === r.id} onChange={(e) => setStatus(r, e.target.value as Enquiry['status'])}
                    className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-[12.5px] font-medium text-[#374151]">
                    {(Object.keys(STATUS) as Enquiry['status'][]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                  </select>
                  <button disabled={busyId === r.id} onClick={() => remove(r)} className="flex items-center gap-1 rounded-xl px-3 py-2 text-[12.5px] font-medium text-[#DC2626] hover:bg-[#FEF2F2]">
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

'use client'

import { Fragment, useEffect, useRef, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Search, Clock, ChefHat, Truck, CheckCircle, XCircle, AlertCircle, RefreshCw, Bike, Zap, ChevronRight, ChevronDown, Phone, MapPin, CreditCard, Package, ExternalLink, AlertTriangle } from 'lucide-react'
import AdminSidebar from '@/components/admin/AdminSidebar'
import LiveTrackingMap from '@/components/LiveTrackingMap'
import OrderChat from '@/components/OrderChat'
import { cn, formatMoney, formatDateTime } from '@/lib/utils'
import TimeAgo from '@/components/TimeAgo'
import { visibleInterval } from '@/lib/visibleInterval'

const supabase = createClient()

const STATUS_CFG: Record<string, { label: string; color: string; bg: string; icon: typeof Clock }> = {
  pending:          { label: 'Pending',     color: '#6B7280', bg: '#F3F4F6', icon: Clock },
  confirmed:        { label: 'Confirmed',   color: '#0891B2', bg: '#ECFEFF', icon: AlertCircle },
  preparing:        { label: 'Preparing',   color: '#D97706', bg: '#FFFBEB', icon: ChefHat },
  out_for_delivery: { label: 'On the way',  color: '#7C3AED', bg: '#F5F3FF', icon: Truck },
  delivered:        { label: 'Delivered',   color: '#16A34A', bg: '#DCFCE7', icon: CheckCircle },
  cancelled:        { label: 'Cancelled',   color: '#DC2626', bg: '#FEF2F2', icon: XCircle },
}

const TABS = ['All', 'Active', 'On hold', 'Unassigned', 'Preparing', 'Delivered', 'Cancelled']

// Orders from outside the outer delivery boundary are saved with no restaurant
// and a note starting "ON HOLD …" that carries the restaurant the customer
// ordered from as "[rid:<restaurant id>]". They stay invisible to the
// restaurant, and out of auto-assign, until the admin sends them on.
function isHeld(notes: string | null | undefined): boolean {
  return !!notes && notes.startsWith('ON HOLD')
}
// A rider cancels with a written reason, saved as a line in the order's notes:
// "CANCELLED BY RIDER <name> (<time>): <reason>". Pull the latest one out so it can be shown in full.
function riderCancellation(notes: string | null | undefined): { by: string; when: string; reason: string } | null {
  const lines = (notes ?? '').split('\n').filter((l) => l.startsWith('CANCELLED BY RIDER'))
  const last = lines[lines.length - 1]
  if (!last) return null
  const m = last.match(/^CANCELLED BY RIDER\s*(.*?)\s*\(([^)]*)\):\s*([\s\S]*)$/)
  return m ? { by: m[1], when: m[2], reason: m[3].trim() } : { by: '', when: '', reason: last.replace('CANCELLED BY RIDER', '').trim() }
}
function heldRestaurantId(notes: string | null | undefined): string | null {
  return notes?.match(/\[rid:([0-9a-fA-F-]{36})\]/)?.[1] ?? null
}

type OrderItem = { name: string; quantity: number; price: number; image_url: string | null }
type Order = {
  id: string; status: string; total: number; customer_name: string | null; customer_phone: string | null
  placed_at: string; address: string | null; payment_method: string | null; payment_status: string | null
  online_amount: number | null; cod_amount: number | null; cash_collected_at: string | null
  notes: string | null
  delay_issue: string | null; delay_minutes: number | null; delay_reported_at: string | null
  order_type: string | null
  source: string | null
  delivery_partner_id: string | null; grocery_partner_id: string | null; store_partner_id: string | null
  delivery_latitude: number | null; delivery_longitude: number | null
  restaurant_id: string | null
  restaurants: { name: string } | null
  order_items: OrderItem[]
}
type Partner = { id: string; name: string; is_active: boolean }
type RrSettings = { enabled: boolean; partner_ids: string[]; max_pending: number; resume_at: number; full_ids: string[] }

const PAYMENT_STATUS_CFG: Record<string, { label: string; color: string; bg: string }> = {
  paid:            { label: 'Paid',                color: '#16A34A', bg: '#DCFCE7' },
  partially_paid:  { label: 'Half Paid (Cash Due)', color: '#D97706', bg: '#FFFBEB' },
  pending:         { label: 'Pending',             color: '#D97706', bg: '#FFFBEB' },
  failed:          { label: 'Failed',               color: '#DC2626', bg: '#FEF2F2' },
}


// Why an order never really got placed, or null if it is fine. The row is
// written before the customer is redirected to Cashfree, so an online leg that
// was never settled means the payment did not go through.
function notPlaced(o: { payment_status: string | null; online_amount: number | null; status: string }): string | null {
  if (o.status === 'cancelled' || o.status === 'delivered') return null
  if ((o.online_amount ?? 0) <= 0) return null
  if (o.payment_status === 'failed') return 'payment failed'
  if (o.payment_status === 'pending') return 'payment not completed'
  return null
}

// Supabase caps every response at 1000 rows, so history beyond the newest page
// has to be fetched page by page.
const ORDER_PAGE = 1000
const ORDER_SELECT =
  'id, status, total, customer_name, customer_phone, placed_at, address, payment_method, payment_status, online_amount, cod_amount, cash_collected_at, notes, delay_issue, delay_minutes, delay_reported_at, order_type, source, delivery_partner_id, grocery_partner_id, store_partner_id, delivery_latitude, delivery_longitude, restaurant_id, restaurants(name), order_items(name, quantity, price, image_url)'

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([])
  const [partners, setPartners] = useState<Partner[]>([])
  const [groceryPartners, setGroceryPartners] = useState<Partner[]>([])
  const [storePartners, setStorePartners] = useState<Partner[]>([])
  const [restaurantList, setRestaurantList] = useState<Partner[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState('All')
  const [lastRefresh, setLastRefresh] = useState(new Date())
  const [autoAssignPartner, setAutoAssignPartner] = useState(() => { try { return localStorage.getItem('zippy-aa-partner') ?? '' } catch { return '' } })
  const [autoAssigning, setAutoAssigning] = useState(false)
  const [autoAssignMsg, setAutoAssignMsg] = useState('')
  const [autoAssignOn, setAutoAssignOn] = useState(() => { try { return localStorage.getItem('zippy-aa-on') === '1' } catch { return false } })
  const autoAssignPartnerRef = useRef('')
  // Round robin lives in the database (rr_settings + a trigger on orders) so one
  // shared counter hands out orders, whichever devices have this page open.
  const [rr, setRr] = useState<RrSettings | null>(null)
  const [rrBusy, setRrBusy] = useState(false)
  // Refreshed with every load, so the 24-hour pending counts below stay pure during render.
  const [nowMs, setNowMs] = useState(0)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [{ data: ords }, { data: parts }, { data: groceryParts }, { data: storeParts }, { data: rests }, { data: rrRow }] = await Promise.all([
      supabase
        .from('orders')
        .select(ORDER_SELECT)
        .order('placed_at', { ascending: false })
        .order('id')
        // Newest page only — it is what realtime refreshes re-fetch. The rest of
        // the history is paged in by loadOlder() below.
        .range(0, ORDER_PAGE - 1),
      supabase.from('delivery_partners').select('id, name, is_active').order('name'),
      supabase.from('grocery_partners').select('id, name, is_active').order('name'),
      supabase.from('store_partners').select('id, name, is_active').order('name'),
      supabase.from('restaurants').select('id, name, is_active').order('name'),
      supabase.from('rr_settings').select('enabled, partner_ids, max_pending, resume_at, full_ids').eq('id', 1).maybeSingle(),
    ])
    const recent = (ords as unknown as Order[]) ?? []
    const recentIds = new Set(recent.map((o) => o.id))
    // Keep older orders already loaded (and any local edits to them).
    setOrders((prev) => [...recent, ...prev.filter((o) => !recentIds.has(o.id))])
    setPartners((parts as Partner[]) ?? [])
    setGroceryPartners((groceryParts as Partner[]) ?? [])
    setStorePartners((storeParts as Partner[]) ?? [])
    setRestaurantList((rests as Partner[]) ?? [])
    setRr((rrRow as RrSettings | null) ?? null)
    setNowMs(Date.now())
    setLastRefresh(new Date())
    setLoading(false)
  }, [])

  const [loadingOlder, setLoadingOlder] = useState(false)
  const olderLoaded = useRef(false)
  const [visibleCount, setVisibleCount] = useState(200)

  // Pulls in everything beyond the newest page, once, in the background.
  const loadOlder = useCallback(async () => {
    if (olderLoaded.current) return
    olderLoaded.current = true
    setLoadingOlder(true)
    try {
      for (let from = ORDER_PAGE; ; from += ORDER_PAGE) {
        const { data, error } = await supabase
          .from('orders')
          .select(ORDER_SELECT)
          .order('placed_at', { ascending: false })
          .order('id')
          .range(from, from + ORDER_PAGE - 1)
        if (error) { olderLoaded.current = false; break }
        const page = (data as unknown as Order[]) ?? []
        // New orders arriving mid-load shift the offsets, so de-dupe by id.
        setOrders((prev) => {
          const ids = new Set(prev.map((o) => o.id))
          return [...prev, ...page.filter((o) => !ids.has(o.id))]
        })
        if (page.length < ORDER_PAGE) break
      }
    } finally {
      setLoadingOlder(false)
    }
  }, [])

  useEffect(() => {
    load().then(loadOlder)

    const channel = supabase
      .channel('admin-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => load())
      .subscribe()

    // Round robin is shared by every admin panel: when anyone switches it on/off or
    // changes the riders, every open panel updates at once (and re-checks every
    // 20 seconds in case a realtime message was missed).
    const rrChannel = supabase
      .channel('admin-round-robin')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rr_settings' }, (payload) => {
        const row = payload.new as Partial<RrSettings> | undefined
        if (row && typeof row.enabled === 'boolean') setRr((prev) => (prev ? { ...prev, ...row } as RrSettings : (row as RrSettings)))
      })
      .subscribe()
    const stopRrTimer = visibleInterval(async () => {
      const { data } = await supabase.from('rr_settings').select('enabled, partner_ids, max_pending, resume_at, full_ids').eq('id', 1).maybeSingle()
      if (data) setRr(data as RrSettings)
    }, 20000)

    return () => { supabase.removeChannel(channel); supabase.removeChannel(rrChannel); stopRrTimer() }
  }, [load, loadOlder])

  useEffect(() => { autoAssignPartnerRef.current = autoAssignPartner; try { localStorage.setItem('zippy-aa-partner', autoAssignPartner) } catch {} }, [autoAssignPartner])
  useEffect(() => { try { localStorage.setItem('zippy-aa-on', autoAssignOn ? '1' : '0') } catch {} }, [autoAssignOn])

  useEffect(() => {
    if (!autoAssignOn) return
    const ch = supabase
      .channel(`admin-orders-auto-assign-${Date.now()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, async (payload) => {
        const partnerId = autoAssignPartnerRef.current
        if (!partnerId) return
        const newOrder = payload.new as { id: string; delivery_partner_id: string | null; notes: string | null }
        if (newOrder.delivery_partner_id || isHeld(newOrder.notes)) return
        await supabase.from('orders').update({ delivery_partner_id: partnerId, accepted_at: null, updated_at: new Date().toISOString() }).eq('id', newOrder.id)
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [autoAssignOn])

  // Changing the rotation or switching it on/off. After any change the database
  // is asked to hand out whatever is already waiting.
  async function saveRr(patch: Partial<RrSettings> & { next_idx?: number }) {
    if (!rr) return
    setRrBusy(true)
    const next = { ...rr, ...patch }
    const { error } = await supabase.from('rr_settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1)
    if (!error) {
      setRr(next)
      if (next.enabled) await supabase.rpc('rr_dispatch')
      await load()
    } else {
      window.alert(`Could not save round robin: ${error.message}`)
    }
    setRrBusy(false)
  }

  // Lets an admin move an order to a different kitchen, or clear it when the
  // restaurant can't take it — the order itself stays on file either way.
  async function assignRestaurant(orderId: string, restaurantId: string) {
    // Giving a held order a restaurant is what "sends" it: the hold marker in
    // the note is replaced so it stops being skipped by auto-assign.
    const held = isHeld(orders.find((o) => o.id === orderId)?.notes)
    const sentNote = held && restaurantId ? `SENT TO RESTAURANT by admin (was on hold, outside delivery area) at ${new Date().toLocaleString('en-IN')}` : null
    await supabase.from('orders').update(sentNote ? { restaurant_id: restaurantId, notes: sentNote } : { restaurant_id: restaurantId || null }).eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId
      ? { ...o, restaurant_id: restaurantId || null, ...(sentNote ? { notes: sentNote } : {}), restaurants: restaurantId ? { name: restaurantList.find((r) => r.id === restaurantId)?.name ?? '' } : null }
      : o))
  }

  async function saveNote(orderId: string, note: string) {
    await supabase.from('orders').update({ notes: note || null }).eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, notes: note || null } : o))
  }

  // Surfaces on the customer's tracking page as a banner — this is the only
  // way an issue/delay reaches them short of calling.
  async function saveDelay(orderId: string, issue: string, minutes: number | null) {
    const patch = issue
      ? { delay_issue: issue, delay_minutes: minutes, delay_reported_at: new Date().toISOString() }
      : { delay_issue: null, delay_minutes: null, delay_reported_at: null }
    await supabase.from('orders').update(patch).eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, ...patch } : o))
    setEditingDelay(null)
  }

  // Cancelling clears the rider too — a cancelled order shouldn't sit on
  // anyone's run sheet.
  async function cancelOrder(orderId: string) {
    await supabase.from('orders').update({ status: 'cancelled', delivery_partner_id: null }).eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, status: 'cancelled', delivery_partner_id: null } : o))
    setConfirmCancel(null)
  }

  // Brings a cancelled order back (e.g. cancelled by mistake): it returns as
  // Confirmed with no rider, so it shows up for the restaurant and in the
  // Unassigned tab again. Cancel it again from the same row if needed.
  async function reviveOrder(orderId: string) {
    const patch = { status: 'confirmed', delivery_partner_id: null, updated_at: new Date().toISOString() }
    const { error } = await supabase.from('orders').update(patch).eq('id', orderId)
    if (error) { window.alert(`Could not revive the order: ${error.message}`); return }
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, ...patch } : o))
  }

  async function assignOrder(orderId: string, partnerId: string) {
    // updated_at has no trigger in this database, so stamp it here: the rider
    // board sorts on it to put a freshly assigned order at the top, including a
    // re-assignment of one they already had.
    await supabase.from('orders')
      .update({ delivery_partner_id: partnerId || null, accepted_at: null, updated_at: new Date().toISOString() })
      .eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, delivery_partner_id: partnerId || null } : o))
  }

  async function assignGroceryPartner(orderId: string, partnerId: string) {
    await supabase.from('orders').update({ grocery_partner_id: partnerId || null }).eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, grocery_partner_id: partnerId || null } : o))
  }

  async function assignStorePartner(orderId: string, partnerId: string) {
    await supabase.from('orders').update({ store_partner_id: partnerId || null }).eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, store_partner_id: partnerId || null } : o))
  }

  const [confirmCancel, setConfirmCancel] = useState<string | null>(null)
  const [editingDelay, setEditingDelay] = useState<string | null>(null)
  const [delayIssueDraft, setDelayIssueDraft] = useState('')
  const [delayMinutesDraft, setDelayMinutesDraft] = useState('')
  const [reconciling, setReconciling] = useState(false)
  const [reconcileMsg, setReconcileMsg] = useState('')

  async function reconcile() {
    setReconciling(true); setReconcileMsg('')
    try {
      const res = await fetch('/api/cashfree/reconcile', { method: 'POST' })
      const d = await res.json()
      if (!res.ok) { setReconcileMsg(d.error ?? 'Could not verify payments'); return }
      setReconcileMsg(
        d.settled > 0
          ? `Settled ${d.settled} order${d.settled === 1 ? '' : 's'} — ₹${d.settledAmount} recovered`
          : `Checked ${d.checked} — all up to date`
      )
      await load()
    } catch {
      setReconcileMsg('Could not reach the server')
    } finally {
      setReconciling(false)
    }
  }

  async function autoAssign() {
    if (!autoAssignPartner) return
    setAutoAssigning(true)
    const unassignedIds = orders
      .filter((o) => !o.delivery_partner_id && !['delivered', 'cancelled'].includes(o.status) && !isHeld(o.notes))
      .map((o) => o.id)
    if (unassignedIds.length === 0) { setAutoAssigning(false); setAutoAssignMsg('No unassigned orders'); setTimeout(() => setAutoAssignMsg(''), 2000); return }
    await supabase.from('orders')
      .update({ delivery_partner_id: autoAssignPartner, accepted_at: null, updated_at: new Date().toISOString() })
      .in('id', unassignedIds)
    setOrders((prev) => prev.map((o) => unassignedIds.includes(o.id) ? { ...o, delivery_partner_id: autoAssignPartner } : o))
    setAutoAssigning(false)
    setAutoAssignMsg(`Assigned ${unassignedIds.length} order${unassignedIds.length !== 1 ? 's' : ''}!`)
    setTimeout(() => setAutoAssignMsg(''), 2500)
  }

  // Same counting the database uses: unfinished orders from the last 24 hours.
  const rrPending = (partnerId: string) => orders.filter((o) =>
    o.delivery_partner_id === partnerId && !['delivered', 'cancelled'].includes(o.status)
    && nowMs - new Date(o.placed_at).getTime() < 24 * 3600 * 1000).length
  // Orders given to a rider since midnight (India time), cancelled ones excluded.
  const istDayStart = Math.floor((nowMs + 19800000) / 86400000) * 86400000 - 19800000
  const rrToday = (partnerId: string) => orders.filter((o) =>
    o.delivery_partner_id === partnerId && o.status !== 'cancelled' && new Date(o.placed_at).getTime() >= istDayStart).length
  const rrWaiting = rr?.enabled
    ? orders.filter((o) => !o.delivery_partner_id && !['delivered', 'cancelled'].includes(o.status) && !isHeld(o.notes)
        && nowMs - new Date(o.placed_at).getTime() < 6 * 3600 * 1000
        && !((Number(o.online_amount ?? 0) > 0) && ['pending', 'failed'].includes(o.payment_status ?? ''))).length
    : 0

  const filtered = orders.filter((o) => {
    const matchTab =
      tab === 'All'        ? true :
      tab === 'Active'     ? !['delivered','cancelled'].includes(o.status) :
      tab === 'On hold'    ? isHeld(o.notes) && !['delivered','cancelled'].includes(o.status) :
      tab === 'Unassigned' ? !o.delivery_partner_id && !['delivered','cancelled'].includes(o.status) :
      tab === 'Preparing'  ? o.status === 'preparing' :
      tab === 'Delivered'  ? o.status === 'delivered' :
      tab === 'Cancelled'  ? o.status === 'cancelled' : true
    const q = search.toLowerCase()
    const matchSearch = !q || (o.customer_name ?? '').toLowerCase().includes(q) || (o.customer_phone ?? '').toLowerCase().includes(q) || o.id.toLowerCase().includes(q)
    return matchTab && matchSearch
  })

  const activeCnt = orders.filter((o) => !['delivered','cancelled'].includes(o.status)).length
  const unassignedCnt = orders.filter((o) => !o.delivery_partner_id && !['delivered','cancelled'].includes(o.status)).length
  const partnerName = (id: string | null) => partners.find((p) => p.id === id)?.name
  const groceryPartnerName = (id: string | null) => groceryPartners.find((p) => p.id === id)?.name
  const storePartnerName = (id: string | null) => storePartners.find((p) => p.id === id)?.name

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-[#F8FAFC]">
      <AdminSidebar />
      <main className="flex-1 overflow-auto">
        <div className="bg-white border-b border-[#E5E7EB] px-4 sm:px-6 py-4 sm:py-5 sticky top-0 z-10">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h1 className="text-[20px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>All Orders</h1>
              <p className="text-[12.5px] text-[#9CA3AF]">
                {activeCnt} active · {unassignedCnt} unassigned · last updated <TimeAgo date={lastRefresh.toISOString()} />
                <span className="ml-2 inline-flex items-center gap-1 text-[#16A34A] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] animate-pulse inline-block" /> Live
                </span>
              </p>
            </div>
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="flex-1 sm:flex-none flex items-center gap-2 px-3.5 py-2 border border-[#E5E7EB] rounded-xl bg-[#F8FAFC] focus-within:border-[#7C3AED] transition-all">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                <input value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by customer or order ID..."
                  className="bg-transparent text-[13px] outline-none w-full sm:w-48 min-w-0 placeholder:text-[#9CA3AF]" />
              </div>
              <button onClick={load} className="w-9 h-9 shrink-0 flex items-center justify-center border border-[#E5E7EB] rounded-xl text-[#6B7280] hover:border-[#7C3AED] hover:text-[#7C3AED] transition-all">
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Auto-assign toolbar */}
          <div className={cn("flex flex-wrap items-center gap-2 mb-4 p-3 border rounded-xl transition-colors", autoAssignOn ? "bg-[#ECFDF5] border-[#6EE7B7]" : "bg-[#F5F3FF] border-[#DDD6FE]")}>
            <Bike className={cn("w-4 h-4 shrink-0", autoAssignOn ? "text-[#059669]" : "text-[#7C3AED]")} />
            <span className={cn("text-[12.5px] font-medium shrink-0", autoAssignOn ? "text-[#065F46]" : "text-[#5B21B6]")}>Auto-assign</span>
            <select value={autoAssignPartner} onChange={(e) => setAutoAssignPartner(e.target.value)}
              className="flex-1 min-w-[160px] sm:max-w-[220px] px-3 py-1.5 border border-[#DDD6FE] rounded-lg text-[12.5px] bg-white outline-none focus:border-[#7C3AED]">
              <option value="">Select delivery partner...</option>
              {partners.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button
              onClick={() => { if (!autoAssignPartner && !autoAssignOn) return; setAutoAssignOn((v) => !v) }}
              className={cn("flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-[600] rounded-lg transition-all shrink-0", autoAssignOn ? "bg-[#059669] text-white hover:bg-[#047857]" : "bg-[#7C3AED] text-white hover:bg-[#6D28D9]", !autoAssignPartner && !autoAssignOn ? "opacity-50 cursor-not-allowed" : "")}>
              <Zap className="w-3.5 h-3.5" />
              {autoAssignOn ? 'ON — new orders auto-assigned' : 'Enable auto-assign'}
            </button>
            <button onClick={autoAssign} disabled={!autoAssignPartner || autoAssigning}
              className="flex items-center gap-1.5 px-3.5 py-1.5 border border-[#DDD6FE] bg-white text-[#5B21B6] text-[12px] font-[600] rounded-lg hover:bg-[#F5F3FF] transition-all disabled:opacity-50 shrink-0">
              {autoAssigning ? 'Assigning...' : `Assign existing ${unassignedCnt}`}
            </button>
            {autoAssignMsg && <span className="text-[12px] text-[#16A34A] font-medium">{autoAssignMsg}</span>}
            {autoAssignOn && (
              <span className="text-[11.5px] text-[#065F46] font-medium w-full">
                New orders will be assigned to <strong>{partners.find(p => p.id === autoAssignPartner)?.name}</strong> automatically until you turn this off.
              </span>
            )}
          </div>

          {/* Round-robin: settings and the counter live in the database */}
          {rr && (
            <div className={cn("mb-4 p-3 border rounded-xl transition-colors", rr.enabled ? "bg-[#FFF7ED] border-[#FED7AA]" : "bg-[#F8FAFC] border-[#E5E7EB]")}>
              <div className="flex flex-wrap items-center gap-2">
                <Bike className={cn("w-4 h-4 shrink-0", rr.enabled ? "text-[#EA580C]" : "text-[#6B7280]")} />
                <span className={cn("text-[12.5px] font-medium shrink-0", rr.enabled ? "text-[#9A3412]" : "text-[#374151]")}>Round-robin</span>
                <div className="flex flex-wrap gap-1.5 flex-1">
                  {partners.filter((p) => p.is_active).map((p) => {
                    const on = rr.partner_ids.includes(p.id)
                    return (
                      <label key={p.id} className={cn("flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[12px] cursor-pointer select-none transition-colors", on ? "bg-[#EA580C] border-[#EA580C] text-white" : "bg-white border-[#E5E7EB] text-[#374151] hover:border-[#EA580C]", rrBusy && "opacity-60 pointer-events-none")}>
                        <input type="checkbox" className="sr-only" checked={on}
                          onChange={(e) => saveRr({ partner_ids: e.target.checked ? [...rr.partner_ids, p.id] : rr.partner_ids.filter((id) => id !== p.id), next_idx: 0, full_ids: [] })} />
                        {p.name}
                      </label>
                    )
                  })}
                </div>
                <button
                  onClick={() => { if (!rr.partner_ids.length && !rr.enabled) return; saveRr({ enabled: !rr.enabled }) }}
                  disabled={rrBusy}
                  className={cn("flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-[600] rounded-lg transition-all shrink-0 disabled:opacity-60", rr.enabled ? "bg-[#EA580C] text-white hover:bg-[#C2410C]" : "bg-[#6B7280] text-white hover:bg-[#4B5563]", !rr.partner_ids.length && !rr.enabled ? "opacity-50 cursor-not-allowed" : "")}>
                  <Zap className="w-3.5 h-3.5" />
                  {rr.enabled ? 'ON - distributing' : 'Enable round-robin'}
                </button>
              </div>
              {rr.enabled && (
                <div className="mt-2 text-[11.5px] text-[#9A3412] space-y-0.5">
                  <p>
                    Each new order goes to the rider with the fewest orders today (then the fewest pending): <strong>{rr.partner_ids.map((id) => partners.find((p) => p.id === id)?.name).join(', ')}</strong>.
                    A rider is paused at {rr.max_pending} pending and gets orders again once down to {rr.resume_at}.
                  </p>
                  <p className="flex flex-wrap gap-x-3 gap-y-0.5">
                    {rr.partner_ids.map((id) => (
                      <span key={id}>
                        {partners.find((p) => p.id === id)?.name}: <strong>{rrToday(id)} today</strong>, <strong>{rrPending(id)}/{rr.max_pending}</strong> pending
                        {rr.full_ids.includes(id) && <span className="ml-1 px-1.5 py-0.5 rounded bg-[#EF4444] text-white text-[10px] font-[700]">FULL</span>}
                      </span>
                    ))}
                    {rrWaiting > 0 && <span className="font-[700]">· {rrWaiting} order{rrWaiting !== 1 ? 's' : ''} waiting for a free rider</span>}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Re-asks Cashfree about every order still marked unpaid and settles
              the ones that actually went through — covers payments whose webhook
              never arrived or whose customer closed the tab mid-payment. */}
          <div className="flex flex-wrap items-center gap-2 mb-4 p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl">
            <RefreshCw className="w-4 h-4 text-[#16A34A] shrink-0" />
            <span className="text-[12.5px] text-[#15803D] font-medium shrink-0">Verify payments with Cashfree</span>
            <button onClick={reconcile} disabled={reconciling}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#16A34A] text-white text-[12px] font-[600] rounded-lg hover:bg-[#15803D] transition-all disabled:opacity-50 shrink-0">
              {reconciling ? 'Checking...' : 'Check now'}
            </button>
            {reconcileMsg && <span className="text-[12px] text-[#15803D] font-medium">{reconcileMsg}</span>}
          </div>

          <div className="flex gap-1 overflow-x-auto">
            {TABS.map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className={cn('px-4 py-1.5 rounded-xl text-[12.5px] font-medium whitespace-nowrap transition-all shrink-0',
                  tab === t ? 'bg-[#7C3AED] text-white shadow-[0_2px_6px_rgba(124,58,237,0.3)]' : 'bg-[#F3F4F6] text-[#6B7280] hover:bg-[#E5E7EB]')}>
                {t}
                {t === 'Active' && activeCnt > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 bg-[#EF4444] text-white text-[10px] rounded-full">{activeCnt}</span>
                )}
                {t === 'Unassigned' && unassignedCnt > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 bg-[#EF4444] text-white text-[10px] rounded-full">{unassignedCnt}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6">
          {loading ? (
            <div className="space-y-3">
              {[...Array(8)].map((_, i) => <div key={i} className="h-16 bg-white rounded-2xl border border-[#E5E7EB] animate-pulse" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center py-24 gap-3 text-[#9CA3AF]">
              <CheckCircle className="w-12 h-12" strokeWidth={1} />
              <p className="text-[15px] font-semibold text-[#374151]">No orders found</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-[#E5E7EB] overflow-x-auto shadow-zippy-sm">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr className="border-b border-[#F3F4F6]">
                    {['Order', 'Customer', 'Restaurant', 'Status', 'Rider', 'Grocery Partner', 'Store Partner', 'Paid online', 'Cash on delivery', 'Pending', 'Total', 'Note', 'Time'].map((h) => (
                      <th key={h} className="text-left text-[11.5px] font-[600] text-[#9CA3AF] px-5 py-3">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F8FAFC]">
                  {filtered.slice(0, visibleCount).map((o) => {
                    const cfg = STATUS_CFG[o.status] ?? STATUS_CFG.pending
                    const Icon = cfg.icon
                    const restName = Array.isArray(o.restaurants) ? o.restaurants[0]?.name : (o.restaurants as { name: string } | null)?.name
                    const isFinal = ['delivered', 'cancelled'].includes(o.status)
                    const isExpanded = expandedId === o.id
                    const payCfg = o.payment_status ? (PAYMENT_STATUS_CFG[o.payment_status] ?? null) : null
                    return (
                      <Fragment key={o.id}>
                      <tr onClick={() => setExpandedId(isExpanded ? null : o.id)}
                        className="hover:bg-[#FAFAFA] transition-colors cursor-pointer">
                        <td className="px-5 py-3.5 text-[12px] font-mono text-[#6B7280]">
                          <span className="flex items-center gap-1.5">
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />}
                            {o.id.slice(0,8).toUpperCase()}
                          </span>
                          {o.source && (
                            <span className={cn('inline-block mt-1 ml-5 px-2 py-0.5 rounded-full text-[10px] font-[700] font-sans',
                              o.source === 'app' ? 'bg-[#DBEAFE] text-[#1D4ED8]' : 'bg-[#F3E8FF] text-[#7C3AED]')}>
                              {o.source === 'app' ? 'App' : o.source === 'website' ? 'Website' : o.source}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="text-[13px] font-[600] text-[#111827]">{o.customer_name ?? '—'}</p>
                          {o.customer_phone && <p className="text-[11.5px] text-[#9CA3AF]">{o.customer_phone}</p>}
                        </td>
                        <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                          {isFinal ? (
                            <span className="text-[12.5px] text-[#6B7280]">{restName ?? '—'}</span>
                          ) : (
                            <select value={o.restaurant_id ?? ''} onChange={(e) => assignRestaurant(o.id, e.target.value)}
                              className={cn('px-2 py-1 border rounded-lg text-[12px] bg-white outline-none focus:border-[#7C3AED] max-w-[150px]',
                                o.restaurant_id ? 'border-[#E5E7EB] text-[#374151]' : 'border-[#FECACA] text-[#DC2626]')}>
                              <option value="">Unassigned</option>
                              {restaurantList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                            </select>
                          )}
                          {!isFinal && isHeld(o.notes) && (() => {
                            const rid = heldRestaurantId(o.notes)
                            const heldName = rid ? restaurantList.find((r) => r.id === rid)?.name ?? 'the restaurant' : null
                            return (
                              <div className="mt-1.5 max-w-[170px]">
                                <p className="text-[10.5px] font-[700] text-[#7C3AED] leading-tight">ON HOLD · outside area<br />Ordered from: {heldName ?? 'not a restaurant order'}</p>
                                {rid && (
                                  <button onClick={() => assignRestaurant(o.id, rid)}
                                    className="mt-1 px-2 py-1 bg-[#7C3AED] text-white text-[10.5px] font-[700] rounded-md hover:bg-[#6D28D9]">
                                    Send to {heldName}
                                  </button>
                                )}
                              </div>
                            )
                          })()}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="flex items-center gap-1.5 text-[11.5px] font-medium px-2.5 py-1 rounded-full w-fit" style={{ background: cfg.bg, color: cfg.color }}>
                            <Icon className="w-3 h-3" /> {cfg.label}
                          </span>
                          {/* The order row is always written before the customer
                              is sent to Cashfree, so an unpaid online leg means
                              money never arrived — flag it rather than let it
                              read like a normal pending order. */}
                          {notPlaced(o) && (
                            <span className="block mt-1 text-[10.5px] font-[600] text-[#DC2626] leading-tight">
                              Not placed · {notPlaced(o)}
                            </span>
                          )}
                          {o.delay_issue && (
                            <span className="flex items-center gap-1 mt-1 text-[10.5px] font-[600] text-[#D97706] leading-tight">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              {o.delay_minutes ? `+${o.delay_minutes}m — ` : ''}{o.delay_issue}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                          {isFinal ? (
                            <span className="text-[12px] text-[#9CA3AF]">{partnerName(o.delivery_partner_id) ?? '—'}</span>
                          ) : (
                            <select value={o.delivery_partner_id ?? ''} onChange={(e) => assignOrder(o.id, e.target.value)}
                              className={cn('px-2.5 py-1.5 border rounded-lg text-[12px] outline-none bg-white transition-all max-w-[150px]',
                                o.delivery_partner_id ? 'border-[#BBF7D0] text-[#16A34A] font-medium' : 'border-[#FECACA] text-[#DC2626]')}>
                              <option value="">Unassigned</option>
                              {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                          )}
                        </td>
                        <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                          {o.order_type !== 'grocery' ? (
                            <span className="text-[12px] text-[#9CA3AF]">—</span>
                          ) : isFinal ? (
                            <span className="text-[12px] text-[#9CA3AF]">{groceryPartnerName(o.grocery_partner_id) ?? '—'}</span>
                          ) : (
                            <select value={o.grocery_partner_id ?? ''} onChange={(e) => assignGroceryPartner(o.id, e.target.value)}
                              className={cn('px-2.5 py-1.5 border rounded-lg text-[12px] outline-none bg-white transition-all max-w-[150px]',
                                o.grocery_partner_id ? 'border-[#BBF7D0] text-[#16A34A] font-medium' : 'border-[#FECACA] text-[#DC2626]')}>
                              <option value="">Unassigned</option>
                              {groceryPartners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                          )}
                        </td>
                        <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                          {o.order_type !== 'grocery' ? (
                            <span className="text-[12px] text-[#9CA3AF]">—</span>
                          ) : isFinal ? (
                            <span className="text-[12px] text-[#9CA3AF]">{storePartnerName(o.store_partner_id) ?? '—'}</span>
                          ) : (
                            <select value={o.store_partner_id ?? ''} onChange={(e) => assignStorePartner(o.id, e.target.value)}
                              className={cn('px-2.5 py-1.5 border rounded-lg text-[12px] outline-none bg-white transition-all max-w-[150px]',
                                o.store_partner_id ? 'border-[#BBF7D0] text-[#16A34A] font-medium' : 'border-[#FECACA] text-[#DC2626]')}>
                              <option value="">Unassigned</option>
                              {storePartners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                          )}
                        </td>
                        {/* Split payments take 50% online and 50% cash, so the
                            two legs are shown separately rather than only the total. */}
                        <td className="px-5 py-3.5 text-[13px]">
                          {Number(o.online_amount ?? 0) > 0 ? (
                            <>
                              <span className="font-[700] text-[#16A34A]">₹{formatMoney(o.online_amount)}</span>
                              <span className="block text-[11px] text-[#9CA3AF] capitalize">
                                {o.payment_method ?? '—'} · {o.payment_status ?? 'pending'}
                              </span>
                            </>
                          ) : <span className="text-[#9CA3AF]">—</span>}
                        </td>
                        <td className="px-5 py-3.5 text-[13px]">
                          {Number(o.cod_amount ?? 0) > 0 ? (
                            <span className="font-[700] text-[#D97706]">₹{formatMoney(o.cod_amount)}</span>
                          ) : <span className="text-[#9CA3AF]">—</span>}
                        </td>
                        {/* Outstanding = total less what has actually been received.
                            The online leg counts once payment_status moves past
                            "pending"; the cash leg only once the rider records
                            collecting it. */}
                        <td className="px-5 py-3.5 text-[13px]">
                          {(() => {
                            const onlinePaid = ['partially_paid', 'paid'].includes(o.payment_status ?? '') ? Number(o.online_amount ?? 0) : 0
                            const cashPaid = (o.payment_status === 'paid' || o.cash_collected_at) ? Number(o.cod_amount ?? 0) : 0
                            const pending = Math.max(0, Number(o.total) - onlinePaid - cashPaid)
                            return pending > 0
                              ? <span className="font-[700] text-[#DC2626]">₹{formatMoney(pending)}</span>
                              : <span className="font-[600] text-[#16A34A]">Settled</span>
                          })()}
                        </td>
                        <td className="px-5 py-3.5 text-[13px] font-[700] text-[#111827]">₹{formatMoney(o.total)}</td>
                        <td className="px-5 py-3.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            defaultValue={o.notes ?? ''}
                            onBlur={(e) => { if (e.target.value !== (o.notes ?? '')) saveNote(o.id, e.target.value.trim()) }}
                            placeholder="Add note..."
                            className="w-36 px-2 py-1 border border-[#E5E7EB] rounded-lg text-[12px] outline-none focus:border-[#7C3AED] bg-white"
                          />
                          {o.status === 'cancelled' && riderCancellation(o.notes)?.reason && (
                            <p title={riderCancellation(o.notes)!.reason} className="mt-1 w-36 line-clamp-2 text-[11px] font-[600] leading-snug text-[#B91C1C]">
                              Reason: {riderCancellation(o.notes)!.reason}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-[12px] text-[#9CA3AF]">
                          <span className="block"><TimeAgo date={o.placed_at} /></span>
                          <span className="block text-[11px]">{formatDateTime(o.placed_at)}</span>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[#FAFAFA]">
                          <td colSpan={13} className="px-5 py-4 border-t border-b border-[#F3F4F6]">
                            {riderCancellation(o.notes) && (
                              <div className="mb-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3">
                                <p className="text-[11px] font-[700] uppercase tracking-wide text-[#B91C1C]">
                                  Cancelled by rider{riderCancellation(o.notes)!.by ? ` ${riderCancellation(o.notes)!.by}` : ''}{riderCancellation(o.notes)!.when ? ` · ${riderCancellation(o.notes)!.when}` : ''}
                                </p>
                                <p className="mt-1 whitespace-pre-wrap text-[13.5px] font-[600] text-[#7F1D1D]">{riderCancellation(o.notes)!.reason}</p>
                              </div>
                            )}
                            <div className="grid sm:grid-cols-3 gap-4">
                              <div>
                                <p className="flex items-center gap-1.5 text-[11px] font-[600] text-[#9CA3AF] uppercase tracking-wide mb-1.5"><Phone className="w-3 h-3" /> Contact</p>
                                <p className="text-[13px] text-[#111827] font-medium">{o.customer_name ?? '—'}</p>
                                <p className="text-[12.5px] text-[#6B7280]">{o.customer_phone ?? '—'}</p>
                              </div>
                              <div>
                                <p className="flex items-center gap-1.5 text-[11px] font-[600] text-[#9CA3AF] uppercase tracking-wide mb-1.5"><MapPin className="w-3 h-3" /> Delivery address</p>
                                <p className="text-[12.5px] text-[#374151]">{o.address ?? '—'}</p>
                                {o.delivery_latitude && o.delivery_longitude && (
                                  <>
                                    <LiveTrackingMap
                                      riderLocation={null}
                                      dropLocation={{ lat: o.delivery_latitude, lng: o.delivery_longitude }}
                                      showRiderStatus={false}
                                      className="h-32 mt-2 rounded-lg overflow-hidden"
                                    />
                                    <a href={`https://www.google.com/maps/dir/?api=1&destination=${o.delivery_latitude},${o.delivery_longitude}`}
                                      target="_blank" rel="noopener noreferrer"
                                      className="flex items-center gap-1.5 text-[11.5px] font-[600] text-[#16A34A] hover:underline mt-1.5">
                                      <ExternalLink className="w-3 h-3" /> Open in Maps
                                    </a>
                                  </>
                                )}
                              </div>
                              <div>
                                <p className="flex items-center gap-1.5 text-[11px] font-[600] text-[#9CA3AF] uppercase tracking-wide mb-1.5"><CreditCard className="w-3 h-3" /> Payment</p>
                                <p className="text-[12.5px] text-[#374151] capitalize">{o.payment_method ?? '—'}</p>
                                {payCfg && (
                                  <span className="inline-block mt-1 text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ background: payCfg.bg, color: payCfg.color }}>
                                    {payCfg.label}
                                  </span>
                                )}
                              </div>
                            </div>

                            <p className="flex items-center gap-1.5 text-[11px] font-[600] text-[#9CA3AF] uppercase tracking-wide mt-4 mb-2"><Package className="w-3 h-3" /> Items</p>
                            {o.order_items?.length ? (
                              <div className="space-y-2">
                                {o.order_items.map((item, i) => (
                                  <div key={i} className="flex items-center gap-3 bg-white border border-[#F3F4F6] rounded-lg px-3 py-2">
                                    {item.image_url ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img src={item.image_url} alt={item.name} className="w-9 h-9 rounded-md object-cover shrink-0" />
                                    ) : (
                                      <div className="w-9 h-9 rounded-md bg-[#F3F4F6] flex items-center justify-center shrink-0">
                                        <Package className="w-4 h-4 text-[#9CA3AF]" />
                                      </div>
                                    )}
                                    <span className="flex-1 text-[12.5px] text-[#111827]">{item.name}</span>
                                    <span className="text-[12px] text-[#6B7280]">× {item.quantity}</span>
                                    <span className="text-[12.5px] font-[600] text-[#111827] w-16 text-right">₹{Math.round(item.price * item.quantity)}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[12.5px] text-[#9CA3AF]">No item details recorded for this order.</p>
                            )}

                            {o.delivery_partner_id && (
                              <>
                                <p className="text-[11px] font-[600] text-[#9CA3AF] uppercase tracking-wide mt-4 mb-2">Customer ↔ rider chat</p>
                                <OrderChat orderId={o.id} viewer="admin" className="max-w-md" />
                              </>
                            )}

                            {o.status === 'cancelled' && (
                              <div className="flex flex-wrap items-center gap-3 mt-4 pt-3 border-t border-[#F3F4F6]">
                                <button onClick={() => reviveOrder(o.id)}
                                  className="px-3.5 py-1.5 bg-[#16A34A] text-white rounded-lg text-[12px] font-[700] hover:bg-[#15803D] transition-all">
                                  Revive order
                                </button>
                                <span className="text-[11.5px] text-[#6B7280]">Moves it back to Confirmed, with no rider, so it shows up again.</span>
                              </div>
                            )}

                            {!['delivered', 'cancelled'].includes(o.status) && (
                              <div className="flex items-center gap-2 mt-4 pt-3 border-t border-[#F3F4F6]">
                                {o.delivery_partner_id && (
                                  <button onClick={() => assignOrder(o.id, '')}
                                    className="px-3 py-1.5 border border-[#E5E7EB] rounded-lg text-[12px] font-[600] text-[#374151] hover:bg-white transition-all">
                                    Unassign rider
                                  </button>
                                )}
                                {editingDelay !== o.id && (
                                  o.delay_issue ? (
                                    <>
                                      <button onClick={() => { setEditingDelay(o.id); setDelayIssueDraft(o.delay_issue ?? ''); setDelayMinutesDraft(o.delay_minutes?.toString() ?? '') }}
                                        className="px-3 py-1.5 border border-[#FDE68A] text-[#D97706] rounded-lg text-[12px] font-[600] hover:bg-[#FFFBEB] transition-all">
                                        Edit delay
                                      </button>
                                      <button onClick={() => saveDelay(o.id, '', null)}
                                        className="px-3 py-1.5 border border-[#E5E7EB] rounded-lg text-[12px] font-[600] text-[#374151] hover:bg-white transition-all">
                                        Clear delay
                                      </button>
                                    </>
                                  ) : (
                                    <button onClick={() => { setEditingDelay(o.id); setDelayIssueDraft(''); setDelayMinutesDraft('') }}
                                      className="flex items-center gap-1.5 px-3 py-1.5 border border-[#FDE68A] text-[#D97706] rounded-lg text-[12px] font-[600] hover:bg-[#FFFBEB] transition-all">
                                      <AlertTriangle className="w-3.5 h-3.5" /> Report delay
                                    </button>
                                  )
                                )}
                                {confirmCancel === o.id ? (
                                  <>
                                    <span className="text-[12px] text-[#6B7280]">Cancel this order?</span>
                                    <button onClick={() => cancelOrder(o.id)}
                                      className="px-3 py-1.5 bg-[#DC2626] text-white rounded-lg text-[12px] font-[700] hover:bg-[#B91C1C] transition-all">
                                      Yes, cancel
                                    </button>
                                    <button onClick={() => setConfirmCancel(null)}
                                      className="px-3 py-1.5 border border-[#E5E7EB] rounded-lg text-[12px] font-[600] text-[#374151] hover:bg-white transition-all">
                                      Keep
                                    </button>
                                  </>
                                ) : (
                                  <button onClick={() => setConfirmCancel(o.id)}
                                    className="px-3 py-1.5 border border-[#FECACA] text-[#DC2626] rounded-lg text-[12px] font-[600] hover:bg-[#FEF2F2] transition-all">
                                    Cancel order
                                  </button>
                                )}
                              </div>
                            )}

                            {editingDelay === o.id && (
                              <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-[#F3F4F6] bg-[#FFFBEB] -mx-5 px-5 py-3">
                                <input
                                  value={delayIssueDraft}
                                  onChange={(e) => setDelayIssueDraft(e.target.value)}
                                  placeholder="What's the issue? e.g. Restaurant is busy"
                                  className="flex-1 min-w-[200px] px-3 py-1.5 border border-[#FDE68A] rounded-lg text-[12.5px] outline-none focus:border-[#D97706] bg-white"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  value={delayMinutesDraft}
                                  onChange={(e) => setDelayMinutesDraft(e.target.value)}
                                  placeholder="Delay (min)"
                                  className="w-28 px-3 py-1.5 border border-[#FDE68A] rounded-lg text-[12.5px] outline-none focus:border-[#D97706] bg-white"
                                />
                                <button
                                  disabled={!delayIssueDraft.trim()}
                                  onClick={() => saveDelay(o.id, delayIssueDraft.trim(), delayMinutesDraft ? Number(delayMinutesDraft) : null)}
                                  className="px-3 py-1.5 bg-[#D97706] text-white rounded-lg text-[12px] font-[700] hover:bg-[#B45309] transition-all disabled:opacity-50">
                                  Save — shows on customer&apos;s tracking page
                                </button>
                                <button onClick={() => setEditingDelay(null)}
                                  className="px-3 py-1.5 border border-[#E5E7EB] rounded-lg text-[12px] font-[600] text-[#374151] hover:bg-white transition-all">
                                  Cancel
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
              <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[#F3F4F6] text-[12px] text-[#6B7280]">
                <span>
                  Showing {Math.min(visibleCount, filtered.length)} of {filtered.length} orders
                  {loadingOlder && ' — loading older orders…'}
                </span>
                {filtered.length > visibleCount && (
                  <button onClick={() => setVisibleCount((c) => c + 200)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#7C3AED] text-white font-[600] hover:bg-[#6D28D9]">
                    Show 200 more
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import { format, isToday, isYesterday } from 'date-fns'
import Image from 'next/image'
import { Search, ChefHat, Truck, CheckCircle, XCircle, Clock, AlertCircle, Phone, MessageSquare, Loader2, Volume2, VolumeX, BellRing, MapPin, Bike, X, Filter } from 'lucide-react'
import RestaurantSidebar from '@/components/restaurant/RestaurantSidebar'
import LiveTrackingMap from '@/components/LiveTrackingMap'
import { cn, formatDateTime, toLocalDateInput } from '@/lib/utils'
import { unlockAudio, startAlarm, stopAlarm } from '@/lib/orderAlarm'
import TimeAgo from '@/components/TimeAgo'
import DelayedStrip from '@/components/DelayedStrip'
import { useNow } from '@/lib/useNow'
import { DELAYED_AFTER_MIN, DELAYED_MAX_AGE_MIN, delayedMinutes } from '@/lib/delay'

import { stripAddOns } from '@/lib/addOns'
import { changeTicker, ordersSignature } from '@/lib/orderSync'
const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

const STATUS_CFG: Record<string, { label: string; color: string; bg: string; icon: typeof ChefHat; next?: string; nextLabel?: string }> = {
  confirmed:        { label: 'Confirmed',   color: '#0891B2', bg: '#ECFEFF', icon: AlertCircle, next: 'preparing',        nextLabel: 'Start Preparing' },
  preparing:        { label: 'Preparing',   color: '#D97706', bg: '#FFFBEB', icon: ChefHat,     next: 'out_for_delivery', nextLabel: 'Ready for Pickup' },
  // Deliberately has no `next`: completing an order is the delivery partner's
  // call, not the kitchen's. The rider's own panel stamps delivered_at, settles
  // COD payment status and credits the rider — none of which happened when a
  // restaurant marked it delivered from here.
  out_for_delivery: { label: 'With rider' ,  color: '#7C3AED', bg: '#F5F3FF', icon: Truck },
  delivered:        { label: 'Delivered',   color: '#16A34A', bg: '#DCFCE7', icon: CheckCircle },
  cancelled:        { label: 'Cancelled',   color: '#DC2626', bg: '#FEF2F2', icon: XCircle },
  pending:          { label: 'Pending',     color: '#6B7280', bg: '#F3F4F6', icon: Clock,        next: 'confirmed',        nextLabel: 'Confirm Order' },
}

const TABS = ['All', 'Active', 'Preparing', 'Delivered', 'Cancelled']

type OrderItem = { name: string; quantity: number; price: number; image_url: string | null; product_type?: string | null }
type Order = {
  id: string; status: string; total: number; customer_name: string | null
  customer_phone: string | null; placed_at: string; address: string | null
  delivery_latitude: number | null; delivery_longitude: number | null
  delivery_partner_id: string | null
  order_items: OrderItem[]
}
type Restaurant = { id: string; name: string; slug: string; is_open?: boolean }
type DeliveryPartner = { id: string; name: string; phone: string | null }

function etaMinutes(placedAt: string, status: string) {
  const mins = Math.floor((Date.now() - new Date(placedAt).getTime()) / 60000)
  const eta = status === 'confirmed' ? 25 - mins : status === 'preparing' ? 15 - mins : status === 'out_for_delivery' ? 8 - mins : null
  return eta !== null && eta > 0 ? `${eta} min` : null
}

function dayLabel(dateKey: string) {
  const d = new Date(`${dateKey}T00:00:00`)
  if (isToday(d)) return 'Today'
  if (isYesterday(d)) return 'Yesterday'
  return format(d, 'EEEE, d MMM')
}

// Buckets orders by the day they were placed, most recent day first, without
// reordering the underlying (already-sorted) list.
function groupByDay(list: Order[]) {
  const buckets: Record<string, Order[]> = {}
  for (const o of list) {
    const key = toLocalDateInput(o.placed_at)
    ;(buckets[key] ??= []).push(o)
  }
  return Object.entries(buckets).sort((a, b) => b[0].localeCompare(a[0]))
}


// Announced orders are remembered per browser so reopening the panel — or a tab
// left open since yesterday — doesn't replay the alarm for orders already seen.
const ANNOUNCED_KEY = 'zippy-announced-orders'

function loadAnnounced(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(ANNOUNCED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

function rememberAnnounced(id: string) {
  try {
    const next = [...loadAnnounced(), id].slice(-500) // bounded
    localStorage.setItem(ANNOUNCED_KEY, JSON.stringify(next))
  } catch {
    // storage unavailable — the in-memory guard still applies for this session
  }
}


// The stages a shop controls. "delivered" is deliberately absent — completing an
// order is the rider's call and stamps delivery/payment fields this panel can't set.
const SHOP_STAGES: { value: string; label: string }[] = [
  { value: 'pending',          label: 'New order' },
  { value: 'confirmed',        label: 'Confirmed' },
  { value: 'preparing',        label: 'Preparing' },
  { value: 'out_for_delivery', label: 'Ready for pickup' },
  { value: 'cancelled',        label: 'Cancelled' },
]

export default function SlugOrdersPage() {
  const { slug } = useParams<{ slug: string }>()
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null)
  const [togglingOpen, setTogglingOpen] = useState(false)

  // The restaurant switches itself ON (taking orders) or OFF (closed) from here, so it is reachable in the app and the Windows program too.
  async function toggleOpen() {
    if (!restaurant || togglingOpen) return
    const desired = !restaurant.is_open
    if (!desired && !window.confirm('Turn the restaurant OFF? Customers will see it as closed and cannot order.')) return
    setTogglingOpen(true)
    const { error } = await supabase.from('restaurants').update({ is_open: desired }).eq('id', restaurant.id)
    if (error) alert(`Could not update: ${error.message}`)
    else {
      const { data } = await supabase.from('restaurants').select('is_open').eq('id', restaurant.id).single()
      setRestaurant((r) => r ? { ...r, is_open: data?.is_open ?? desired } : r)
    }
    setTogglingOpen(false)
  }
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('All')
  const [search, setSearch] = useState('')
  // No date selected by default, so the list runs on continuously: Today,
  // Yesterday, then each earlier day. (Defaulting to today hid every other
  // day's delivered/cancelled orders while still showing old unresolved ones.)
  const [dateFilter, setDateFilter] = useState('')
  const [advancing, setAdvancing] = useState<string | null>(null)
  const [soundOn, setSoundOn] = useState(true)
  const [newOrderFlash, setNewOrderFlash] = useState(false)
  const [pendingOrder, setPendingOrder] = useState<Order | null>(null)
  // Orders already shown in the popup, so later updates don't re-pop them.
  const poppedRef = useRef<Set<string>>(new Set())
  // Set once the panel knows which shop it is, so the refresh fallbacks below
  // can reload without re-reading the slug.
  const idRef = useRef<string | null>(null)
  const [partners, setPartners] = useState<DeliveryPartner[]>([])
  const [mapOrder, setMapOrder] = useState<Order | null>(null)
  const soundOnRef = useRef(true)
  soundOnRef.current = soundOn

  const partnerFor = useCallback((id: string | null) => partners.find((p) => p.id === id) ?? null, [partners])

  const loadOrders = useCallback(async (restaurantId: string) => {
    const { data } = await supabase
      .from('orders')
      .select('id, status, total, customer_name, customer_phone, placed_at, address, delivery_latitude, delivery_longitude, delivery_partner_id, order_items(name, quantity, price, image_url, product_type)')
      .eq('restaurant_id', restaurantId)
      .order('placed_at', { ascending: false })
      // A busy day runs well past 50 orders; capping here made them vanish
      // from the panel entirely.
      .limit(500)
    const rows = stripAddOns((data as unknown as Order[]) ?? [])
    setOrders(rows)
    return rows
  }, [])

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null
    let cancelled = false
    let pollId: ReturnType<typeof setInterval> | null = null

    // Realtime alone isn't enough: the socket drops on backgrounding or a
    // network change and the panel then sits frozen on stale data.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && idRef.current) loadOrders(idRef.current)
    }

    async function init() {
      const { data: rest } = await supabase
        .from('restaurants')
        .select('id, name, slug, is_open')
        .eq('slug', slug)
        .single()
      if (!rest || cancelled) { setLoading(false); return }
      setRestaurant(rest as Restaurant)
      idRef.current = rest.id
      const [{ data: partnerRows }, loaded] = await Promise.all([
        supabase.from('delivery_partners').select('id, name, phone'),
        loadOrders(rest.id),
      ])
      setPartners((partnerRows as DeliveryPartner[]) ?? [])
      setLoading(false)

      // A shop that opens the panel after an order arrived would otherwise see
      // nothing: the popup only fired on a live INSERT, so anything placed while
      // the tab was shut stayed silent. Ring for whatever is still un-actioned
      // at load, the way the rider panel already does.
      // Only ring for something genuinely new. Matching on status alone meant a
      // stale order sitting in "pending" from days ago re-triggered the alarm
      // every single time the panel was opened, including in an old tab. It has
      // to be recent AND not already announced on this device.
      const FRESH_MS = 30 * 60 * 1000
      const seen = loadAnnounced()
      const waiting = loaded.find((o) =>
        o.status === 'pending' &&
        Date.now() - new Date(o.placed_at).getTime() < FRESH_MS &&
        !seen.has(o.id)
      )
      if (waiting) {
        rememberAnnounced(waiting.id)
        setPendingOrder(waiting)
        if (soundOnRef.current) startAlarm('New order')
      }

      channel = supabase
        .channel(`restaurant-orders-${rest.id}-${Date.now()}`)
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'orders',
          filter: `restaurant_id=eq.${rest.id}`,
        }, (payload) => {
          if (payload.eventType === 'INSERT') {
            const row = payload.new as Record<string, unknown>
            setPendingOrder({
              id: row.id as string,
              status: row.status as string,
              total: row.total as number,
              customer_name: row.customer_name as string | null,
              customer_phone: row.customer_phone as string | null,
              placed_at: row.placed_at as string,
              address: row.address as string | null,
              delivery_latitude: row.delivery_latitude as number | null,
              delivery_longitude: row.delivery_longitude as number | null,
              delivery_partner_id: row.delivery_partner_id as string | null,
              order_items: [],
            })
            if (soundOnRef.current) startAlarm()
            setNewOrderFlash(true)
            setTimeout(() => setNewOrderFlash(false), 4000)
          }
          loadOrders(rest.id)
        })
        .subscribe()

      // Reloading up to 500 orders every 30 s was most of the app's data use. Ask a tiny question instead and
      // reload only when the answer changes (see lib/orderSync.ts).
      const tick = changeTicker(() => ordersSignature(supabase, 'restaurant_id', rest.id), () => loadOrders(rest.id))
      pollId = setInterval(tick, 30000)
      document.addEventListener('visibilitychange', onVisible)
      window.addEventListener('online', onVisible)
      window.addEventListener('focus', onVisible)
    }
    init()

    return () => {
      cancelled = true
      if (pollId) clearInterval(pollId)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
      window.removeEventListener('focus', onVisible)
      if (channel) supabase.removeChannel(channel)
      stopAlarm()
    }
  }, [slug, loadOrders])

  function acceptPendingOrder() {
    stopAlarm()
    setPendingOrder(null)
  }

  async function advance(orderId: string, nextStatus: string) {
    if (nextStatus === 'cancelled' && !confirm('Are you sure you want to cancel this order? This cannot be undone.')) return
    setAdvancing(orderId)
    await supabase.from('orders').update({ status: nextStatus }).eq('id', orderId)
    setOrders((prev) => prev.map((o) => o.id === orderId ? { ...o, status: nextStatus } : o))
    setAdvancing(null)
  }

  // Orders the kitchen has not got ready 50+ minutes after they were placed.
  const nowMs = useNow()
  const delayedOrders = orders
    .filter((o) => ['pending', 'confirmed', 'preparing'].includes(o.status))
    .map((o) => ({ o, mins: delayedMinutes(o.placed_at, nowMs) }))
    .filter(({ mins }) => mins >= DELAYED_AFTER_MIN && mins < DELAYED_MAX_AGE_MIN)
    .sort((a, b) => b.mins - a.mins)
  const jumpToOrder = (id: string) => {
    const el = document.getElementById(`order-${id}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el?.classList.add('ring-2', 'ring-[#DC2626]')
    setTimeout(() => el?.classList.remove('ring-2', 'ring-[#DC2626]'), 2500)
  }

  const filtered = orders.filter((o) => {
    const matchTab =
      activeTab === 'All'       ? true :
      activeTab === 'Active'    ? !['delivered','cancelled'].includes(o.status) :
      activeTab === 'Preparing' ? o.status === 'preparing' :
      activeTab === 'Delivered' ? o.status === 'delivered' :
      activeTab === 'Cancelled' ? o.status === 'cancelled' : true
    const q = search.toLowerCase()
    const matchSearch = !q || (o.customer_name ?? '').toLowerCase().includes(q) || o.id.toLowerCase().includes(q)
    // Only unresolved orders bypass the date picker — delivered and cancelled
    // are both "done" and reset with the day like everything else.
    const matchDate = !['delivered','cancelled'].includes(o.status) || !dateFilter || toLocalDateInput(o.placed_at) === dateFilter
    return matchTab && matchSearch && matchDate
  })

  const activeCnt = orders.filter((o) => !['delivered','cancelled'].includes(o.status)).length
  const dayGroups = groupByDay(filtered)

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-[#F8FAFC]">
      <RestaurantSidebar restaurant={restaurant} />
      <main className="flex-1 overflow-auto">
        <div className="bg-white border-b border-[#E5E7EB] px-6 py-4 sticky top-0 z-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-[18px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>Orders</h1>
              <p className="text-[12.5px] text-[#9CA3AF]">
                {activeCnt} active
                <span className="ml-2 inline-flex items-center gap-1 text-[#16A34A] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] animate-pulse inline-block" /> Live
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button onClick={toggleOpen} disabled={togglingOpen || restaurant?.is_open === undefined}
                title={restaurant?.is_open ? 'Restaurant is ON (taking orders) — click to turn OFF' : 'Restaurant is OFF (closed) — click to turn ON'}
                className={cn('shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-[700] border transition-all disabled:opacity-60',
                  restaurant?.is_open ? 'bg-[#16A34A] border-[#16A34A] text-white' : 'bg-[#F3F4F6] border-[#D1D5DB] text-[#6B7280]')}>
                <span className={cn('inline-block w-2 h-2 rounded-full', restaurant?.is_open ? 'bg-white' : 'bg-[#9CA3AF]')} />
                {restaurant?.is_open ? 'ON · Open' : 'OFF · Closed'}
              </button>
              <button
                onClick={() => { unlockAudio(); if (soundOn) stopAlarm(); setSoundOn(!soundOn) }}
                title={soundOn ? 'New-order alarm is ON — click to mute' : 'Alarm muted — click to enable'}
                className={cn('shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-[600] border transition-all',
                  soundOn ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]' : 'bg-[#F3F4F6] border-[#E5E7EB] text-[#9CA3AF]')}>
                {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                {soundOn ? 'Alarm On' : 'Muted'}
              </button>
              <div className="flex-1 sm:flex-none flex items-center gap-2 px-3.5 py-2 border border-[#E5E7EB] rounded-xl bg-[#F8FAFC] focus-within:border-[#16A34A] transition-all">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                <input value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search orders..."
                  className="bg-transparent text-[13px] text-[#111827] placeholder:text-[#9CA3AF] outline-none w-full sm:w-40 min-w-0" />
              </div>
              <div className="shrink-0 flex items-center gap-2 px-3.5 py-2 border border-[#E5E7EB] rounded-xl bg-[#F8FAFC] focus-within:border-[#16A34A] transition-all">
                <Filter className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)}
                  className="bg-transparent text-[13px] text-[#111827] outline-none" />
                {dateFilter && (
                  <button onClick={() => setDateFilter('')} title="Clear date filter" className="shrink-0 text-[#9CA3AF] hover:text-[#374151]">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {dateFilter !== toLocalDateInput(new Date().toISOString()) && (
                <button onClick={() => setDateFilter(toLocalDateInput(new Date().toISOString()))}
                  className="shrink-0 px-3 py-2 rounded-xl text-[12.5px] font-[600] border border-[#E5E7EB] text-[#374151] hover:border-[#D1D5DB] transition-all">
                  Today
                </button>
              )}
            </div>
          </div>
          {newOrderFlash && (
            <div className="mt-3 flex items-center gap-2 px-4 py-2.5 bg-[#16A34A] rounded-xl animate-pulse">
              <BellRing className="w-4 h-4 text-white" />
              <span className="text-[13px] font-[700] text-white">New order received!</span>
            </div>
          )}
          <div className="flex gap-1 mt-4 overflow-x-auto">
            {TABS.map((tab) => (
              <button key={tab} onClick={() => setActiveTab(tab)}
                className={cn('px-4 py-1.5 rounded-xl text-[12.5px] font-medium whitespace-nowrap transition-all shrink-0',
                  activeTab === tab ? 'bg-[#16A34A] text-white shadow-[0_2px_6px_rgba(22,163,74,0.3)]' : 'bg-[#F3F4F6] text-[#6B7280] hover:bg-[#E5E7EB]')}>
                {tab}
                {tab === 'Active' && activeCnt > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 bg-[#EF4444] text-white text-[10px] rounded-full">{activeCnt}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6">
          <div className="mb-4 empty:hidden">
            <DelayedStrip
              items={delayedOrders.map(({ o, mins }) => ({ id: o.id, name: o.customer_name ?? 'Customer', minutes: mins }))}
              onSelect={jumpToOrder}
            />
          </div>
          {loading ? (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-8 h-8 text-[#16A34A] animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-20">
              <CheckCircle className="w-12 h-12 text-[#D1D5DB]" strokeWidth={1} />
              <p className="text-[15px] font-semibold text-[#374151]">No orders found</p>
              {orders.length === 0 && <p className="text-[13px] text-[#9CA3AF]">Orders will appear here in real-time as customers place them</p>}
              {orders.length > 0 && dateFilter && <p className="text-[13px] text-[#9CA3AF]">Pick another date above, or clear it to see every day.</p>}
            </div>
          ) : (
            <div className="space-y-6">
            {dayGroups.map(([dateKey, dayOrders]) => (
              <div key={dateKey}>
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-[11.5px] font-[700] text-[#6B7280] uppercase tracking-wide">{dayLabel(dateKey)}</span>
                  <span className="text-[11px] text-[#9CA3AF]">({dayOrders.length})</span>
                  <div className="flex-1 h-px bg-[#E5E7EB]" />
                </div>
                <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
              {dayOrders.map((o) => {
                const cfg = STATUS_CFG[o.status] ?? STATUS_CFG.pending
                const Icon = cfg.icon
                const isActive = !['delivered','cancelled'].includes(o.status)
                const eta = isActive ? etaMinutes(o.placed_at, o.status) : null
                const items = Array.isArray(o.order_items) ? o.order_items : []

                return (
                  <div key={o.id} id={`order-${o.id}`} className={cn('bg-white rounded-2xl border overflow-hidden shadow-zippy-sm', isActive ? 'border-[#16A34A]' : 'border-[#E5E7EB]')}>
                    {isActive && (
                      <div className="bg-[#F0FDF4] px-4 py-2 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] animate-pulse" />
                        <span className="text-[11.5px] font-semibold text-[#14532D]">Live Order</span>
                        {eta && <span className="ml-auto text-[11.5px] text-[#16A34A] font-medium flex items-center gap-1"><Clock className="w-3 h-3" /> ETA {eta}</span>}
                      </div>
                    )}
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-0.5">
                            <span className="text-[13px] font-mono font-bold text-[#374151]">{o.id.slice(0,8).toUpperCase()}</span>
                            <span className="text-[11px] px-2 py-0.5 rounded-full font-medium flex items-center gap-1" style={{ background: cfg.bg, color: cfg.color }}>
                              <Icon className="w-3 h-3" /> {cfg.label}
                            </span>
                          </div>
                          <p className="text-[12px] text-[#9CA3AF] break-words">{o.customer_name ?? 'Customer'} · <TimeAgo date={o.placed_at} /></p>
                          <p className="text-[11px] text-[#9CA3AF]">{formatDateTime(o.placed_at)}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[15px] font-[800] text-[#111827]">₹{o.total}</div>
                          <div className="text-[11px] text-[#9CA3AF]">{items.length} item{items.length !== 1 ? 's' : ''}</div>
                        </div>
                      </div>

                      {items.length > 0 && (
                        <div className="bg-[#F8FAFC] rounded-xl p-3 mb-3 space-y-2">
                          {items.map((item, idx) => (
                            <div key={idx} className="flex items-start justify-between gap-2 text-[12.5px]">
                              <div className="flex items-start gap-2 min-w-0">
                                <div className="w-7 h-7 rounded-md overflow-hidden bg-white border border-[#E5E7EB] shrink-0">
                                  {item.image_url && (
                                    <Image src={item.image_url} alt={item.name} width={28} height={28} unoptimized className="w-full h-full object-cover" />
                                  )}
                                </div>
                                <span className="text-[#374151] break-words min-w-0">{item.name} <span className="text-[#9CA3AF] whitespace-nowrap">× {item.quantity}</span></span>
                              </div>
                              <span className="text-[#111827] font-medium shrink-0 whitespace-nowrap">₹{Math.round(item.price * item.quantity)}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {(o.address || o.delivery_partner_id) && (
                        <div className="border border-[#E5E7EB] rounded-xl p-3 mb-3 space-y-2">
                          {o.address && (
                            <div className="flex items-start gap-2">
                              <MapPin className="w-3.5 h-3.5 text-[#9CA3AF] mt-0.5 shrink-0" />
                              <p className="text-[12px] text-[#374151] flex-1 min-w-0 break-words">{o.address}</p>
                              {o.delivery_latitude != null && o.delivery_longitude != null && (
                                <button onClick={() => setMapOrder(o)} className="text-[11px] font-[600] text-[#16A34A] hover:underline shrink-0">Map</button>
                              )}
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <Bike className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                            {partnerFor(o.delivery_partner_id) ? (
                              <>
                                <span className="text-[12px] text-[#374151] flex-1">{partnerFor(o.delivery_partner_id)!.name}</span>
                                {partnerFor(o.delivery_partner_id)!.phone && (
                                  <a href={`tel:${partnerFor(o.delivery_partner_id)!.phone}`} className="text-[11px] font-[600] text-[#16A34A] hover:underline shrink-0">Call rider</a>
                                )}
                              </>
                            ) : (
                              <span className="text-[12px] text-[#9CA3AF] flex-1">No rider assigned yet</span>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {o.customer_phone && (
                            <a href={`tel:${o.customer_phone}`}
                              className="flex items-center gap-1.5 px-3 py-1.5 border border-[#E5E7EB] rounded-xl text-[12px] font-medium text-[#374151] hover:border-[#D1D5DB] transition-all">
                              <Phone className="w-3.5 h-3.5" /> Call
                            </a>
                          )}
                          <button className="flex items-center gap-1.5 px-3 py-1.5 border border-[#E5E7EB] rounded-xl text-[12px] font-medium text-[#374151]">
                            <MessageSquare className="w-3.5 h-3.5" /> Chat
                          </button>
                        </div>
                        {/* Any stage can be picked directly — an order that was
                            missed or advanced by mistake can be put back where it
                            belongs. The change reaches the rider and admin panels
                            through the same orders row they both read. */}
                        {!['delivered', 'cancelled'].includes(o.status) && (
                          <select
                            value={o.status}
                            disabled={advancing === o.id}
                            onChange={(e) => advance(o.id, e.target.value)}
                            className="max-w-full px-3 py-1.5 border border-[#E5E7EB] rounded-xl text-[12px] font-[600] text-[#374151] bg-white outline-none focus:border-[#16A34A] disabled:opacity-60"
                          >
                            {SHOP_STAGES.map((st) => (
                              <option key={st.value} value={st.value}>{st.label}</option>
                            ))}
                          </select>
                        )}
                        {cfg.next && (
                          <button onClick={() => advance(o.id, cfg.next!)} disabled={advancing === o.id}
                            className="flex items-center gap-1.5 px-4 py-1.5 bg-[#16A34A] text-white text-[12px] font-[600] rounded-xl hover:bg-[#15803D] active:scale-95 transition-all shadow-[0_2px_8px_rgba(22,163,74,0.25)] disabled:opacity-60">
                            {advancing === o.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                            {cfg.nextLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
                </div>
              </div>
            ))}
            </div>
          )}
        </div>
      </main>

      {pendingOrder && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div className="relative bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 z-10 text-center order-success-pop">
            <div className="w-16 h-16 bg-[#DCFCE7] rounded-full flex items-center justify-center mx-auto mb-4 animate-pulse">
              <BellRing className="w-8 h-8 text-[#16A34A]" />
            </div>
            <h2 className="text-[19px] font-[800] text-[#111827] mb-1">New Order!</h2>
            <p className="text-[13px] text-[#6B7280] mb-4">{pendingOrder.customer_name ?? 'A customer'} just placed an order</p>
            <div className="bg-[#F8FAFC] rounded-2xl p-4 mb-5 text-left space-y-1.5">
              <div className="flex justify-between text-[13px]">
                <span className="text-[#6B7280]">Order ID</span>
                <span className="font-mono font-[700] text-[#111827]">{pendingOrder.id.slice(0, 8).toUpperCase()}</span>
              </div>
              <div className="flex justify-between text-[13px]">
                <span className="text-[#6B7280]">Total</span>
                <span className="font-[800] text-[#111827]">₹{pendingOrder.total}</span>
              </div>
              {pendingOrder.address && (
                <div className="flex justify-between text-[13px] gap-3">
                  <span className="text-[#6B7280] shrink-0">Address</span>
                  <span className="text-[#111827] text-right line-clamp-2">{pendingOrder.address}</span>
                </div>
              )}
            </div>
            <button onClick={acceptPendingOrder}
              className="w-full py-3.5 bg-[#16A34A] text-white text-[15px] font-[800] rounded-2xl hover:bg-[#15803D] active:scale-[0.98] transition-all shadow-[0_4px_16px_rgba(22,163,74,0.35)]">
              Accept Order
            </button>
            <p className="text-[11px] text-[#9CA3AF] mt-3">The alarm will keep ringing until you accept</p>
          </div>
        </div>
      )}

      {mapOrder && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMapOrder(null)} />
          <div className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md z-10 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#F3F4F6]">
              <h2 className="text-[15px] font-[800] text-[#111827]">Delivery Location</h2>
              <button onClick={() => setMapOrder(null)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[#F3F4F6]">
                <X className="w-4 h-4 text-[#6B7280]" />
              </button>
            </div>
            <LiveTrackingMap
              riderLocation={null}
              showRiderStatus={false}
              dropLocation={mapOrder.delivery_latitude != null && mapOrder.delivery_longitude != null
                ? { lat: mapOrder.delivery_latitude, lng: mapOrder.delivery_longitude }
                : null}
              className="h-64"
            />
            {mapOrder.address && <p className="text-[12.5px] text-[#374151] p-4">{mapOrder.address}</p>}
          </div>
        </div>
      )}
    </div>
  )
}

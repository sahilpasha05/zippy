'use client'

import { useStoreStatus } from '@/lib/storeHours'
import { useEffect, useRef, useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import { load as loadCashfree } from '@cashfreepayments/cashfree-js'
import { MapPin, CreditCard, ChevronRight, Plus, Check, Zap, Smartphone, Banknote, Loader2, Home, Briefcase, Star } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { useCartStore } from '@/lib/store/cart'
import { useAddresses } from '@/lib/hooks/useAddresses'
import { getCartBaseTotal, getAdjustedUnitPrice, getPlatformFee, getHandlingFee, getDeliveryFee, getMinOrderValue } from '@/lib/cartPricing'
import { useDeliveryEta, useGroceryDeliveryEta } from '@/lib/useDeliveryEta'
import { NEEDS_CONFIRMATION_MESSAGE, ALLOW_LOCATION_MESSAGE, MANUAL_ADDRESS_NOTE } from '@/lib/deliveryZone'
import { useLiveLocation } from '@/lib/store/liveLocation'
import { resolveZoneRule, useDeliveryZones } from '@/lib/deliveryZones'
import { useRestaurantOrigin } from '@/lib/useRestaurantOrigin'
import { getCartSource } from '@/lib/store/cart'
import Navbar from '@/components/layout/Navbar'
import CartSidebar from '@/components/layout/CartSidebar'
import SiteFooter from '@/components/layout/SiteFooter'
import LocationPicker from '@/components/LocationPicker'
import PhoneLoginModal from '@/components/PhoneLoginModal'
import LiveTrackingMap from '@/components/LiveTrackingMap'
import { CITY, onlinePaymentPaused } from '@/lib/city'
import RainNote from '@/components/RainNote'
import YouMightAlsoLike from '@/components/YouMightAlsoLike'

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

const ONLINE_PAUSED = onlinePaymentPaused(CITY)
const ALL_PAYMENT_METHODS = [
  { id: 'upi',  label: 'UPI',                  icon: Smartphone,  desc: CITY.fullOnlinePayment ? 'Pay the full amount now via UPI' : 'Pay 50% now via UPI, 50% cash on delivery' },
  { id: 'card', label: 'Credit / Debit Card',   icon: CreditCard,  desc: CITY.fullOnlinePayment ? 'Pay the full amount now by card' : 'Pay 50% now by card, 50% cash on delivery' },
  { id: 'cod',  label: 'Cash on Delivery',      icon: Banknote,    desc: 'Pay the full amount when delivered' },
]

// While online payment is paused (see city.ts) there is one option: pay the delivery partner on arrival.
const PAYMENT_METHODS = ONLINE_PAUSED
  ? [{ id: 'cod', label: 'Pay on delivery', icon: Banknote, desc: 'Pay the delivery partner by UPI (scan their QR) or cash when your order arrives' }]
  : ALL_PAYMENT_METHODS

const LABEL_ICONS: Record<string, typeof Home> = { Home, Work: Briefcase, Other: Star }

export default function CheckoutPage() {
  const { items, clearCart } = useCartStore()
  const { addresses, selectedId, selectAddress, ready: addressesReady } = useAddresses()
  const restaurantEta = useDeliveryEta()
  const groceryEta = useGroceryDeliveryEta()
  const [mounted, setMounted] = useState(false)
  const cartTotal = getCartBaseTotal(items)
  const deliveryEta = items.some((i) => i.restaurant_id) ? restaurantEta : groceryEta
  const [chosenPayment, setSelectedPayment] = useState(ONLINE_PAUSED ? 'cod' : 'upi')
  const [placing, setPlacing] = useState(false)
  const [placed, setPlaced] = useState(false)
  const [orderId, setOrderId] = useState<string | null>(null)
  const [placeError, setPlaceError] = useState('')
  const [showLocationPicker, setShowLocationPicker] = useState(false)
  // A second tap landing before React re-renders the disabled button would
  // otherwise slip through the `placing` state check and insert the order's
  // items a second time. This ref blocks it the instant the first tap starts,
  // with no re-render in between.
  const submittingRef = useRef(false)
  // Ordering requires an account: it is what carries the delivery number, the
  // order history, tracking and reviews. A guest order would have none of those.
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  const [showAuth, setShowAuth] = useState(false)

  // Hydrate persisted cart store before rendering (addresses handle their own readiness via useAddresses)
  useEffect(() => {
    useCartStore.persist.rehydrate()
    setMounted(true)
  }, [])

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const loggedIn = !!data.user
      setSignedIn(loggedIn)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      const loggedIn = !!session?.user
      setSignedIn(loggedIn)
      if (loggedIn) setShowAuth(false)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const selectedAddress = addresses.find((a) => a.id === selectedId) ?? null

  // Delivery area: inside the inner boundary is the standard fee, between the
  // two boundaries a higher fee, and outside the outer one the order is still
  // accepted but stays pending until an executive calls to confirm. An address
  // with no coordinates (location was denied) is treated as the standard area.
  // Live location is compulsory: the zone, the fee and the rider's drop point
  // all come from the customer's actual GPS position, even when a saved
  // address is selected. It's requested again here (the cart asks first) so a
  // direct visit to checkout can't skip it.
  const { coords: liveCoords, status: liveStatus, error: liveError, manualMode, request: requestLocation, continueManually } = useLiveLocation()
  useEffect(() => {
    if (useLiveLocation.getState().status === 'idle') void useLiveLocation.getState().request()
  }, [])
  // Location blocked: the customer may carry on with the address they typed.
  // They confirm that in a small pop-up when placing the order; if the address
  // turns out to be outside town, the delivery partner calls to confirm the price.
  const noLiveLocation = manualMode && !liveCoords
  // Carrying on without location only needs a one-tap confirmation when they place the order.
  const [showNoLocationConfirm, setShowNoLocationConfirm] = useState(false)
  const locationReady = (liveStatus === 'granted' && !!liveCoords) || noLiveLocation

  useDeliveryZones((s) => s.version) // re-price when the admin's zones finish loading
  const zoneRule = resolveZoneRule(liveCoords?.lat, liveCoords?.lng)
  // A zone can require an executive's confirmation (the order is held), and/or be cash only.
  const needsConfirmation = zoneRule.needsConfirmation
  const codOnly = zoneRule.codOnly || zoneRule.needsConfirmation

  // Nothing is charged online until the executive has confirmed delivery is
  // possible, so these orders are cash on delivery only.
  const selectedPayment = codOnly ? 'cod' : chosenPayment

  const restaurantOrigin = useRestaurantOrigin(getCartSource(items))
  const deliveryFee = getDeliveryFee(liveCoords?.lat, liveCoords?.lng, restaurantOrigin)
  const minOrder = getMinOrderValue(liveCoords?.lat, liveCoords?.lng)
  const belowMinOrder = minOrder > 0 && cartTotal < minOrder
  // Grocery orders stop outside store hours (Settings -> Store hours); restaurant orders are unaffected.
  const store = useStoreStatus()
  const storeClosedBlock = store.closed && !items.some((i) => i.restaurant_id)
  const platformFee = getPlatformFee(cartTotal)
  const handlingFee = getHandlingFee(items)
  const grandTotal = cartTotal + deliveryFee + platformFee + handlingFee
  const isOnlinePayment = selectedPayment === 'upi' || selectedPayment === 'card'
  const isSplitPayment = isOnlinePayment && !CITY.fullOnlinePayment
  const onlineAmount = isOnlinePayment ? (CITY.fullOnlinePayment ? grandTotal : Math.round((grandTotal / 2) * 100) / 100) : 0
  const codAmount = isOnlinePayment ? Math.round((grandTotal - onlineAmount) * 100) / 100 : (selectedPayment === 'cod' ? grandTotal : 0)

  const handlePlace = async (confirmedNoLocation = false) => {
    if (submittingRef.current) return
    if (items.length === 0 || !selectedAddress) return

    if (storeClosedBlock) {
      setPlaceError(`The store is closed. Please come back ${store.comeBack}.`)
      return
    }

    if (belowMinOrder) {
      setPlaceError(`The minimum order for your area is ₹${minOrder}. Add ₹${Math.ceil(minOrder - cartTotal)} more to continue.`)
      return
    }

    if (!locationReady) {
      setPlaceError('We need your live location to place the order. Allow location access and try again.')
      void requestLocation()
      return
    }

    if (!signedIn) { setShowAuth(true); return }

    if (noLiveLocation && !confirmedNoLocation) { setShowNoLocationConfirm(true); return }

    if (selectedPayment !== 'cod') {
      const normalizedPhone = (selectedAddress.contactPhone ?? '').replace(/^\+91/, '').slice(-10)
      if (!/^\d{10}$/.test(normalizedPhone)) {
        setPlaceError('This address is missing a valid 10-digit mobile number. Please edit it and add one before paying online.')
        return
      }
    }

    submittingRef.current = true
    setPlacing(true)
    setPlaceError('')

    try {
      const { data: { user } } = await supabase.auth.getUser()
      const restaurantId = items.find((i) => i.restaurant_id)?.restaurant_id ?? null

      // A retried payment must not become a second order. The row is written
      // before the customer is sent to Cashfree, so every "try again" used to
      // create another one and the kitchen saw each attempt as a separate order.
      // If this browser already has an unpaid order for the exact same cart from
      // the last 30 minutes, that row is reused instead.
      const cartSignature = JSON.stringify({
        r: restaurantId,
        t: grandTotal,
        i: items.map((i) => `${i.product_id}x${i.quantity}`).sort(),
      })
      let reuseId: string | null = null
      try {
        const saved = JSON.parse(localStorage.getItem('zippy-pending-order') ?? 'null') as
          { id: string; sig: string; at: number } | null
        if (saved && saved.sig === cartSignature && new Date().getTime() - saved.at < 30 * 60 * 1000) {
          reuseId = saved.id
        }
      } catch { /* no usable record — fall through and create one */ }

      // Outside the outer boundary the order is held for the executive: it is
      // saved with NO restaurant, so it appears nowhere in the restaurant's own
      // panel, and the restaurant it was ordered from is recorded in the note
      // for the admin, who sends it on after confirming with the customer.
      let heldNote: string | null = null
      if (needsConfirmation) {
        const { data: rest } = restaurantId
          ? await supabase.from('restaurants').select('name').eq('id', restaurantId).single()
          : { data: null }
        heldNote = `ON HOLD - OUTSIDE DELIVERY AREA - ordered from ${rest?.name ?? 'the shop'}${restaurantId ? ` [rid:${restaurantId}]` : ''}. Executive must call the customer and confirm a delivery partner is available, then send this order to the restaurant.`
      }

      const orderPayload = {
          source: 'website',
          user_id: user?.id ?? null,
          restaurant_id: needsConfirmation ? null : restaurantId,
          order_type: restaurantId ? 'restaurant' : 'grocery',
          status: selectedPayment === 'cod' && !needsConfirmation ? 'confirmed' : 'pending',
          notes: heldNote ?? (noLiveLocation
            ? `MANUAL ADDRESS - no live location (blocked on the customer\'s phone). Customer chose to continue without location. If the address is outside ${CITY.name} town, call the customer to confirm the delivery price before delivering.`
            : null),
          total: grandTotal,
          delivery_fee: deliveryFee,
          discount: 0,
          online_amount: onlineAmount,
          cod_amount: codAmount,
          address: selectedAddress.address,
          delivery_latitude: liveCoords?.lat ?? selectedAddress.lat,
          delivery_longitude: liveCoords?.lng ?? selectedAddress.lng,
          coupon_code: null,
          payment_method: selectedPayment,
          payment_status: 'pending',
          customer_name: selectedAddress.contactName || user?.user_metadata?.full_name || null,
          customer_phone: selectedAddress.contactPhone || null,
          placed_at: new Date().toISOString(),
      }

      let order: { id: string } | null = null
      let orderErr: unknown = null

      if (reuseId) {
        // Only reuse while it is still unpaid — if that attempt actually
        // succeeded, fall through and create a fresh order.
        const { data: updated, error } = await supabase
          .from('orders')
          .update(orderPayload)
          .eq('id', reuseId)
          .in('payment_status', ['pending', 'failed'])
          .select('id')
          .maybeSingle()
        if (!error && updated) {
          // Items are rewritten below, so clear the previous attempt's lines
          // first — if this fails, the fresh insert would land on top of the
          // old rows and double every item, so abort rather than proceed.
          const { error: clearErr } = await supabase.from('order_items').delete().eq('order_id', updated.id)
          if (clearErr) throw clearErr
          order = updated
        }
      }

      if (!order) {
        const { data: created, error } = await supabase.from('orders').insert(orderPayload).select('id').single()
        order = created
        orderErr = error
      }

      if (orderErr || !order) throw orderErr ?? new Error('Failed to create order')

      try {
        localStorage.setItem('zippy-pending-order', JSON.stringify({ id: order.id, sig: cartSignature, at: new Date().getTime() }))
      } catch { /* non-fatal */ }

      const orderItems = items.map((item) => ({
        order_id: order.id,
        product_id: item.product_id,
        product_type: item.product_type,
        name: item.name,
        image_url: item.image_url ?? null,
        price: getAdjustedUnitPrice(item),
        quantity: item.quantity,
      }))

      const { error: itemsErr } = await supabase.from('order_items').insert(orderItems)
      if (itemsErr) throw itemsErr

      if (selectedPayment === 'cod') {
        setOrderId(order.id)
        try { localStorage.removeItem('zippy-pending-order') } catch {}
        clearCart()
        setPlaced(true)
        setPlacing(false)
        return
      }

      // UPI / Card: hand off to Cashfree. Cart is only cleared once payment actually succeeds.
      const initRes = await fetch('/api/cashfree/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id }),
      })
      const initData = await initRes.json()
      if (!initRes.ok) throw new Error(initData.error ?? 'Could not start payment')

      const cashfree = await loadCashfree({ mode: initData.mode })
      if (!cashfree) throw new Error('Could not load Cashfree checkout')

      const result = await cashfree.checkout({
        paymentSessionId: initData.paymentSessionId,
        redirectTarget: '_modal',
      })

      if (result.error) {
        setPlacing(false)
        setPlaceError('Payment was cancelled or failed. Your cart is still saved — you can try again.')
        return
      }

      // Modal closed without an SDK-level error — confirm the real state server-side
      try {
        const statusRes = await fetch(`/api/cashfree/status/${order.id}`)
        const statusData = await statusRes.json()
        if (statusData.state === 'COMPLETED') {
          setOrderId(order.id)
          try { localStorage.removeItem('zippy-pending-order') } catch {}
          clearCart()
          setPlaced(true)
        } else {
          setPlaceError('Payment was not completed. Your cart is still saved — you can try again.')
        }
      } catch {
        setPlaceError('Could not confirm payment status. Please check your orders page before retrying.')
      } finally {
        setPlacing(false)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message ?? 'Something went wrong.'
      setPlaceError(msg)
      console.error(err)
      setPlacing(false)
    } finally {
      submittingRef.current = false
    }
  }

  if (placed) {
    return (
      <>
        <Navbar />
        <div className="min-h-screen bg-[#F8FAFC] px-4 py-10">
          <div className="max-w-md mx-auto">
            <div className="bg-white rounded-3xl border border-[#E5E7EB] p-8 text-center shadow-zippy-lg mb-5">
              <div className="w-20 h-20 bg-[#DCFCE7] rounded-full flex items-center justify-center mx-auto mb-6 order-success-pop">
                <Check className="w-10 h-10 text-[#16A34A]" strokeWidth={2.5} />
              </div>
              <h2 className="text-[22px] font-[800] text-[#111827] mb-2" style={{ fontWeight: 800 }}>Order Placed!</h2>
              {needsConfirmation ? (
                <p className="text-[13.5px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl px-4 py-3 mb-2 leading-relaxed">
                  {NEEDS_CONFIRMATION_MESSAGE}
                </p>
              ) : (<>
              <p className="text-[13.5px] text-[#6B7280] mb-2">Your order has been confirmed and will arrive in</p>
              <div className="flex items-center justify-center gap-2 text-[26px] font-[900] text-[#16A34A] mb-2" style={{ fontWeight: 900 }}>
                <Zap className="w-6 h-6 fill-[#16A34A]" /> {deliveryEta} minutes
              </div>
              </>)}
              {orderId && (
                <p className="text-[11.5px] text-[#9CA3AF] font-mono">Order ID: {orderId.slice(0, 8).toUpperCase()}</p>
              )}
              {isSplitPayment && (
                <div className="mt-4 pt-4 border-t border-[#F3F4F6] text-left space-y-1">
                  <div className="flex justify-between text-[13px] text-[#16A34A] font-medium"><span>Paid online</span><span>₹{onlineAmount.toFixed(0)}</span></div>
                  <div className="flex justify-between text-[13px] text-[#D97706] font-medium"><span>Cash due on delivery</span><span>₹{codAmount.toFixed(0)}</span></div>
                </div>
              )}
            </div>

            {/* Live tracking preview — same as Blinkit/Zepto's post-order map */}
            {orderId && (
              <div className="bg-white rounded-3xl border border-[#E5E7EB] p-4 mb-5 shadow-zippy-lg">
                <p className="text-[12.5px] font-[700] text-[#111827] mb-3 px-1">Live Order Tracking</p>
                <LiveTrackingMap
                  riderLocation={null}
                  dropLocation={selectedAddress?.lat && selectedAddress?.lng ? { lat: selectedAddress.lat, lng: selectedAddress.lng } : null}
                  className="h-48"
                />
                <p className="text-[11.5px] text-[#9CA3AF] px-1 mt-2">A delivery partner will be assigned shortly — their live location will appear here.</p>
              </div>
            )}

            <div className="space-y-3">
              <Link href={orderId ? `/orders/${orderId}/track` : '/orders'}>
                <button className="w-full py-3.5 bg-[#16A34A] text-white font-[700] rounded-2xl hover:bg-[#15803D] transition-colors shadow-[0_4px_16px_rgba(22,163,74,0.35)]" style={{ fontWeight: 700 }}>
                  Track your order
                </button>
              </Link>
              <Link href="/">
                <button className="w-full py-3 text-[#6B7280] text-[14px] hover:text-[#374151] transition-colors">Continue shopping →</button>
              </Link>
            </div>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <Navbar />
      <CartSidebar />
      <div className="min-h-screen bg-[#F8FAFC] pb-28 lg:pb-0">
        <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-8">
          <div className="flex items-center gap-2 text-[13px] text-[#6B7280] mb-6">
            <Link href="/" className="hover:text-[#16A34A]">Home</Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="text-[#111827] font-medium">Checkout</span>
          </div>

          <h1 className="text-[28px] font-[800] text-[#111827] mb-8" style={{ fontWeight: 800 }}>Checkout</h1>

          {signedIn === false && (
            <div className="mb-6 px-4 py-3.5 bg-[#FFF7ED] border border-[#FED7AA] rounded-xl flex items-center gap-3">
              <span className="text-[13px] text-[#92400E] flex-1">You need to sign in before you can place an order.</span>
              <button onClick={() => setShowAuth(true)}
                className="shrink-0 px-4 py-1.5 bg-[#EA580C] text-white text-[12.5px] font-[600] rounded-lg hover:bg-[#C2410C] transition-colors">
                Sign in
              </button>
            </div>
          )}

          {placeError && (
            <div className="mb-6 px-4 py-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-[13px] text-[#DC2626]">
              {placeError}
            </div>
          )}

          {/* The place-order button is disabled in this state, so the reason has
              to be visible here or it would look broken for no apparent reason. */}
          {!locationReady && (
            <div className="mb-6 px-4 py-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-[13px] text-[#B91C1C] leading-relaxed">
              {liveStatus === 'loading' || liveStatus === 'idle'
                ? 'Getting your live location… Please allow location access when your browser asks. It is required to place an order.'
                : (<>
                    {ALLOW_LOCATION_MESSAGE} {liveError}
                    <span className="block mt-1">{MANUAL_ADDRESS_NOTE}</span>
                    <span className="flex flex-wrap gap-3 mt-2">
                      <button onClick={() => void requestLocation()} className="font-[700] underline">Try again</button>
                      <button onClick={continueManually} className="font-[700] underline">Continue with manual address</button>
                    </span>
                  </>)}
            </div>
          )}

          {needsConfirmation && (
            <div className="mb-6 px-4 py-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-[13px] text-[#B45309] leading-relaxed">
              {NEEDS_CONFIRMATION_MESSAGE}{' '}
              {`This address is outside our regular delivery area, so payment is cash on delivery only, delivery is ₹${deliveryFee}, and the minimum order is ₹${minOrder}.`}
              {belowMinOrder && <strong className="block mt-1">Add ₹{Math.ceil(minOrder - cartTotal)} more to place this order.</strong>}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Left column */}
            <div className="lg:col-span-2 space-y-5">
              {/* Delivery Address */}
              <div className="bg-white rounded-2xl border border-[#E5E7EB] p-6">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-9 h-9 bg-[#DCFCE7] rounded-xl flex items-center justify-center">
                    <MapPin className="w-4 h-4 text-[#16A34A]" strokeWidth={2} />
                  </div>
                  <h3 className="text-[16px] font-[700] text-[#111827]" style={{ fontWeight: 700 }}>Delivery Address</h3>
                </div>

                {!mounted || !addressesReady ? (
                  <div className="h-20 bg-[#F3F4F6] rounded-xl animate-pulse" />
                ) : addresses.length === 0 ? (
                  <div className="text-center py-6">
                    <p className="text-[13.5px] text-[#6B7280] mb-4">You haven&apos;t saved a delivery address yet.</p>
                    <button onClick={() => signedIn ? setShowLocationPicker(true) : setShowAuth(true)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#16A34A] text-white text-[13.5px] font-[600] rounded-xl hover:bg-[#15803D] transition-all">
                      <Plus className="w-4 h-4" /> {signedIn ? 'Add delivery address' : 'Sign in to add address'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {addresses.map((addr) => {
                      const LabelIcon = LABEL_ICONS[addr.label] ?? Star
                      return (
                        <button
                          key={addr.id}
                          onClick={() => selectAddress(addr.id)}
                          className={cn(
                            'w-full text-left flex items-start gap-3 p-4 rounded-xl border-2 transition-all',
                            selectedId === addr.id ? 'border-[#16A34A] bg-[#F0FDF4]' : 'border-[#E5E7EB] hover:border-[#D1D5DB]'
                          )}
                        >
                          <div className="w-9 h-9 bg-[#F3F4F6] rounded-xl flex items-center justify-center shrink-0">
                            <LabelIcon className="w-4 h-4 text-[#6B7280]" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <span className="text-[13px] font-[700] text-[#111827]">{addr.label}</span>
                            <p className="text-[12.5px] text-[#6B7280] leading-relaxed">{addr.address}</p>
                          </div>
                          <div className={cn('w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-all', selectedId === addr.id ? 'border-[#16A34A] bg-[#16A34A]' : 'border-[#D1D5DB]')}>
                            {selectedId === addr.id && <div className="w-2 h-2 rounded-full bg-white" />}
                          </div>
                        </button>
                      )
                    })}
                    <button onClick={() => signedIn ? setShowLocationPicker(true) : setShowAuth(true)}
                      className="w-full flex items-center justify-center gap-2 py-3 text-[13.5px] font-medium text-[#16A34A] hover:text-[#15803D] transition-colors">
                      <Plus className="w-4 h-4" /> Add new address
                    </button>
                  </div>
                )}
              </div>

              {/* Payment */}
              <div className="bg-white rounded-2xl border border-[#E5E7EB] p-6">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-9 h-9 bg-[#DCFCE7] rounded-xl flex items-center justify-center">
                    <CreditCard className="w-4 h-4 text-[#16A34A]" strokeWidth={2} />
                  </div>
                  <h3 className="text-[16px] font-[700] text-[#111827]" style={{ fontWeight: 700 }}>Payment Method</h3>
                </div>
                <div className="space-y-3">
                  {PAYMENT_METHODS.map(({ id, label, icon: Icon, desc }) => (
                    <button
                      key={id}
                      onClick={() => setSelectedPayment(id)}
                      disabled={codOnly && id !== 'cod'}
                      className={cn('w-full text-left flex items-center gap-4 p-4 rounded-xl border-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed', selectedPayment === id ? 'border-[#16A34A] bg-[#F0FDF4]' : 'border-[#E5E7EB] hover:border-[#D1D5DB]')}
                    >
                      <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', selectedPayment === id ? 'bg-[#DCFCE7]' : 'bg-[#F3F4F6]')}>
                        <Icon className={cn('w-5 h-5', selectedPayment === id ? 'text-[#16A34A]' : 'text-[#6B7280]')} strokeWidth={1.75} />
                      </div>
                      <div className="flex-1">
                        <p className="text-[13.5px] font-[600] text-[#111827]" style={{ fontWeight: 600 }}>{label}</p>
                        <p className="text-[12px] text-[#9CA3AF]">{desc}</p>
                      </div>
                      <div className={cn('w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0', selectedPayment === id ? 'border-[#16A34A] bg-[#16A34A]' : 'border-[#D1D5DB]')}>
                        {selectedPayment === id && <div className="w-2 h-2 rounded-full bg-white" />}
                      </div>
                    </button>
                  ))}
                </div>
                <p className="text-[11.5px] text-[#9CA3AF] mt-4">
                  Payments for Zippy orders are processed securely via Cashfree.
                </p>
              </div>

            </div>

            {/* Order Summary */}
            <div className="lg:col-span-1">
              <div className="bg-white rounded-2xl border border-[#E5E7EB] p-6 sticky top-24">
                <h3 className="text-[16px] font-[700] text-[#111827] mb-5" style={{ fontWeight: 700 }}>Order Summary</h3>

                {!mounted ? (
                  <div className="space-y-3 mb-5">
                    {[...Array(2)].map((_, i) => <div key={i} className="h-12 bg-[#F3F4F6] rounded-xl animate-pulse" />)}
                  </div>
                ) : (
                  <div className="space-y-3 mb-5 max-h-64 overflow-y-auto pr-1">
                    {items.length === 0 ? (
                      <p className="text-[13px] text-[#9CA3AF] text-center py-4">Your cart is empty</p>
                    ) : items.map((item) => (
                      <div key={item.id} className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#F8FAFC] border border-[#E5E7EB] shrink-0">
                          {item.image_url ? (
                            <Image src={item.image_url} alt={item.name} width={40} height={40} unoptimized className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full bg-[#DCFCE7] flex items-center justify-center">
                              <Zap className="w-4 h-4 text-[#16A34A]" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12.5px] font-[600] text-[#111827] truncate" style={{ fontWeight: 600 }}>{item.name}</p>
                          <p className="text-[11.5px] text-[#6B7280]">×{item.quantity}</p>
                        </div>
                        <p className="text-[13px] font-[700] text-[#111827] shrink-0" style={{ fontWeight: 700 }}>₹{(getAdjustedUnitPrice(item) * item.quantity).toFixed(0)}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border-t border-[#E5E7EB] pt-4 space-y-2.5">
                  <div className="flex justify-between text-[13px] text-[#6B7280]"><span>Subtotal</span><span>₹{cartTotal.toFixed(0)}</span></div>
                  <div className="flex justify-between text-[13px] text-[#6B7280]">
                    <span>Delivery fee</span>
                    <span>₹{deliveryFee}</span>
                  </div>
                  {zoneRule.note && (
                    <p className="text-[12px] leading-snug text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2">{zoneRule.note}</p>
                  )}
                  <div className="flex justify-between text-[13px] text-[#6B7280]">
                    <span>Platform fee</span>
                    <span>₹{platformFee}</span>
                  </div>
                  {handlingFee > 0 && (
                    <div className="flex justify-between text-[13px] text-[#6B7280]">
                      <span>Handling fee <span className="text-[11px] text-[#9CA3AF]">(more than 9 items)</span></span>
                      <span>₹{handlingFee}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[16px] font-[800] text-[#111827] pt-2 border-t border-[#E5E7EB]" style={{ fontWeight: 800 }}>
                    <span>Total</span><span>₹{grandTotal.toFixed(0)}</span>
                  </div>
                  {isSplitPayment && (
                    <div className="pt-2 border-t border-dashed border-[#E5E7EB] space-y-1">
                      <div className="flex justify-between text-[12.5px] text-[#16A34A] font-medium"><span>Pay online now</span><span>₹{onlineAmount.toFixed(0)}</span></div>
                      <div className="flex justify-between text-[12.5px] text-[#D97706] font-medium"><span>Cash on delivery</span><span>₹{codAmount.toFixed(0)}</span></div>
                    </div>
                  )}
                </div>

                <div className="mt-4 p-3 bg-[#DCFCE7] rounded-xl flex items-center gap-2">
                  <Zap className="w-3.5 h-3.5 text-[#16A34A] fill-[#16A34A]" />
                  <p className="text-[11.5px] text-[#14532D] font-medium">Estimated delivery in <strong>{deliveryEta} minutes</strong></p>
                </div>
                <RainNote className="mt-2" />

                {/* Desktop place order button — mobile uses the fixed bottom bar */}
                <button
                  onClick={() => void handlePlace()}
                  disabled={placing || !mounted || items.length === 0 || !selectedAddress || !locationReady || belowMinOrder || storeClosedBlock}
                  className="hidden lg:flex w-full mt-5 items-center justify-center gap-2 py-4 bg-[#16A34A] text-white text-[15px] font-[800] rounded-2xl hover:bg-[#15803D] active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed shadow-[0_4px_20px_rgba(22,163,74,0.4)]"
                  style={{ fontWeight: 800 }}
                >
                  {placing ? (
                    <><Loader2 className="w-5 h-5 animate-spin" />Placing order...</>
                  ) : !selectedAddress ? (
                    <>Select a delivery address</>
                  ) : !locationReady ? (
                    <>Allow live location to continue</>
                  ) : storeClosedBlock ? (
                    <>Store closed · back {store.comeBack}</>
                  ) : belowMinOrder ? (
                    <>Add ₹{Math.ceil(minOrder - cartTotal)} more (min ₹{minOrder})</>
                  ) : (
                    <>{isOnlinePayment ? `Pay ₹${onlineAmount.toFixed(0)} now • Place Order` : `Place Order • ₹${grandTotal.toFixed(0)}`}</>
                  )}
                </button>
              </div>
            </div>
          </div>
          {mounted && items.length > 0 && <div className="pb-24 lg:pb-4"><YouMightAlsoLike /></div>}
        </div>
      </div>

      {/* Mobile: Place Order stays fixed at the bottom, always visible without scrolling */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E5E7EB] px-4 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
        <button
          onClick={() => void handlePlace()}
          disabled={placing || !mounted || items.length === 0 || !selectedAddress || !locationReady || belowMinOrder || storeClosedBlock}
          className="w-full flex items-center justify-center gap-2 py-4 bg-[#16A34A] text-white text-[15px] font-[800] rounded-2xl active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed shadow-[0_4px_20px_rgba(22,163,74,0.4)]"
        >
          {placing ? (
            <><Loader2 className="w-5 h-5 animate-spin" />Placing order...</>
          ) : signedIn === false ? (
            <>Sign in to place order</>
          ) : !selectedAddress ? (
            <>Select a delivery address</>
          ) : !locationReady ? (
            <>Allow live location to continue</>
          ) : storeClosedBlock ? (
                    <>Store closed · back {store.comeBack}</>
                  ) : belowMinOrder ? (
            <>Add ₹{Math.ceil(minOrder - cartTotal)} more (min ₹{minOrder})</>
          ) : (
            <>{isOnlinePayment ? `Pay ₹${onlineAmount.toFixed(0)} now • Place Order` : `Place Order • ₹${grandTotal.toFixed(0)}`}</>
          )}
        </button>
      </div>

      {showNoLocationConfirm && (
        <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={() => setShowNoLocationConfirm(false)} />
          <div role="dialog" aria-modal="true" className="relative z-10 w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white p-5">
            <div className="w-11 h-11 bg-[#DCFCE7] rounded-2xl flex items-center justify-center mb-3">
              <MapPin className="w-5 h-5 text-[#16A34A]" strokeWidth={2} />
            </div>
            <h2 className="text-[16px] font-[800] text-[#111827] mb-1.5" style={{ fontWeight: 800 }}>Continue without location?</h2>
            <p className="text-[13px] text-[#4B5563] leading-relaxed mb-5">
              We could not get your live location. If your address is in {CITY.name} town, no worries and the order goes through as normal.
              If it is outside, our delivery partner will call you to confirm the price.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setShowNoLocationConfirm(false)} className="flex-1 py-2.5 border border-[#E5E7EB] rounded-xl text-[13.5px] font-[600] text-[#374151]">
                Go back
              </button>
              <button
                onClick={() => { setShowNoLocationConfirm(false); void handlePlace(true) }}
                className="flex-1 py-2.5 bg-[#16A34A] text-white rounded-xl text-[13.5px] font-[700] hover:bg-[#15803D]"
                style={{ fontWeight: 700 }}
              >
                Yes, continue
              </button>
            </div>
          </div>
        </div>
      )}

      {showLocationPicker && <LocationPicker onClose={() => setShowLocationPicker(false)} />}

      {showAuth && (
        <PhoneLoginModal
          onClose={() => setShowAuth(false)}
          onSuccess={() => { setShowAuth(false); setSignedIn(true) }}
        />
      )}
      <SiteFooter />
    </>
  )
}

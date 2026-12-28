'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2, Store } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { CITY } from '@/lib/city'

const supabase = createClient()

// Public form for restaurant owners who want to sell on Zippy. Answers land in Admin → Onboarding requests.
export default function RestaurantJoinPage() {
  const [restaurant, setRestaurant] = useState('')
  const [owner, setOwner] = useState('')
  const [phone, setPhone] = useState('')
  const [phone2, setPhone2] = useState('')
  const [area, setArea] = useState('')
  const [food, setFood] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const digits = phone.replace(/\D/g, '').slice(-10)
    const digits2 = phone2.replace(/\D/g, '').slice(-10)
    if (restaurant.trim().length < 2) return setError('Please enter the restaurant name.')
    if (owner.trim().length < 2) return setError('Please enter the owner or contact person name.')
    if (!/^[6-9]\d{9}$/.test(digits)) return setError('Enter a valid 10-digit mobile number.')
    if (digits !== digits2) return setError('The two phone numbers do not match. Please type the number again.')
    if (area.trim().length < 2) return setError('Please enter the restaurant address or area.')
    setBusy(true)
    const { error: err } = await supabase.from('restaurant_enquiries').insert({
      restaurant_name: restaurant.trim(), owner_name: owner.trim(), phone: digits, area: area.trim(), food_type: food.trim() || null, city: CITY.slug,
    })
    setBusy(false)
    if (err) return setError('Could not send your details. Please try again in a moment.')
    setDone(true)
  }

  if (done) {
    return (
      <main className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4">
        <div className="w-full max-w-md rounded-3xl bg-white border border-[#E5E7EB] p-8 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-[#16A34A]" />
          <h1 className="mt-4 text-[20px] font-[800] text-[#111827]">Thank you!</h1>
          <p className="mt-2 text-[14px] text-[#6B7280]">We have your details. Our team will call you on {phone.replace(/\D/g, '').slice(-10)} soon.</p>
        </div>
      </main>
    )
  }

  const input = 'w-full rounded-xl border border-[#E5E7EB] bg-white px-4 py-3 text-[15px] outline-none focus:border-[#16A34A]'
  const label = 'mb-1 block text-[13px] font-semibold text-[#374151]'
  return (
    <main className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white border border-[#E5E7EB] p-7 space-y-4">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F0FDF4]"><Store className="h-6 w-6 text-[#16A34A]" /></div>
          <h1 className="mt-3 text-[20px] font-[800] text-[#111827]">Sell on Zippy {CITY.name}</h1>
          <p className="mt-1 text-[13.5px] text-[#6B7280]">Fill this in and we will call you to add your restaurant.</p>
        </div>
        <label className="block"><span className={label}>Restaurant name</span><input value={restaurant} onChange={(e) => setRestaurant(e.target.value)} className={input} /></label>
        <label className="block"><span className={label}>Owner / contact person</span><input value={owner} onChange={(e) => setOwner(e.target.value)} className={input} autoComplete="name" /></label>
        <label className="block"><span className={label}>Mobile number</span><input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" maxLength={14} className={input} autoComplete="tel" /></label>
        <label className="block"><span className={label}>Type the mobile number again</span><input value={phone2} onChange={(e) => setPhone2(e.target.value)} inputMode="numeric" maxLength={14} className={input} /></label>
        <label className="block"><span className={label}>Restaurant address / area</span><input value={area} onChange={(e) => setArea(e.target.value)} className={input} /></label>
        <label className="block"><span className={label}>What do you sell? <span className="font-normal text-[#9CA3AF]">(optional)</span></span><input value={food} onChange={(e) => setFood(e.target.value)} placeholder="Biryani, tea, bakery…" className={input} /></label>
        {error && <p className="rounded-xl bg-[#FEF2F2] px-3 py-2 text-[13px] text-[#B91C1C]">{error}</p>}
        <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#16A34A] py-3.5 text-[15px] font-bold text-white disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send
        </button>
      </form>
    </main>
  )
}

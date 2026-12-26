'use client'

import { useState } from 'react'
import { Bike, CheckCircle2, Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { CITY } from '@/lib/city'
import { cn } from '@/lib/utils'

const supabase = createClient()

// Public enquiry form for people who want to deliver for Zippy. Answers land in Admin → Delivery enquiries.
export default function DeliveryJobsPage() {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [phone2, setPhone2] = useState('')
  const [workType, setWorkType] = useState<'part_time' | 'full_time' | ''>('')
  const [hasBike, setHasBike] = useState<'yes' | 'no' | ''>('')
  const [area, setArea] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const digits = phone.replace(/\D/g, '').slice(-10)
    const digits2 = phone2.replace(/\D/g, '').slice(-10)
    if (name.trim().length < 2) return setError('Please enter your name.')
    if (!/^[6-9]\d{9}$/.test(digits)) return setError('Enter a valid 10-digit mobile number.')
    if (digits !== digits2) return setError('The two phone numbers do not match. Please type the number again.')
    if (!workType) return setError('Choose part time or full time.')
    if (!hasBike) return setError('Tell us if you have a bike or scooter.')
    setBusy(true)
    const { error: err } = await supabase.from('delivery_enquiries').insert({
      name: name.trim(), phone: digits, work_type: workType, has_vehicle: hasBike === 'yes', area: area.trim() || null, city: CITY.slug,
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
  const chip = (on: boolean) => cn('flex-1 rounded-xl border px-4 py-3 text-[14px] font-semibold transition-colors',
    on ? 'border-[#16A34A] bg-[#F0FDF4] text-[#15803D]' : 'border-[#E5E7EB] bg-white text-[#374151]')

  return (
    <main className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white border border-[#E5E7EB] p-7 space-y-4">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F0FDF4]"><Bike className="h-6 w-6 text-[#16A34A]" /></div>
          <h1 className="mt-3 text-[20px] font-[800] text-[#111827]">Deliver with Zippy {CITY.name}</h1>
          <p className="mt-1 text-[13.5px] text-[#6B7280]">Fill this in and we will call you.</p>
        </div>

        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-[#374151]">Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={input} autoComplete="name" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-[#374151]">Mobile number</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" maxLength={14} className={input} autoComplete="tel" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-[#374151]">Type the mobile number again</span>
          <input value={phone2} onChange={(e) => setPhone2(e.target.value)} inputMode="numeric" maxLength={14} className={input} />
        </label>

        <div>
          <span className="mb-1 block text-[13px] font-semibold text-[#374151]">Work type</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setWorkType('part_time')} className={chip(workType === 'part_time')}>Part time</button>
            <button type="button" onClick={() => setWorkType('full_time')} className={chip(workType === 'full_time')}>Full time</button>
          </div>
        </div>
        <div>
          <span className="mb-1 block text-[13px] font-semibold text-[#374151]">Do you have a bike or scooter?</span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setHasBike('yes')} className={chip(hasBike === 'yes')}>Yes</button>
            <button type="button" onClick={() => setHasBike('no')} className={chip(hasBike === 'no')}>No</button>
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-[13px] font-semibold text-[#374151]">Your area / village <span className="font-normal text-[#9CA3AF]">(optional)</span></span>
          <input value={area} onChange={(e) => setArea(e.target.value)} className={input} />
        </label>

        {error && <p className="rounded-xl bg-[#FEF2F2] px-3 py-2 text-[13px] text-[#B91C1C]">{error}</p>}
        <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#16A34A] py-3.5 text-[15px] font-bold text-white disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send
        </button>
      </form>
    </main>
  )
}

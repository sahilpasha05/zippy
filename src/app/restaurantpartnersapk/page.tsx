'use client'

import { useState } from 'react'
import { Download, KeyRound, Loader2, ShieldCheck, Smartphone } from 'lucide-react'

type Result = { url: string; version: string | null; sizeMb: number | null }

const STEPS = [
  'Tap “Download Zippy Restaurant” and wait for the file to finish downloading.',
  'Open the downloaded file. If the phone says “install blocked”, tap Settings and switch on “Allow from this source”, then go back and tap Install.',
  'Open Zippy Restaurant and type your restaurant’s passcode (6 digits, given by Zippy). You only need it the first time.',
  'Allow everything on the next screen: Notifications, “Display over other apps” and “No battery limits”. If Android says “App was denied access”, go to Settings → Apps → Zippy Restaurant → ⋮ (top right) → Allow restricted settings, then try again.',
  'Tap “Test the new-order sound”. You should hear a loud alarm. Then tap Open my orders.',
]

export default function RestaurantApkPage() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [res, setRes] = useState<Result | null>(null)

  async function unlock(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/delivery-apk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, app: 'restaurant' }) })
      const j = await r.json()
      if (!r.ok) setError(j.error ?? 'Something went wrong')
      else setRes(j as Result)
    } catch {
      setError('No internet. Please try again.')
    }
    setBusy(false)
  }

  return (
    <main className="min-h-screen bg-[#0A1628] px-5 py-10 text-white">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#208AEF] text-3xl">🍽️</div>
          <h1 className="text-[26px] font-[800]">Zippy Restaurant app</h1>
          <p className="mt-1 text-[14px] text-[#8CA0B8]">For Zippy partner restaurants only</p>
        </div>

        {!res ? (
          <form onSubmit={unlock} className="rounded-3xl border border-[#1E3050] bg-[#111F35] p-6">
            <label className="mb-2 flex items-center gap-2 text-[13px] font-[600] uppercase tracking-wide text-[#8CA0B8]">
              <KeyRound className="h-4 w-4" /> Passcode
            </label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 12))}
              inputMode="numeric" autoComplete="off" placeholder="Enter passcode"
              className="w-full rounded-2xl border border-[#1E3050] bg-[#0A1628] px-4 py-4 text-[20px] tracking-[0.2em] outline-none focus:border-[#208AEF]"
            />
            {error && <p className="mt-3 text-[13px] text-[#F87171]">{error}</p>}
            <button type="submit" disabled={busy || code.length < 4}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#208AEF] py-4 text-[16px] font-[700] disabled:bg-[#1A3050] disabled:text-[#6B8099]">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Open'}
            </button>
            <p className="mt-4 text-center text-[12px] text-[#6B8099]">Ask your manager for this passcode.</p>
          </form>
        ) : (
          <div className="space-y-5">
            <a href={res.url}
              className="flex w-full items-center justify-center gap-3 rounded-3xl bg-[#16A34A] py-5 text-[18px] font-[800] shadow-lg active:scale-[0.98]">
              <Download className="h-6 w-6" /> Download Zippy Restaurant
            </a>
            <p className="text-center text-[12px] text-[#6B8099]">
              {res.version ? `Version ${res.version}` : ''}{res.version && res.sizeMb ? ' · ' : ''}{res.sizeMb ? `${res.sizeMb} MB` : ''} · Android only
            </p>

            <section className="rounded-3xl border border-[#1E3050] bg-[#111F35] p-5">
              <h2 className="mb-3 flex items-center gap-2 text-[16px] font-[800]"><Smartphone className="h-5 w-5 text-[#208AEF]" /> How to install</h2>
              <ol className="space-y-3">
                {STEPS.map((s, i) => (
                  <li key={i} className="flex gap-3 text-[14px] leading-snug text-[#C5D3E3]">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#208AEF] text-[12px] font-[800] text-white">{i + 1}</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="rounded-3xl border border-[#1E3050] bg-[#111F35] p-5">
              <h2 className="mb-2 flex items-center gap-2 text-[16px] font-[800]"><ShieldCheck className="h-5 w-5 text-[#16A34A]" /> Why these permissions?</h2>
              <ul className="space-y-2 text-[13.5px] leading-snug text-[#C5D3E3]">
                <li><b>Display over other apps</b>: a new order pops up on top of whatever you are doing, with a loud sound.</li>
                <li><b>Notifications</b>: you still get a new-order alert when the app is closed.</li>
                <li><b>No battery limits</b>: Android will not close the app while you wait for orders.</li>
              </ul>
            </section>
          </div>
        )}
      </div>
    </main>
  )
}

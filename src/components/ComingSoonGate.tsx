'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { CITY } from '@/lib/city'

// Before CITY.launchAt, customers of a not-yet-open city see a full-screen "coming soon" page with a
// countdown. It lifts by itself when the time arrives. Staff pages stay open so the team can keep
// setting things up, and adding ?preview=1 to any address lets the owner look around (this tab only).
const STAFF = ['/admin', '/restaurant/', '/store', '/dairy', '/delivery', '/deliverypartnersapk', '/restaurantpartnersapk']

const pad = (n: number) => String(n).padStart(2, '0')

export default function ComingSoonGate() {
  const launchAt = CITY.launchAt ? new Date(CITY.launchAt).getTime() : null
  const pathname = usePathname() || '/'
  const [now, setNow] = useState<number | null>(null)
  const [preview, setPreview] = useState(false)

  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).has('preview')) sessionStorage.setItem('zippy:preview', '1')
      setPreview(sessionStorage.getItem('zippy:preview') === '1')
    } catch {}
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const locked = launchAt != null && (now == null || now < launchAt)
  const staffPage = STAFF.some((p) => pathname === p.replace(/\/$/, '') || pathname.startsWith(p)) || /^\/grocery\/[^/]+\/orders/.test(pathname)
  const show = locked && !preview && !staffPage

  useEffect(() => {
    if (!show) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [show])

  if (!show || launchAt == null) return null

  const left = now == null ? null : Math.max(0, launchAt - now)
  const d = left == null ? null : Math.floor(left / 86400000)
  const h = left == null ? null : Math.floor((left % 86400000) / 3600000)
  const m = left == null ? null : Math.floor((left % 3600000) / 60000)
  const sec = left == null ? null : Math.floor((left % 60000) / 1000)
  const boxes: [string, number | null][] = [['Days', d], ['Hours', h], ['Minutes', m], ['Seconds', sec]]
  const when = new Date(launchAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true })

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center px-6 text-center text-white"
      style={{ background: 'linear-gradient(160deg,#064E3B 0%,#047857 45%,#16A34A 100%)' }} role="dialog" aria-label="Coming soon">
      <div className="text-[34px] font-[900] tracking-tight mb-1" style={{ fontWeight: 900 }}>Zippy</div>
      <div className="text-[13px] font-semibold uppercase tracking-[0.2em] text-emerald-200 mb-8">{CITY.name}</div>
      <h1 className="text-[28px] sm:text-[40px] font-[900] leading-tight mb-3" style={{ fontWeight: 900 }}>Coming soon to {CITY.name}!</h1>
      <p className="text-[15px] text-emerald-50 max-w-md mb-8">
        Food and groceries, delivered fast. We start taking orders on <b>{when}</b>.
      </p>
      <div className="flex gap-2.5 sm:gap-4">
        {boxes.map(([label, v]) => (
          <div key={label} className="w-[68px] sm:w-[92px] rounded-2xl bg-white/15 backdrop-blur px-1 py-3 border border-white/20">
            <div className="text-[28px] sm:text-[38px] font-[900] tabular-nums leading-none" style={{ fontWeight: 900 }}>{v == null ? '--' : pad(v)}</div>
            <div className="mt-1.5 text-[10.5px] sm:text-[12px] uppercase tracking-wider text-emerald-100">{label}</div>
          </div>
        ))}
      </div>
      <p className="mt-10 text-[12.5px] text-emerald-100/80">Questions? WhatsApp us on {CITY.supportWhatsapp}</p>
    </div>
  )
}

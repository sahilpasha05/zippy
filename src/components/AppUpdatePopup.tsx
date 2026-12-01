'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Smartphone, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

// Once a day, tells signed-in customers on the website: "If you installed the Zippy app, update it to place live
// orders", with a Play Store button. Tapping that button stops the pop-up for good; closing it with "Not now" brings
// it back tomorrow. It only appears while a "Newest version" is set in Admin -> App Database, so clearing that
// turns it off. The text and link are the ones set there.

const KEY = 'zippy-app-update-popup'
const DAY = 24 * 60 * 60 * 1000
const DEFAULT_LINK = 'https://play.google.com/store/apps/details?id=com.zippy.mobile&pcampaignid=web_share'
const DEFAULT_TEXT = 'If you have the Zippy app installed, please update it to place live orders.'
// Customer pages only: not the admin, restaurant, delivery or partner panels, and not while paying.
const SKIP = /^\/(admin|restaurant(\/|$)|delivery|grocery|store|dairy|checkout|pay)/

type Saved = { at: number; clicked?: boolean }
const read = (): Saved | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
const write = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode: fine */ } }

export default function AppUpdatePopup() {
  const pathname = usePathname()
  const [info, setInfo] = useState<{ message: string; link: string } | null>(null)
  const skip = SKIP.test(pathname ?? '')

  useEffect(() => {
    if (skip) return
    const saved = read()
    if (saved?.clicked || (saved && Date.now() - saved.at < DAY)) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    ;(async () => {
      try {
        const { data } = await createClient().auth.getUser()
        if (!data.user || cancelled) return               // signed-in customers only
        const res = await fetch('/api/app-config')
        const json = (await res.json()) as { update?: { latestVersionCode?: number | null; message?: string | null; storeUrl?: string | null } | null }
        const u = json.update
        if (!u?.latestVersionCode || cancelled) return    // no newer version announced: stay quiet
        timer = setTimeout(() => {
          if (cancelled) return
          write({ at: Date.now() })                       // counts as today's showing
          setInfo({ message: u.message?.trim() || DEFAULT_TEXT, link: u.storeUrl?.trim() || DEFAULT_LINK })
        }, 3000)
      } catch { /* offline or not signed in: nothing to show */ }
    })()
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [skip])

  if (!info || skip) return null

  function update() {
    write({ at: Date.now(), clicked: true })              // never shown again on this browser
    window.open(info!.link, '_blank', 'noopener')
    setInfo(null)
  }

  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setInfo(null)} />
      <div role="dialog" aria-label="Update the Zippy app" className="relative w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl z-10">
        <button onClick={() => setInfo(null)} aria-label="Close" className="absolute right-3 top-3 p-1.5 text-[#9CA3AF] hover:text-[#111827]"><X className="w-5 h-5" /></button>
        <div className="w-12 h-12 rounded-2xl bg-[#DCFCE7] flex items-center justify-center mb-3">
          <Smartphone className="w-6 h-6 text-[#16A34A]" />
        </div>
        <h2 className="text-[17px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>Update the Zippy app</h2>
        <p className="text-[13.5px] text-[#6B7280] leading-relaxed mt-1.5">{info.message}</p>
        <button onClick={update} className="w-full mt-4 py-3 rounded-xl bg-[#16A34A] text-white text-[14px] font-[700] hover:bg-[#15803D] transition-all">Update on Play Store</button>
        <button onClick={() => setInfo(null)} className="w-full mt-1 py-2.5 text-[13px] text-[#9CA3AF]">Not now</button>
      </div>
    </div>
  )
}

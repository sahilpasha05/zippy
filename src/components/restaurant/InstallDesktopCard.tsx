'use client'

import { useEffect, useState } from 'react'
import { Download, Monitor } from 'lucide-react'
import { WINDOWS_APP_SIZE_MB, WINDOWS_APP_URL } from '@/lib/desktopApp'

// Shown on the restaurant's home page when it is opened on a computer (not a phone). Not shown inside the program itself.
export default function InstallDesktopCard() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const ua = navigator.userAgent
    setShow(!/Android|iPhone|iPad|Mobile/i.test(ua) && !/Electron/i.test(ua))
  }, [])
  if (!show) return null
  return (
    <div className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-5 flex flex-col gap-4 lg:flex-row lg:items-center">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#16A34A] text-white"><Monitor className="h-6 w-6" /></div>
      <div className="flex-1">
        <h2 className="text-[15px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>Install Zippy Restaurant on your Windows laptop</h2>
        <p className="mt-0.5 text-[13px] text-[#374151]">
          New orders pop up in front of everything with a loud alarm until you press Accept, and the kitchen ticket (KOT) prints automatically. It keeps running in the background, even with this browser closed.
        </p>
        <p className="mt-2 text-[12px] leading-relaxed text-[#6B7280]">
          After downloading, open the file. If Windows says &ldquo;Windows protected your PC&rdquo;, click <b>More info</b> then <b>Run anyway</b>. Type your 6-digit restaurant code once. To keep it on the taskbar, right-click its icon there and choose <b>Pin to taskbar</b>.
        </p>
      </div>
      <a href={WINDOWS_APP_URL} className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-5 py-3 text-[14px] font-bold text-white hover:bg-[#15803D]">
        <Download className="h-4 w-4" /> Download for Windows <span className="text-[11px] font-medium opacity-80">({WINDOWS_APP_SIZE_MB} MB)</span>
      </a>
    </div>
  )
}

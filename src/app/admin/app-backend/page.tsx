'use client'

import { useCallback, useEffect, useState } from 'react'
import { Database, CheckCircle2, XCircle, AlertTriangle, Trash2, Pencil } from 'lucide-react'
import AdminSidebar from '@/components/admin/AdminSidebar'

type City = {
  slug: string; name: string; supabase_url: string; supabase_anon_key: string
  site_url: string | null; is_default: boolean; is_active: boolean
}
type Check = { name: string; ok: boolean; detail?: string }

const EMPTY = { slug: 'tarikere', name: 'Tarikere', supabaseUrl: '', supabaseAnonKey: '', siteUrl: 'https://www.zippytarikere.com', active: true }
const host = (u: string) => { try { return new URL(u).hostname } catch { return u } }

export default function AdminAppBackendPage() {
  const [cities, setCities] = useState<City[]>([])
  const [websiteUrl, setWebsiteUrl] = useState<string | null>(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<'' | 'test' | 'save'>('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [checks, setChecks] = useState<Check[] | null>(null)

  // Update notice shown inside the mobile app (newest / oldest-allowed version code, message, Play Store link).
  const [rel, setRel] = useState({ latest: '', min: '', message: '', storeUrl: 'https://play.google.com/store/apps/details?id=com.zippy.mobile' })
  const [relMsg, setRelMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [relBusy, setRelBusy] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetch('/api/admin/app-release', { cache: 'no-store' })
      .then((r) => r.json().catch(() => ({})))
      .then((j) => {
        const r = j.release
        if (cancelled || !r) return
        setRel({ latest: r.latest_version_code?.toString() ?? '', min: r.min_version_code?.toString() ?? '', message: r.message ?? '', storeUrl: r.store_url ?? 'https://play.google.com/store/apps/details?id=com.zippy.mobile' })
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  async function saveRelease() {
    const force = rel.min.trim() ? `\n\nPhones OLDER than version ${rel.min} will have NO "Later" button: they must update to continue.` : ''
    if (!window.confirm(`Show an update notice to phones older than version ${rel.latest || '—'}?${force}`)) return
    setRelBusy(true); setRelMsg(null)
    const res = await fetch('/api/admin/app-release', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ latestVersionCode: rel.latest.trim() || null, minVersionCode: rel.min.trim() || null, message: rel.message, storeUrl: rel.storeUrl }),
    })
    const j = await res.json().catch(() => ({}))
    setRelBusy(false)
    setRelMsg(res.ok ? { ok: true, text: 'Saved. Phones will see it within a few minutes of opening the app.' } : { ok: false, text: j.error ?? 'Could not save.' })
  }

  // Bump to reload the list after a save or remove.
  const [reloadTick, setReloadTick] = useState(0)
  const load = useCallback(() => setReloadTick((t) => t + 1), [])
  useEffect(() => {
    let cancelled = false
    fetch('/api/admin/app-backend', { cache: 'no-store' })
      .then(async (res) => ({ res, j: await res.json().catch(() => ({})) }))
      .then(({ res, j }) => {
        if (cancelled) return
        if (!res.ok) { setLoadError(j.error ?? 'Could not load.'); return }
        setLoadError('')
        setCities(j.cities ?? [])
        setWebsiteUrl(j.website?.supabaseUrl ?? null)
      })
      .catch(() => { if (!cancelled) setLoadError('Could not load.') })
    return () => { cancelled = true }
  }, [reloadTick])

  const active = cities.find((c) => c.is_active && c.is_default) ?? cities.find((c) => c.is_active)
  const appUrl = active?.supabase_url ?? websiteUrl
  const differs = !!appUrl && !!websiteUrl && host(appUrl) !== host(websiteUrl)

  const set = (k: keyof typeof EMPTY, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }))
  const body = () => ({ slug: form.slug, name: form.name, supabaseUrl: form.supabaseUrl, supabaseAnonKey: form.supabaseAnonKey, siteUrl: form.siteUrl, isActive: form.active, isDefault: form.active })

  async function test() {
    setBusy('test'); setMsg(null); setChecks(null)
    const res = await fetch('/api/admin/app-backend/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) })
    const j = await res.json().catch(() => ({}))
    setBusy('')
    if (!res.ok && !j.checks) { setMsg({ ok: false, text: j.error ?? 'Could not test.' }); return }
    setChecks(j.checks ?? [])
    setMsg({ ok: !!j.ok, text: j.ok ? 'This address works.' : 'This address did not pass the check.' })
  }

  async function save() {
    const where = host(form.supabaseUrl)
    if (!window.confirm(`Tell the mobile app to use ${where}?\n\nPhones on the new app version switch to it the next time they open, and customers sign in again.`)) return
    setBusy('save'); setMsg(null); setChecks(null)
    const res = await fetch('/api/admin/app-backend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) })
    const j = await res.json().catch(() => ({}))
    setBusy('')
    if (j.test?.checks) setChecks(j.test.checks)
    if (!res.ok) { setMsg({ ok: false, text: j.error ?? 'Could not save.' }); return }
    setMsg({ ok: true, text: 'Saved. The app will pick it up within a few minutes.' })
    setEditing(false); setForm(EMPTY); load()
  }

  async function remove(c: City) {
    if (!window.confirm(`Remove "${c.name}" from the list?\n\nWith nothing active, the app follows the website's own database again.`)) return
    const res = await fetch(`/api/admin/app-backend?slug=${encodeURIComponent(c.slug)}`, { method: 'DELETE' })
    if (res.ok) { setMsg({ ok: true, text: 'Removed. The app now follows the website.' }); load() } else setMsg({ ok: false, text: 'Could not remove it.' })
  }

  function edit(c: City) {
    setEditing(true); setChecks(null); setMsg(null)
    setForm({ slug: c.slug, name: c.name, supabaseUrl: c.supabase_url, supabaseAnonKey: c.supabase_anon_key, siteUrl: c.site_url ?? '', active: c.is_active })
  }

  const input = 'mt-1 w-full px-3 py-2 rounded-xl bg-[#F3F4F6] text-[13.5px] outline-none focus:ring-2 focus:ring-[#7C3AED]/30'
  const ready = form.supabaseUrl.trim() && form.supabaseAnonKey.trim() && form.slug.trim() && form.name.trim()

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-[#F8FAFC]">
      <AdminSidebar />
      <main className="flex-1 overflow-auto">
        <div className="bg-white border-b border-[#E5E7EB] px-6 py-5 sticky top-0 z-10">
          <h1 className="text-[18px] font-[800] text-[#111827]" style={{ fontWeight: 800 }}>App Database</h1>
          <p className="text-[12.5px] text-[#9CA3AF]">Which database the mobile app uses. Change it here and phones follow, with no new app release.</p>
        </div>

        <div className="p-6 max-w-2xl space-y-4">
          {loadError && <div className="px-4 py-2.5 rounded-xl text-[13px] bg-[#FEE2E2] text-[#B91C1C]">{loadError}</div>}

          <div className="bg-white rounded-2xl border border-[#E5E7EB] p-4 space-y-2">
            <p className="flex items-center gap-2 text-[14px] font-[700] text-[#111827]"><Database className="w-4 h-4 text-[#7C3AED]" /> In use right now</p>
            <p className="text-[13px] text-[#374151]">
              <b>Mobile app:</b> {appUrl ? host(appUrl) : '—'}{' '}
              <span className="text-[#9CA3AF]">({active ? `from this list: ${active.name}` : "follows the website's settings"})</span>
            </p>
            <p className="text-[13px] text-[#374151]"><b>Website:</b> {websiteUrl ? host(websiteUrl) : '—'} <span className="text-[#9CA3AF]">(set in Vercel)</span></p>
            {differs && (
              <p className="flex items-start gap-2 text-[12.5px] text-[#B45309] bg-[#FFFBEB] rounded-xl px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                The app and the website are on different databases. Orders from the app will not appear here. That is only right if you are in the middle of a move.
              </p>
            )}
          </div>

          {cities.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E5E7EB] divide-y divide-[#F3F4F6]">
              {cities.map((c) => (
                <div key={c.slug} className="p-4 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-[13.5px] font-[700] text-[#111827]">{c.name} <span className="text-[11px] font-[500] text-[#9CA3AF]">{c.slug}</span></p>
                    <p className="text-[12px] text-[#6B7280] truncate">{host(c.supabase_url)}</p>
                  </div>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full ${c.is_active ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#F3F4F6] text-[#6B7280]'}`}>{c.is_active ? (c.is_default ? 'Default' : 'Active') : 'Off'}</span>
                  <button onClick={() => edit(c)} className="p-2 rounded-lg border border-[#E5E7EB] text-[#374151]" aria-label="Edit"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => remove(c)} className="p-2 rounded-lg border border-[#FEE2E2] text-[#DC2626]" aria-label="Remove"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-[#E5E7EB] p-4 space-y-3">
            <p className="text-[14px] font-[700] text-[#111827]">{editing ? `Edit ${form.name}` : cities.length ? 'Add or replace a city' : 'Use a different database for the app'}</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[11.5px] font-[600] text-[#6B7280]">City name
                <input value={form.name} onChange={(e) => set('name', e.target.value)} className={input} /></label>
              <label className="block text-[11.5px] font-[600] text-[#6B7280]">Short name
                <input value={form.slug} onChange={(e) => set('slug', e.target.value.toLowerCase())} disabled={editing} className={input} /></label>
            </div>
            <label className="block text-[11.5px] font-[600] text-[#6B7280]">Supabase project address
              <input value={form.supabaseUrl} onChange={(e) => set('supabaseUrl', e.target.value)} placeholder="https://xxxxxxxx.supabase.co" className={input} /></label>
            <label className="block text-[11.5px] font-[600] text-[#6B7280]">Public key (anon / publishable)
              <textarea value={form.supabaseAnonKey} onChange={(e) => set('supabaseAnonKey', e.target.value)} rows={3} placeholder="eyJ…  or  sb_publishable_…" className={input} /></label>
            <p className="text-[11.5px] text-[#9CA3AF] -mt-1">Never paste the secret key here. It is refused automatically.</p>
            <label className="block text-[11.5px] font-[600] text-[#6B7280]">Website address (optional)
              <input value={form.siteUrl} onChange={(e) => set('siteUrl', e.target.value)} placeholder="https://www.zippytarikere.com" className={input} /></label>
            <label className="flex items-center gap-2 text-[12.5px] text-[#374151]">
              <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} className="w-4 h-4 accent-[#7C3AED]" />
              Use this for the app
            </label>

            {msg && <div className={`px-4 py-2.5 rounded-xl text-[13px] ${msg.ok ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FEE2E2] text-[#B91C1C]'}`}>{msg.text}</div>}
            {checks && (
              <ul className="space-y-1">
                {checks.map((c) => (
                  <li key={c.name} className="flex items-center gap-2 text-[12.5px] text-[#374151]">
                    {c.ok ? <CheckCircle2 className="w-4 h-4 text-[#16A34A]" /> : <XCircle className="w-4 h-4 text-[#DC2626]" />}
                    {c.name}{c.detail ? <span className="text-[#9CA3AF]"> ({c.detail})</span> : null}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex gap-2">
              <button onClick={test} disabled={!!busy || !ready}
                className="px-4 py-2 rounded-xl border border-[#E5E7EB] text-[13px] font-[600] text-[#374151] disabled:opacity-50">{busy === 'test' ? 'Testing…' : 'Test'}</button>
              <button onClick={save} disabled={!!busy || !ready}
                className="px-5 py-2 rounded-xl bg-[#7C3AED] text-white text-[13px] font-[600] hover:bg-[#6D28D9] disabled:opacity-50">{busy === 'save' ? 'Saving…' : 'Save'}</button>
              {editing && <button onClick={() => { setEditing(false); setForm(EMPTY); setMsg(null); setChecks(null) }} className="px-4 py-2 rounded-xl text-[13px] text-[#6B7280]">Cancel</button>}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E7EB] p-4 space-y-3">
            <p className="text-[14px] font-[700] text-[#111827]">Update notice in the app</p>
            <p className="text-[12px] text-[#6B7280]">
              After you publish a new version on the Play Store, set its number here. Phones on an older version see a window with an <b>Update now</b> button. Leave both empty for no notice.
              The version number is the one in brackets on the Expo build page, for example <b>1.0.0 (9)</b> means 9. While a newest version is set, signed-in customers on the <b>website</b> also see a once-a-day pop-up with the same message and Play Store button, and it stops for a customer once they tap the button.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[11.5px] font-[600] text-[#6B7280]">Newest version
                <input value={rel.latest} onChange={(e) => setRel((r) => ({ ...r, latest: e.target.value.replace(/\D/g, '') }))} inputMode="numeric" placeholder="e.g. 10" className={input} /></label>
              <label className="block text-[11.5px] font-[600] text-[#6B7280]">Oldest allowed (optional)
                <input value={rel.min} onChange={(e) => setRel((r) => ({ ...r, min: e.target.value.replace(/\D/g, '') }))} inputMode="numeric" placeholder="e.g. 9" className={input} /></label>
            </div>
            <p className="text-[11.5px] text-[#9CA3AF] -mt-1">Phones older than &quot;oldest allowed&quot; cannot close the window, so use it only when old versions truly must stop.</p>
            <label className="block text-[11.5px] font-[600] text-[#6B7280]">Message (optional)
              <textarea value={rel.message} onChange={(e) => setRel((r) => ({ ...r, message: e.target.value }))} rows={2} maxLength={300} placeholder="A new version of Zippy is ready with fixes and new features." className={input} /></label>
            <label className="block text-[11.5px] font-[600] text-[#6B7280]">Play Store link
              <input value={rel.storeUrl} onChange={(e) => setRel((r) => ({ ...r, storeUrl: e.target.value }))} className={input} /></label>
            {relMsg && <div className={`px-4 py-2.5 rounded-xl text-[13px] ${relMsg.ok ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FEE2E2] text-[#B91C1C]'}`}>{relMsg.text}</div>}
            <button onClick={saveRelease} disabled={relBusy}
              className="px-5 py-2 rounded-xl bg-[#7C3AED] text-white text-[13px] font-[600] hover:bg-[#6D28D9] disabled:opacity-50">{relBusy ? 'Saving…' : 'Save update notice'}</button>
          </div>

          <p className="text-[12px] text-[#9CA3AF]">
            Nothing saved here means the app follows the website&apos;s own database. This list only changes the <b>mobile app</b>. To move the website itself, change its Supabase settings in Vercel.
            An address is checked before it is saved, and one that does not work is refused.
          </p>
        </div>
      </main>
    </div>
  )
}

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminOnly, backendProblem, testBackend } from '@/lib/appBackend'

// Admin-only. The list of databases the mobile app can use, one row per city (see Admin -> App Database).
// With no active row the app follows the website's own Supabase settings (the Vercel variables).

export async function GET() {
  const denied = await adminOnly()
  if (denied) return denied
  const admin = createAdminClient()
  const { data, error } = await admin.from('app_cities').select('*').order('name')
  if (error) return NextResponse.json({ error: 'Could not read the list. Has supabase-migration-app-cities.sql been run?' }, { status: 502 })
  return NextResponse.json({
    cities: data ?? [],
    website: { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null },
  })
}

export async function POST(req: NextRequest) {
  const denied = await adminOnly()
  if (denied) return denied
  let b: { slug?: string; name?: string; supabaseUrl?: string; supabaseAnonKey?: string; siteUrl?: string; isDefault?: boolean; isActive?: boolean }
  try { b = await req.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }

  const slug = (b.slug ?? '').trim().toLowerCase()
  const name = (b.name ?? '').trim()
  const url = (b.supabaseUrl ?? '').trim().replace(/\/+$/, '')
  const key = (b.supabaseAnonKey ?? '').trim()
  const siteUrl = (b.siteUrl ?? '').trim().replace(/\/+$/, '') || null
  if (!/^[a-z0-9-]+$/.test(slug)) return NextResponse.json({ error: 'The short name can only use small letters, numbers and dashes.' }, { status: 400 })
  if (!name) return NextResponse.json({ error: 'Add the city name.' }, { status: 400 })
  const problem = backendProblem({ url, key })
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })
  if (siteUrl && !/^https:\/\/[^\s/]+$/.test(siteUrl)) return NextResponse.json({ error: 'The website address must look like https://www.example.com' }, { status: 400 })

  // Never save an address that does not work: the whole app would stop loading data.
  const test = await testBackend({ url, key })
  if (!test.ok) return NextResponse.json({ error: 'That project could not be reached with this key, so it was not saved.', test }, { status: 422 })

  const admin = createAdminClient()
  const isActive = b.isActive !== false
  const isDefault = isActive && b.isDefault !== false
  if (isDefault) {
    // Only one city can be the default: clear the others first.
    const { error: clearErr } = await admin.from('app_cities').update({ is_default: false }).neq('slug', slug).eq('is_default', true)
    if (clearErr) return NextResponse.json({ error: 'Could not update the list.' }, { status: 502 })
  }
  const { error } = await admin.from('app_cities').upsert(
    { slug, name, supabase_url: url, supabase_anon_key: key, site_url: siteUrl, is_default: isDefault, is_active: isActive, updated_at: new Date().toISOString() },
    { onConflict: 'slug' },
  )
  if (error) return NextResponse.json({ error: 'Could not save.' }, { status: 502 })
  return NextResponse.json({ ok: true, test })
}

export async function DELETE(req: NextRequest) {
  const denied = await adminOnly()
  if (denied) return denied
  const slug = req.nextUrl.searchParams.get('slug') ?? ''
  if (!slug) return NextResponse.json({ error: 'Missing city' }, { status: 400 })
  const admin = createAdminClient()
  const { error } = await admin.from('app_cities').delete().eq('slug', slug)
  if (error) return NextResponse.json({ error: 'Could not remove it.' }, { status: 502 })
  return NextResponse.json({ ok: true })
}

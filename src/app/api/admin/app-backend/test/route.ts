import { NextRequest, NextResponse } from 'next/server'
import { adminOnly, backendProblem, testBackend } from '@/lib/appBackend'

// Admin-only: checks an address and key without saving anything.
export async function POST(req: NextRequest) {
  const denied = await adminOnly()
  if (denied) return denied
  let b: { supabaseUrl?: string; supabaseAnonKey?: string }
  try { b = await req.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const url = (b.supabaseUrl ?? '').trim().replace(/\/+$/, '')
  const key = (b.supabaseAnonKey ?? '').trim()
  const problem = backendProblem({ url, key })
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })
  return NextResponse.json(await testBackend({ url, key }))
}

import type { SupabaseClient } from '@supabase/supabase-js'

// The order panels (restaurant, grocery, store, dairy, rider) used to re-download up to 500 orders with all
// their items every 30 seconds just to catch changes - most of the app's data usage. They now ask a very small
// question instead: the id, status, rider, payment, total and item count of the recent and still-open orders.
// The full list is reloaded only when that answer changes, plus once every few minutes as a safety net.
// Item count is part of the answer on purpose: an order is saved first and its items a moment later, and a
// panel must not keep showing an order without its items.

const OPEN_OR_RECENT_HOURS = 36
const COLUMNS = 'id, status, total, payment_status, delivery_partner_id'

function openOrRecentFilter() {
  const since = new Date(Date.now() - OPEN_OR_RECENT_HOURS * 3600_000).toISOString()
  return `status.not.in.(delivered,cancelled),placed_at.gte.${since}`
}

/** Small fingerprint of the orders where `column` = `value` (restaurant_id, store_partner_id, ...). null on error. */
export async function ordersSignature(supabase: SupabaseClient, column: string, value: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('orders')
    .select(`${COLUMNS}, order_items(count)`)
    .eq(column, value)
    .or(openOrRecentFilter())
    .order('placed_at', { ascending: false })
    .limit(300)
  return error || !data ? null : JSON.stringify(data)
}

/** Same, for orders where only some lines were routed to this grocery partner (see lib/partnerOrders.ts). */
export async function splitOrdersSignature(supabase: SupabaseClient, partnerId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('orders')
    .select(`${COLUMNS}, order_items!inner(id)`)
    .eq('order_items.grocery_partner_id', partnerId)
    .or(openOrRecentFilter())
    .order('placed_at', { ascending: false })
    .limit(300)
  return error || !data ? null : JSON.stringify(data)
}

/** Whole-order assignments plus routed lines, for the grocery and dairy partner panels. */
export async function groceryPartnerSignature(supabase: SupabaseClient, partnerId: string): Promise<string | null> {
  const [a, b] = await Promise.all([ordersSignature(supabase, 'grocery_partner_id', partnerId), splitOrdersSignature(supabase, partnerId)])
  return a === null || b === null ? null : `${a}|${b}`
}

/**
 * Returns a function to call on a timer. Each call fetches the small fingerprint and runs `reload` only if it
 * changed since the last call - or if `fullEveryMs` has passed without a reload. If the check itself fails
 * (offline, error) it does nothing and tries again next time.
 */
export function changeTicker(getSignature: () => Promise<string | null>, reload: () => unknown, fullEveryMs = 5 * 60_000) {
  let last: string | null = null
  let lastReload = Date.now()
  return async function tick() {
    const sig = await getSignature().catch(() => null)
    if (sig === null) return
    const stale = Date.now() - lastReload >= fullEveryMs
    if (last !== null && sig === last && !stale) return
    // The first tick has nothing to compare with, so it reloads once; panels load their data just before
    // starting the timer, so that costs one extra load per page visit.
    last = sig
    lastReload = Date.now()
    await reload()
  }
}

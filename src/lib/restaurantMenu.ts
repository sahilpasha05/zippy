import { createBrowserClient } from '@supabase/ssr'
import { loadCached } from '@/lib/pageCache'

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export type Restaurant = {
  id: string; name: string; slug: string
  cuisine: string[]; description: string
  cover_url: string | null; logo_url: string | null
  address: string; delivery_time: number
  min_order: number; delivery_fee: number
  is_open: boolean; rating: number
}

const PLACEHOLDER_IMAGE = 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=200&h=200&fit=crop'

export type MenuItem = { id: string; name: string; desc: string; price: number; image: string; isVeg: boolean; isBestseller: boolean; isPinned?: boolean; rating: number }
export type MenuSection = { category: string; items: MenuItem[] }

export type MenuData = { restaurant: Restaurant | null; menu: MenuSection[] }
export const menuKey = (slug: string) => `menu:${slug}`

async function fetchMenu(slug: string): Promise<MenuData> {
  const { data: rest, error } = await supabase
    .from('restaurants')
    .select('id, name, slug, cuisine, description, cover_url, logo_url, address, delivery_time, min_order, delivery_fee, is_open, rating')
    .eq('slug', slug)
    .maybeSingle()
  if (error) throw error
  if (!rest) return { restaurant: null, menu: [] }

  const [{ data: cats, error: catError }, { data: prods, error: prodError }] = await Promise.all([
    supabase.from('restaurant_categories').select('id, name').eq('restaurant_id', rest.id).order('sort_order'),
    supabase.from('restaurant_products').select('*, restaurant_categories(name)').eq('restaurant_id', rest.id).eq('is_available', true).order('created_at'),
  ])
  if (catError || prodError) throw catError ?? prodError

  const toMenuItem = (p: Record<string, unknown>): MenuItem => ({
    id: p.id as string,
    name: p.name as string,
    desc: (p.description as string | null) ?? '',
    price: Number(p.price),
    image: (p.image_url as string | null) ?? PLACEHOLDER_IMAGE,
    isVeg: p.is_veg as boolean,
    isBestseller: p.is_bestseller as boolean,
    isPinned: p.is_pinned === true,
    rating: Number(p.rating ?? 4),
  })

  // Items within each category go cheapest first. The Weekend Offer
  // section is left in its own order.
  // Dishes the restaurant pinned come first, then cheapest first.
  const byPrice = (x: MenuItem, y: MenuItem) => Number(!!y.isPinned) - Number(!!x.isPinned) || x.price - y.price
  const sections: MenuSection[] = (cats ?? [])
    .map((c) => {
      const items = (prods ?? []).filter((p) => p.category_id === c.id).map(toMenuItem)
      return { category: c.name, items: c.name === 'Weekend Offer' ? items : items.sort(byPrice) }
    })
    .filter((s) => s.items.length > 0)

  const uncategorized = (prods ?? []).filter((p) => !p.category_id).map(toMenuItem)
  if (uncategorized.length > 0) sections.push({ category: 'Other', items: uncategorized.sort(byPrice) })

  return { restaurant: rest as Restaurant, menu: sections }
}

export const loadMenu = (slug: string) => loadCached(menuKey(slug), () => fetchMenu(slug))

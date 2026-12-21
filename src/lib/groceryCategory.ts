import { createBrowserClient } from '@supabase/ssr'
import { loadCached } from '@/lib/pageCache'

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export type Category = { id: string; name: string; slug: string; image_url: string | null; available: boolean }
export type Subcategory = { id: string; name: string; slug: string; image_url: string | null }
export type Product = {
  id: string; name: string; price: number; mrp: number | null
  weight: string | null; brand: string | null; rating: number | null
  in_stock: boolean; image_url: string | null; subcategory_id: string | null
}
export type CategoryData = {
  category: Category | null; allCategories: Category[]
  subcategories: Subcategory[]; products: Product[]
}
export const categoryKey = (slug: string) => `category:${slug}`

async function fetchCategory(slug: string): Promise<CategoryData> {
  const [{ data: cat, error: catError }, { data: cats, error: listError }] = await Promise.all([
    supabase.from('grocery_categories').select('id, name, slug, image_url, available').eq('slug', slug).maybeSingle(),
    supabase.from('grocery_categories').select('id, name, slug, image_url, available').eq('is_active', true).order('sort_order'),
  ])
  if (catError || listError) throw catError ?? listError
  const allCategories = (cats as Category[]) ?? []
  if (!cat) return { category: null, allCategories, subcategories: [], products: [] }

  const [{ data: subs, error: subError }, { data: prods, error: prodError }] = await Promise.all([
    supabase.from('grocery_subcategories').select('id, name, slug, image_url').eq('category_id', cat.id).eq('is_active', true).order('sort_order'),
    supabase.from('grocery_products').select('id, name, price, mrp, weight, brand, rating, in_stock, image_url, subcategory_id')
      .eq('category_id', cat.id).eq('is_active', true).order('created_at', { ascending: false }),
  ])
  if (subError || prodError) throw subError ?? prodError
  return { category: cat as Category, allCategories, subcategories: (subs as Subcategory[]) ?? [], products: (prods as Product[]) ?? [] }
}

export const loadCategory = (slug: string) => loadCached(categoryKey(slug), () => fetchCategory(slug))

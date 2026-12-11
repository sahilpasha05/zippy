// setInterval that only does work while the browser tab is visible. When the tab comes back it runs once straight
// away if a run was skipped, so nothing looks stale. Used by the admin panel's background refreshes, which used to
// keep calling Supabase from tabs nobody was looking at. Returns a function that stops it.
export function visibleInterval(fn: () => void, ms: number): () => void {
  let skipped = false
  const id = setInterval(() => {
    if (document.visibilityState === 'visible') fn()
    else skipped = true
  }, ms)
  const onVisible = () => {
    if (document.visibilityState === 'visible' && skipped) {
      skipped = false
      fn()
    }
  }
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    clearInterval(id)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

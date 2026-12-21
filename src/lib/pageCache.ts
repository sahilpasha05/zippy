// Keeps what a page has already loaded in this browser tab, so going back to it
// shows at once, and lets a page start loading while the customer's finger is
// still on the link. Memory only: a full reload always starts fresh.

// Within this time a saved copy is used without asking the database again, so a
// price, stock or open/closed change can take this long to appear.
const FRESH_MS = 60_000

type Entry = { at: number; value?: unknown; pending?: Promise<unknown> }
const entries = new Map<string, Entry>()

/** The last loaded copy, however old. */
export function peekCache<T>(key: string): T | undefined {
  return entries.get(key)?.value as T | undefined
}

/** A fresh copy if there is one, otherwise loads. Callers share a load already in flight. */
export function loadCached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const entry = entries.get(key)
  if (entry?.pending) return entry.pending as Promise<T>
  if (entry && Date.now() - entry.at < FRESH_MS) return Promise.resolve(entry.value as T)

  const pending = load().then(
    (value) => {
      entries.set(key, { at: Date.now(), value })
      return value
    },
    (error) => {
      // A failed load is never saved; an older good copy is kept.
      if (entry) entries.set(key, { at: entry.at, value: entry.value })
      else entries.delete(key)
      throw error
    },
  )
  entries.set(key, { at: entry?.at ?? 0, value: entry?.value, pending })
  return pending
}

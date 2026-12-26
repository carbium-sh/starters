// The browser's side of this app's routes.

/** How to change a variable, wherever the app runs. */
export const HOW_TO_SET =
  'On Vercel, set it in the project’s environment variables and redeploy. On your computer, set it in .env and restart the app.'

// What a quote says about the app's key, for the one line at the top of the page (components/key-notice.tsx).
let notice: string | null = null
const readers = new Set<() => void>()
export const readNotice = () => notice
export function onNotice(reader: () => void): () => void {
  readers.add(reader)
  return () => readers.delete(reader)
}

/** Calls one of this app's routes; a refusal becomes an Error with the route's own message, its cause the failed check. */
export async function api<T>(path: string, init: { body?: object; signal?: AbortSignal } = {}): Promise<T> {
  const { body, signal } = init
  const response = await fetch(path, {
    signal,
    ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => {
    throw new Error(
      navigator.onLine
        ? 'The app did not answer. Try again in a moment.'
        : 'You are offline. Check your connection and try again.',
    )
  })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(json.error ?? `The server answered HTTP ${response.status}.`, { cause: json.check })
  }
  // Only the answers that say something about the key change the line about it.
  if ('notice' in json && json.notice !== notice) {
    notice = json.notice
    readers.forEach((reader) => reader())
  }
  return json as T
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

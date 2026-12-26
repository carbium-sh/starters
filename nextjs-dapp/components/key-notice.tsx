'use client'

import { useSyncExternalStore } from 'react'
import { onNotice, readNotice } from '@/lib/api'

/** Shown once on the page while the key gets no quotes and they are asked without it. */
export function KeyNotice() {
  const notice = useSyncExternalStore(onNotice, readNotice, () => undefined)
  return (
    <div role="status" className="empty:hidden">
      {notice && (
        <p className="border border-quote/50 bg-quote/10 px-4 py-3 text-sm leading-relaxed text-quote-text">{notice}</p>
      )}
    </div>
  )
}

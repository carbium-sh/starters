'use client'

import { useSyncExternalStore } from 'react'
import { onNotice, readNotice } from '@/lib/api'

/** Shown once on the page while the key gets no quotes and they are asked without it. */
export function KeyNotice() {
  const notice = useSyncExternalStore(onNotice, readNotice, () => undefined)
  return (
    <div role="status">
      {notice && (
        <p className="mt-6 rounded-xl border border-amber-600/40 bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
          {notice}
        </p>
      )}
    </div>
  )
}

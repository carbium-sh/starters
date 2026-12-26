'use client'

import { useEffect, useState } from 'react'
import { QUOTE_LIFETIME_MS } from '@/lib/quote'

const LIFE = QUOTE_LIFETIME_MS / 1000

/** What is left of a quote's 30 seconds. Without a quote that lives, and with onRenew, it is the button for a new one. */
export function QuoteDial({ expiresAt, onRenew }: { expiresAt?: number; onRenew?: () => void }) {
  const [left, setLeft] = useState(LIFE)

  useEffect(() => {
    if (!expiresAt) return
    const tick = () => setLeft(Math.min(LIFE, Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))))
    const first = setTimeout(tick)
    const timer = setInterval(tick, 500)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [expiresAt])

  const face = (
    <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90" fill="none">
      <circle
        cx="32"
        cy="32"
        r="30"
        pathLength="60"
        strokeWidth="3"
        strokeDasharray="0.35 0.65"
        stroke="var(--faint)"
      />
      <circle cx="32" cy="32" r="24" strokeWidth="4" stroke="var(--line)" />
      {expiresAt && (
        <circle
          cx="32"
          cy="32"
          r="24"
          pathLength={LIFE}
          strokeWidth="4"
          stroke="var(--color-quote)"
          strokeDasharray={`${left} ${LIFE}`}
          className="motion-safe:transition-[stroke-dasharray] motion-safe:duration-1000 motion-safe:ease-linear"
        />
      )}
    </svg>
  )
  const box = 'relative flex size-16 shrink-0 items-center justify-center rounded-full'
  if (onRenew) {
    return (
      <button type="button" onClick={onRenew} aria-label="Get a new quote" className={`${box} hover:bg-inset`}>
        {face}
        <svg
          viewBox="0 0 24 24"
          className="size-5 text-quote-text"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 1 1-2.6-6.4L21 8" />
          <path d="M21 3v5h-5" />
        </svg>
      </button>
    )
  }
  return (
    <div aria-hidden="true" className={box}>
      {face}
      <span className="font-mono text-lg font-semibold text-quote-text tabular-nums">{expiresAt ? left : '··'}</span>
    </div>
  )
}

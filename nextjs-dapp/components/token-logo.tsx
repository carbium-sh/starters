'use client'

import { useState } from 'react'
import { CarbiumTokens } from '@carbium/sdk/tokens'

// Carbium's token API needs no key, so the browser loads token logos from it directly.
const tokenApi = new CarbiumTokens()

/** A token's logo, or its first letter when it has none. The line on its edge keeps a black logo visible on the dark ground. */
export function TokenLogo({ mint, symbol, size }: { mint: string; symbol: string; size: number }) {
  const [missing, setMissing] = useState(false)
  const shared = 'shrink-0 rounded-full bg-inset outline-1 -outline-offset-1 outline-faint'
  if (missing) {
    return (
      <span
        aria-hidden="true"
        className={`${shared} flex items-center justify-center font-mono text-xs text-muted uppercase`}
        style={{ width: size, height: size }}
      >
        {[...symbol][0]}
      </span>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- token logos come from any mint
    <img
      src={tokenApi.imageUrl(mint)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setMissing(true)}
      className={shared}
      style={{ width: size, height: size }}
    />
  )
}

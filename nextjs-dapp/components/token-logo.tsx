import { CarbiumTokens } from '@carbium/sdk/tokens'

// Carbium's token API needs no key, so the browser loads token logos from it directly.
const tokenApi = new CarbiumTokens()

export function TokenLogo({ mint, size }: { mint: string; size: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- token logos come from any mint
    <img
      src={tokenApi.imageUrl(mint)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className="shrink-0 rounded-full bg-cream"
      style={{ width: size, height: size }}
    />
  )
}

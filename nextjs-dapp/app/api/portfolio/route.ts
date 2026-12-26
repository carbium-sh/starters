// What a wallet holds: SOL and its tokens from one DAS getAssetsByOwner call, USD values from one prices call.
import type { NextRequest } from 'next/server'
import { isCarbiumError } from '@carbium/sdk'
import { address, answer, carbium, hasKey, quotes, Refusal, words } from '@/lib/carbium'
import { HOW_TO_SET } from '@/lib/api'
import { limit } from '@/lib/limit'
import { TOKENS } from '@/lib/quote'

const PAGE = 1000 // the most assets one call returns
const PRICED = 64 // the most mints one prices call takes
const KEPT_MS = 60_000 // an answer serves everyone who looks at the same wallet, in this server's memory

export type Portfolio = {
  lamports: number | null
  solUsd: number | null
  tokens: { mint: string; symbol: string; balance: number; decimals: number; usd: number | null }[]
  /** Assets on this page that are not fungible tokens. */
  others: number
  /** The wallet holds more than one page. */
  cut: boolean
  /** Tokens past the ones one prices call covers. */
  unpriced: number
  /** Why no USD values came with the balances. */
  usdProblem?: string
}

const kept = new Map<string, { until: number; portfolio: Portfolio }>()

export async function GET(request: NextRequest) {
  return answer(async (): Promise<Portfolio> => {
    const query = request.nextUrl.searchParams
    if ([...query.keys()].some((name) => name !== 'owner')) throw new Refusal(400, 'the only parameter is owner')
    const ownerAddress = address(query.get('owner'), 'owner')
    if (!hasKey())
      throw new Refusal(401, `Holdings need a Carbium key, free at carbium.sh, in CARBIUM_KEY. ${HOW_TO_SET}`)
    const now = Date.now()
    for (const [owner, { until }] of kept) if (until <= now) kept.delete(owner)
    const last = kept.get(ownerAddress)
    if (last) return last.portfolio
    limit(request, 'portfolio')

    const list = await carbium().das.getAssetsByOwner({
      ownerAddress,
      limit: PAGE,
      displayOptions: { showFungible: true, showNativeBalance: true },
    })
    const fungible = list.items.filter((asset) => asset.interface.startsWith('Fungible'))
    const held = fungible.flatMap((asset) => {
      const info = asset.token_info as { balance?: number; decimals?: number } | undefined
      const meta = (asset.content?.metadata ?? {}) as { symbol?: string; name?: string }
      if (!info?.balance) return []
      const symbol = meta.symbol || meta.name || asset.id.slice(0, 4)
      return [{ mint: asset.id, symbol, balance: info.balance, decimals: info.decimals ?? 0 }]
    })

    const mints = [...new Set([TOKENS.SOL.mint, ...held.map((token) => token.mint)])]
    const asked = { mints: mints.slice(0, PRICED) }
    let usdProblem: string | undefined
    const prices = await quotes((carbium) => carbium.quote.prices(asked)).catch((error: unknown) => {
      if (!isCarbiumError(error)) throw error
      usdProblem = `USD values did not load. ${words(error)}` // the balances still show
    })
    const { solUsd = null, rows = [] } = prices?.result ?? {}
    const usd = new Map(rows.map(([mint, price]) => [mint, price] as const))
    const portfolio: Portfolio = {
      lamports: list.nativeBalance?.lamports ?? null,
      solUsd,
      tokens: held
        .map((token) => {
          const price = usd.get(token.mint)
          return { ...token, usd: price == null ? null : (price * token.balance) / 10 ** token.decimals }
        })
        .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1)),
      others: list.items.length - fungible.length,
      cut: list.items.length >= PAGE,
      unpriced: Math.max(0, mints.length - PRICED),
      usdProblem,
    }
    if (!usdProblem) kept.set(ownerAddress, { until: now + KEPT_MS, portfolio })
    return portfolio
  })
}

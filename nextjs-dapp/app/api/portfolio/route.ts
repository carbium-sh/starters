// What a wallet holds: SOL and its tokens from one DAS getAssetsByOwner call, USD values from one prices call.
import type { NextRequest } from 'next/server'
import { address, answer, carbium, Refusal } from '@/lib/carbium'

const SOL = 'So11111111111111111111111111111111111111112'

export async function GET(request: NextRequest) {
  return answer(async () => {
    const query = request.nextUrl.searchParams
    if ([...query.keys()].some((name) => name !== 'owner')) throw new Refusal(400, 'the only parameter is owner')
    const ownerAddress = address(query.get('owner'), 'owner')
    const list = await carbium().das.getAssetsByOwner({
      ownerAddress,
      limit: 1000,
      displayOptions: { showFungible: true, showNativeBalance: true },
    })
    const fungible = list.items.filter((asset) => asset.interface.startsWith('Fungible'))
    const held = fungible.flatMap((asset) => {
      const info = asset.token_info as { balance?: number; decimals?: number } | undefined
      const meta = (asset.content?.metadata ?? {}) as { symbol?: string; name?: string }
      if (!info?.balance) return []
      return [{ mint: asset.id, symbol: meta.symbol || meta.name || asset.id.slice(0, 4), balance: info.balance, decimals: info.decimals ?? 0 }]
    })
    // prices takes 1 to 64 mints; SOL goes first so the list is never empty.
    const mints = [...new Set([SOL, ...held.map((token) => token.mint)])]
    const { solUsd, rows } = await carbium().quote.prices({ mints: mints.slice(0, 64) })
    const usd = new Map(rows.map(([mint, price]) => [mint, price] as const))
    return {
      lamports: list.nativeBalance?.lamports ?? null,
      solUsd,
      tokens: held.map((token) => {
        const price = usd.get(token.mint)
        return { ...token, usd: price == null ? null : (price * token.balance) / 10 ** token.decimals }
      }),
      others: list.items.length - fungible.length,
      cut: list.items.length >= 1000, // the wallet holds more than this one page
      unpriced: Math.max(0, mints.length - 64),
    }
  })
}

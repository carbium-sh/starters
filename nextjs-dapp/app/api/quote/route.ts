// One quote, amounts in base units. It is valid for 30 seconds; nothing is built or sent.
import { isCarbiumError } from '@carbium/sdk'
import { address, answer, baseUnits, fields, quotes, Refusal } from '@/lib/carbium'
import { limit } from '@/lib/limit'
import { formatToken, SLIPPAGE_BPS, type Quote } from '@/lib/quote'

export async function POST(request: Request) {
  return answer(async (): Promise<Quote & { notice: string | null }> => {
    const body = await fields(request, ['inputMint', 'outputMint', 'amount'])
    const asked = {
      src_mint: address(body.inputMint, 'inputMint'),
      dst_mint: address(body.outputMint, 'outputMint'),
      amount_in: baseUnits(body.amount, 'amount'),
      slippage_bps: SLIPPAGE_BPS,
      usd: true,
    }
    limit(request, 'quote')
    const { result: quote, notice } = await quotes((carbium) => carbium.quote.quote(asked)).catch((error: unknown) => {
      const least =
        isCarbiumError(error) && (error.data as { min_amount_in?: unknown } | null | undefined)?.min_amount_in
      if (!Number.isSafeInteger(least)) throw error
      throw new Refusal(400, `This amount is too small. Enter at least ${formatToken(String(least), asked.src_mint)}.`)
    })
    return {
      quoteId: quote.quoteId,
      inputMint: quote.inputMint,
      outputMint: quote.outputMint,
      srcAmountIn: quote.srcAmountIn,
      destAmountOut: quote.destAmountOut,
      minAmountOut: quote.minAmountOut,
      platformFee: quote.platformFee,
      srcUsd: quote.srcAmountUsd ?? null,
      dstUsd: quote.dstAmountUsd ?? null,
      route: quote.routePlan.map(({ hop, percent, swapInfo }) => ({
        hop,
        percent,
        label: swapInfo.label,
        from: swapInfo.inputMint,
        to: swapInfo.outputMint,
      })),
      notice,
    }
  })
}

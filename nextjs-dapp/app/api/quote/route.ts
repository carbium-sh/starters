// One quote, amounts in base units. It is valid for 30 seconds; nothing is built or sent.
import { address, answer, carbium, fields, Refusal } from '@/lib/carbium'

export async function POST(request: Request) {
  return answer(async () => {
    const body = await fields(request, ['inputMint', 'outputMint', 'amount'])
    if (typeof body.amount !== 'string' || !/^[1-9]\d{0,19}$/.test(body.amount)) throw new Refusal(400, 'amount must be base units, as a decimal string')
    const quote = await carbium().quote.quote({
      src_mint: address(body.inputMint, 'inputMint'),
      dst_mint: address(body.outputMint, 'outputMint'),
      amount_in: body.amount,
      slippage_bps: 50,
    })
    return {
      quoteId: quote.quoteId,
      inputMint: quote.inputMint,
      outputMint: quote.outputMint,
      inAmount: quote.srcAmountIn,
      outAmount: quote.destAmountOut,
      minAmountOut: quote.minAmountOut,
      route: quote.routePlan.map((leg) => leg.swapInfo.label),
    }
  })
}

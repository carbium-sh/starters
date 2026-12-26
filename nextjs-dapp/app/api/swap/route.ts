// Builds one unsigned transaction for the visitor's own wallet and simulates it on an RPC that is not Carbium's: one build
// and one simulation per request, not retried. Nothing on the server signs or sends. The page checks the bytes as well and
// hands them to the wallet.
import { swapBalanceRefusals, swapRefusals } from '@carbium/sdk'
import { address, answer, baseUnits, fields, quotes, Refusal } from '@/lib/carbium'
import { limit } from '@/lib/limit'
import { lossOf, lossRefusal, SLIPPAGE_BPS, tokenOf } from '@/lib/quote'
import { secondRpc } from '@/lib/simulate'

/** What the wallet may spend in SOL beyond the quote, the network fee and rent: charges of the exchanges on the route. */
const MAX_EXTRA_LAMPORTS = 1_000_000

/** What the swap loses at Carbium's market prices, asked here: a caller of this route may not have shown it to anyone. */
async function marketLoss(quote: { inputMint: string; outputMint: string; srcAmountIn: string; minAmountOut: string }) {
  const mints = [quote.inputMint, quote.outputMint]
  const { result } = await quotes((carbium) => carbium.quote.prices({ mints }))
  const usd = (mint: string, amount: number) => {
    const price = result.rows.find(([priced]) => priced === mint)?.[1]
    const decimals = tokenOf(mint)?.[1].decimals
    return price == null || decimals === undefined ? null : (price * amount) / 10 ** decimals
  }
  const expected = Number(quote.minAmountOut) / (1 - SLIPPAGE_BPS / 10_000) // the slippage allowed is not a loss yet
  return lossOf({ srcUsd: usd(mints[0], Number(quote.srcAmountIn)), dstUsd: usd(mints[1], expected) })
}

export async function POST(request: Request) {
  return answer(async () => {
    const body = await fields(request, [
      'quoteId',
      'userPubkey',
      'inputMint',
      'outputMint',
      'srcAmountIn',
      'minAmountOut',
    ])
    if (typeof body.quoteId !== 'string' || !/^[0-9a-f]{32}$/.test(body.quoteId)) {
      throw new Refusal(400, 'quoteId must be one from /api/quote')
    }
    const user = address(body.userPubkey, 'userPubkey')
    const quote = {
      inputMint: address(body.inputMint, 'inputMint'),
      outputMint: address(body.outputMint, 'outputMint'),
      srcAmountIn: baseUnits(body.srcAmountIn, 'srcAmountIn'),
      minAmountOut: baseUnits(body.minAmountOut, 'minAmountOut'),
    }
    limit(request, 'swap')
    // No price, no answer: the page has said so, and the visitor went on.
    const tooMuch = lossRefusal(await marketLoss(quote).catch(() => null))
    if (tooMuch) throw new Refusal(422, tooMuch)
    const ask = { quote_id: body.quoteId, user_pubkey: user }
    const { result, notice } = await quotes((carbium) => carbium.quote.swap(ask, { retry: false }))
    const { transaction } = result
    const wrong = swapRefusals(transaction, { user, quote })
    if (wrong.length)
      throw new Refusal(422, `The transaction is not the one asked for: ${wrong.join('; ')}.`, 'transaction')
    // The bytes show the amounts, not which token accounts are paid from and to. The wallet's balances in a simulation do.
    const why = await swapBalanceRefusals(secondRpc, transaction, { user, quote, maxLamportsSpent: MAX_EXTRA_LAMPORTS })
    if (why.some((reason) => reason.includes('fails in simulation'))) {
      console.error(`Simulation: ${why.join('; ')}`)
      const plain =
        'The swap failed when a second RPC tried it. Does this wallet hold the amount, the fees and the rent?'
      throw new Refusal(422, plain, 'simulation')
    }
    if (why.length) throw new Refusal(422, `The second RPC did not agree: ${why.join('; ')}.`, 'simulation')
    return { transaction, notice }
  })
}

// The pair, the amounts, and the checks a quote and its transaction must pass before the wallet sees them.
import { quoteRefusals, swapRefusals, type Quote as CarbiumQuote, type QuoteParams } from '@carbium/sdk'
import { formatUnits, percent } from '@/lib/amount'

export const TOKENS = {
  SOL: { mint: 'So11111111111111111111111111111111111111112', decimals: 9 },
  USDC: { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6 },
}
export type Side = keyof typeof TOKENS

export const SLIPPAGE_BPS = 50
export const QUOTE_LIFETIME_MS = 30_000
/** Share of its value a swap may lose before the app refuses to build it, on the page and in app/api/swap/route.ts. */
export const MAX_LOSS = 0.1
/** From here on the loss is shown in red. */
export const HIGH_LOSS = 0.03

export type Asked = Pick<QuoteParams, 'src_mint' | 'dst_mint' | 'slippage_bps'> & { amount_in: string }
export type Quote = Pick<
  CarbiumQuote,
  'quoteId' | 'inputMint' | 'outputMint' | 'srcAmountIn' | 'destAmountOut' | 'minAmountOut' | 'platformFee'
> & {
  /** The market value of both sides in USD. Null: there is no price for that side. */
  srcUsd: number | null
  dstUsd: number | null
  /** from and to: the mints a leg takes and pays out. percent: its share of what its hop takes. */
  route: { hop: number; percent: string; label: string; from: string; to: string }[]
}

/** Why this quote is not the one asked for: another pair, more input, or a lower minimum. */
export const refuseQuote = (quote: Quote, asked: Asked): string[] => quoteRefusals(quote, asked)

/**
 * Why this transaction must not be signed, read from its bytes. swapRefusals decodes them and gives a reason unless:
 *  1. your wallet is the only signer and pays the network fee;
 *  2. every instruction is a compute budget setting (the priority fee under a cap), an idempotent create of a token account
 *     for your wallet, or the one Carbium Router instruction, which comes last;
 *  3. the router instruction carries exactly the quote's input amount, a minimum output no lower than the quote's, and no
 *     integrator fee. The router's own fee is not checked: the minimum output bounds it.
 * These are numbers and shapes. The bytes do not show which token accounts, and so which mints, the router takes from and
 * pays to: app/api/swap/route.ts checks that with a simulation, and the wallet's own preview shows it again.
 * Source: https://github.com/carbium-sh/carbium-js/blob/sdk-v0.2.17/packages/sdk/src/swap-check.ts
 */
export const refuseTransaction = (transaction: string, user: string, quote: Quote, asked: Asked): string[] => [
  ...refuseQuote(quote, asked),
  ...swapRefusals(transaction, { user, quote }),
]

/** What the swap loses against the market, 0.57 for 57%, or null when a side has no price: unknown, not zero. */
export function lossOf({ srcUsd, dstUsd }: Pick<Quote, 'srcUsd' | 'dstUsd'>): number | null {
  if (!srcUsd || dstUsd == null) return null
  return Math.max(0, 1 - dstUsd / srcUsd)
}

export const lossRefusal = (loss: number | null) =>
  loss !== null && loss > MAX_LOSS
    ? `This swap would lose ${percent(loss)} of its value. Try a smaller amount.`
    : undefined

export const tokenOf = (mint: string) => Object.entries(TOKENS).find(([, token]) => token.mint === mint)

/** How much of the token received one of the token paid gives. */
export function rateOf({ inputMint, outputMint, srcAmountIn, destAmountOut }: Quote): number | undefined {
  const [paid, got] = [tokenOf(inputMint)?.[1], tokenOf(outputMint)?.[1]]
  if (!paid || !got) return
  return Number(destAmountOut) / 10 ** got.decimals / (Number(srcAmountIn) / 10 ** paid.decimals)
}

/** An amount with the name of the token its mint stands for, never the name of what the form shows now. */
export function formatToken(amount: string, mint: string): string {
  const token = tokenOf(mint)
  return token ? `${formatUnits(amount, token[1].decimals)} ${token[0]}` : `${amount} base units of ${mint}`
}

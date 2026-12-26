import { dollars, percent, write } from '@/lib/amount'
import { formatToken, HIGH_LOSS, lossOf, rateOf, SLIPPAGE_BPS, tokenOf, type Quote } from '@/lib/quote'

/** The terms of a quote. Every name and amount comes from the quote itself, not from what the form shows. */
export function QuoteDetails({ quote, rates, loading }: { quote?: Quote; rates: number[]; loading: boolean }) {
  const loss = quote ? lossOf(quote) : null
  const fee = quote?.platformFee
  const rows: [name: string, value: string | undefined, className?: string][] = [
    [
      quote ? `At least, slippage ${percent(SLIPPAGE_BPS / 10_000)}` : 'At least',
      quote && formatToken(quote.minAmountOut, quote.outputMint),
    ],
    ['Rate', quote && rateText(quote)],
    ['Price impact', quote && lossText(loss), loss !== null && loss >= HIGH_LOSS ? 'text-danger' : ''],
    [
      `Router fee${fee ? ` ${percent(fee.feeBps / 10_000)}` : ''}`,
      quote && (fee ? formatToken(fee.amount, fee.mint) : 'None'),
    ],
  ]
  return (
    <div>
      <dl className="divide-y text-sm">
        {rows.map(([name, value, className = '']) => (
          <div key={name} className="flex min-h-8 items-center justify-between gap-3 py-1">
            <dt className="text-muted">{name}</dt>
            <dd className={`text-right font-mono text-[0.8125rem] whitespace-nowrap tabular-nums ${className}`}>
              {value ?? (loading ? <Loading className="h-3.5 w-24" /> : '–')}
            </dd>
          </div>
        ))}
      </dl>
      <RateLine rates={rates} />
    </div>
  )
}

export const Loading = ({ className }: { className: string }) => (
  <span className={`inline-block bg-line align-middle motion-safe:animate-pulse ${className}`} />
)

function lossText(loss: number | null) {
  if (loss === null) return 'Not known'
  return loss > 0 && loss < 0.0001 ? `<${percent(0.0001)}` : percent(loss)
}

function rateText(quote: Quote): string | undefined {
  const rate = rateOf(quote)
  if (rate === undefined) return 'Not known'
  const [paid, got] = [tokenOf(quote.inputMint)?.[0], tokenOf(quote.outputMint)?.[0]]
  return `1 ${paid} = ${write(rate, { maximumSignificantDigits: 6 })} ${got}`
}

/** The rates of this visit, one point for each quote of the same amount. Nothing is drawn before the second. */
function RateLine({ rates }: { rates: number[] }) {
  const [low, high] = [Math.min(...rates), Math.max(...rates)]
  const x = (index: number) => 3 + (index / (rates.length - 1)) * 194
  const y = (rate: number) => (high === low ? 14 : 25 - ((rate - low) / (high - low)) * 22)
  return (
    <div className="mt-2 h-7" title={rates.length > 1 ? `The rate in your last ${rates.length} quotes` : undefined}>
      {rates.length > 1 && (
        <svg viewBox="0 0 200 28" preserveAspectRatio="none" className="size-full text-data-text" aria-hidden="true">
          <polyline
            points={rates.map((rate, index) => `${x(index)},${y(rate)}`).join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
    </div>
  )
}

export const worth = (usd: number | null | undefined) => (usd == null ? '' : `≈ ${dollars(usd)}`)

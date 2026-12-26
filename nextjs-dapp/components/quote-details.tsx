import { dollars, percent, write } from '@/lib/amount'
import { formatToken, HIGH_LOSS, lossOf, rateOf, SLIPPAGE_BPS, tokenOf, type Quote } from '@/lib/quote'

/** The terms of a quote. Every name and amount comes from the quote itself, not from what the form shows. */
export function QuoteDetails({ quote, rates, loading }: { quote?: Quote; rates: number[]; loading: boolean }) {
  const loss = quote ? lossOf(quote) : null
  const fee = quote?.platformFee
  // more: the end of the name that a narrow card leaves out.
  const rows: [name: string, value: string | undefined, className?: string, more?: string][] = [
    [
      'At least',
      quote && formatToken(quote.minAmountOut, quote.outputMint),
      '',
      quote && `, slippage ${percent(SLIPPAGE_BPS / 10_000)}`,
    ],
    ['Rate', quote && rateText(quote)],
    ['Price impact', quote && lossText(loss), loss !== null && loss >= HIGH_LOSS ? 'text-danger' : ''],
    [
      `Router fee${fee ? ` ${percent(fee.feeBps / 10_000)}` : ''}`,
      quote && (fee ? formatToken(fee.amount, fee.mint) : 'None'),
    ],
  ]
  return (
    <div className="flex h-full flex-col">
      <dl className="flex grow flex-col divide-y text-sm">
        {rows.map(([name, value, className = '', more]) => (
          <div key={name} className="flex min-h-8 grow items-center justify-between gap-3 py-1">
            <dt className="whitespace-nowrap text-muted">
              {name}
              <span className="@max-md:hidden">{more}</span>
            </dt>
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

/** The rates of this visit, one point per quote of the same amount. The scale spans 0.2% at least: small moves look small. */
function RateLine({ rates }: { rates: number[] }) {
  const [low, high] = [Math.min(...rates), Math.max(...rates)]
  const middle = (low + high) / 2
  const span = Math.max(high - low, middle * 0.002)
  const x = (index: number) => 2 + (index / (rates.length - 1)) * 196
  const y = (rate: number) => 20 - ((rate - middle) / span) * 34
  return (
    <div className="flex items-center gap-4 border-t pt-2">
      <p className="text-sm whitespace-nowrap text-muted">Rate, last quotes</p>
      <svg viewBox="0 0 200 40" preserveAspectRatio="none" className="h-10 min-w-0 grow" aria-hidden="true">
        <path d="M0 20H200" stroke="var(--line)" vectorEffect="non-scaling-stroke" />
        {rates.length > 1 && (
          <polyline
            points={rates.map((rate, index) => `${x(index)},${y(rate)}`).join(' ')}
            fill="none"
            stroke="var(--data-text)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
    </div>
  )
}

export const worth = (usd: number | null | undefined) => (usd == null ? '' : `≈ ${dollars(usd)}`)

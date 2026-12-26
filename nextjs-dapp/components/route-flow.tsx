import { formatToken, tokenOf, type Quote } from '@/lib/quote'
import { venueName } from '@/lib/venues'
import { shorten } from '@/lib/wallet'
import { TokenLogo } from './token-logo'

const share = (percent: string) => (Number(percent) < 1 ? '<1%' : `${Math.round(Number(percent))}%`)

/** The way of the money: one row per hop, from a token to the next one, and one line per venue that takes a share of it. */
export function RouteFlow({ quote }: { quote: Quote }) {
  const hops = [...new Set(quote.route.map(({ hop }) => hop))].sort((a, b) => a - b)
  const legsOf = (hop: number) => quote.route.filter((leg) => leg.hop === hop)
  return (
    <ol key={quote.quoteId} className="flex flex-col gap-4">
      {hops.map((hop, index) => {
        const legs = legsOf(hop)
        const from = index ? legsOf(hops[index - 1])[0].to : quote.inputMint
        return (
          <li key={hop} className="flex items-stretch">
            <Token mint={from} />
            <ul
              className={`flex min-w-0 grow flex-col justify-center gap-2 ${legs.length > 1 ? 'border-x border-quote/60' : ''}`}
            >
              {legs.map((leg, order) => (
                <li key={order} className="flex min-w-0 items-center">
                  <Line order={order} />
                  <span translate="no" className="min-w-0 border bg-inset px-2.5 py-1.5 text-center text-sm">
                    <span className="font-medium">{venueName(leg.label)}</span>{' '}
                    <span className="font-mono text-xs text-quote-text">{share(leg.percent)}</span>
                  </span>
                  <Line order={order + 1} />
                </li>
              ))}
            </ul>
            <Token mint={legs[0].to} />
          </li>
        )
      })}
    </ol>
  )
}

const Line = ({ order }: { order: number }) => (
  <span aria-hidden="true" className="relative h-px min-w-3 flex-1 bg-quote/60">
    <span className="cell absolute inset-0" style={{ animationDelay: `${order * 90}ms` }}>
      <span className="absolute top-1/2 left-1/2 size-1.5 -translate-1/2 bg-quote" />
    </span>
  </span>
)

function Token({ mint }: { mint: string }) {
  const name = tokenOf(mint)?.[0] ?? shorten(mint)
  return (
    <span translate="no" className="flex shrink-0 flex-col items-center justify-center gap-1 px-1 font-mono text-xs">
      <TokenLogo key={mint} mint={mint} symbol={name} size={26} />
      {name}
    </span>
  )
}

/** The part of the amount that fills, when it is not all of it. */
export const partly = ({ srcAmountIn, inputMint }: Quote, asked: string) =>
  srcAmountIn === asked
    ? undefined
    : `Only ${formatToken(srcAmountIn, inputMint)} of the ${formatToken(asked, inputMint)} you asked for can fill.`

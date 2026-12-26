import { useState } from 'react'
import type { Portfolio } from '@/app/api/portfolio/route'
import { dollars, shortUnits, write } from '@/lib/amount'
import { TOKENS } from '@/lib/quote'
import { shorten } from '@/lib/wallet'
import { TokenLogo } from './token-logo'

const ROWS = 50 // shown at first, and added by each press of the button below the list

const solOf = ({ lamports, solUsd }: Portfolio) =>
  lamports == null || solUsd == null ? null : (lamports / 1e9) * solUsd

/** The value of all that has a price, or null when nothing has. */
export function totalOf(portfolio: Portfolio): number | null {
  const values = [solOf(portfolio), ...portfolio.tokens.map(({ usd }) => usd)].filter((value) => value != null)
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null
}

export function HoldingsList({ portfolio }: { portfolio: Portfolio }) {
  const { lamports, tokens, others, cut, unpriced, usdProblem } = portfolio
  const [shown, setShown] = useState(ROWS)
  const sol = {
    mint: TOKENS.SOL.mint,
    symbol: 'SOL',
    detail: 'Solana',
    amount: lamports == null ? 'Not available' : shortUnits(lamports, TOKENS.SOL.decimals),
    usd: solOf(portfolio),
  }
  const rows = [
    sol,
    ...tokens.map((token) => ({
      ...token,
      detail: shorten(token.mint), // anyone can name a token SOL: the mint tells them apart
      amount: shortUnits(token.balance, token.decimals),
    })),
  ].sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1))
  const most = rows[0].usd || 1
  const hidden = rows.length - shown
  const notes = [
    others > 0 && `Plus ${write(others)} ${others === 1 ? 'NFT or other asset' : 'NFTs or other assets'}.`,
    cut && 'This wallet holds more than one page: only its first 1,000 assets are read.',
    unpriced > 0 && `${write(unpriced)} tokens were not priced and are not in the total.`,
  ].filter((note) => note !== false)
  return (
    <>
      {usdProblem && <p className="mt-3 text-sm text-danger">{usdProblem}</p>}
      {/* A scrolling region must take the keyboard, so it is focusable and named. */}
      <div className="whole-rows">
        <div role="region" aria-label="Tokens held" tabIndex={0} className="snap-y overflow-y-auto">
          <ul className="divide-y">
            {rows.slice(0, shown).map((row) => (
              <Row key={row.mint} {...row} share={(row.usd ?? 0) / most} />
            ))}
          </ul>
          {hidden > 0 && (
            <button type="button" onClick={() => setShown(shown + ROWS)} className="button my-2 w-full">
              Show {Math.min(hidden, ROWS)} more of {write(hidden)}
            </button>
          )}
        </div>
      </div>
      {notes.length > 0 && <p className="label mt-3">{notes.join(' ')}</p>}
    </>
  )
}

type RowProps = { mint: string; symbol: string; detail: string; amount: string; usd: number | null; share: number }

function Row({ mint, symbol, detail, amount, usd, share }: RowProps) {
  return (
    <li className="flex h-(--row) snap-start items-center gap-3">
      <TokenLogo mint={mint} symbol={symbol} size={32} />
      <span translate="no" className="w-20 min-w-0 @max-md:grow">
        <span className="block truncate font-medium" title={symbol}>
          {symbol}
        </span>
        <span className="block font-mono text-xs whitespace-nowrap text-muted">{detail}</span>
      </span>
      <span aria-hidden="true" className="h-2.5 grow bg-line @max-md:hidden">
        <span className="block h-full bg-brand" style={{ width: `${share * 100}%` }} />
      </span>
      <span className="w-30 shrink-0 text-right font-mono whitespace-nowrap tabular-nums">
        <span className="block text-sm font-medium">{usd == null ? 'No price' : dollars(usd)}</span>
        <span className="block text-xs text-muted">{amount}</span>
        {/* On a narrow card the bar lies under the amount. */}
        <span aria-hidden="true" className="mt-1 block h-1 bg-line @md:hidden">
          <span className="block h-full bg-brand" style={{ width: `${share * 100}%` }} />
        </span>
      </span>
    </li>
  )
}

/** While the holdings load: the shape of the list to come. */
export const Rows = () => (
  <div aria-hidden="true" className="whole-rows divide-y overflow-hidden">
    {[70, 48, 30, 18].map((width) => (
      <div key={width} className="flex h-(--row) items-center gap-3">
        <div className="size-8 rounded-full bg-line motion-safe:animate-pulse" />
        <div className="h-4 w-20 bg-line motion-safe:animate-pulse" />
        <div className="grow">
          <div className="h-2.5 bg-line motion-safe:animate-pulse" style={{ width: `${width}%` }} />
        </div>
      </div>
    ))}
  </div>
)

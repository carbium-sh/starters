'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react'
import type { Portfolio } from '@/app/api/portfolio/route'
import { api, HOW_TO_SET, messageOf } from '@/lib/api'
import { formatUnits, TOKENS } from '@/lib/quote'
import { client, shorten, useWalletReady } from '@/lib/wallet'
import { TokenLogo } from './token-logo'

const ROWS = 50 // shown at first, and added by each press of the button below the list

const dollars = (value: number | null) => {
  if (value == null) return 'No price'
  if (value > 0 && value < 0.01) return '<$0.01'
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

const button =
  'min-h-11 cursor-pointer rounded-lg border border-border bg-card px-3 text-sm font-medium whitespace-nowrap transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50'

export function HoldingsCard({ hasKey }: { hasKey: boolean }) {
  const ready = useWalletReady()
  const wallet = useConnectedWallet(client)
  const owner = ready ? wallet?.account.address : undefined

  if (hasKey && owner) return <Holdings key={owner} owner={owner} />
  return (
    <Card>
      <Empty>
        {hasKey ? (
          'Connect a wallet to see its SOL and tokens, with their value in USD.'
        ) : (
          <>
            Holdings need a free service key from{' '}
            <a
              href="https://carbium.sh"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline"
            >
              carbium.sh
            </a>{' '}
            in <code className="font-mono text-[0.9em] text-foreground">CARBIUM_KEY</code>. {HOW_TO_SET}
          </>
        )}
      </Empty>
    </Card>
  )
}

function Card({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <section
      aria-labelledby="holdings-title"
      className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6"
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id="holdings-title" className="font-semibold">
          Holdings
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => (
  <div className="mt-2 flex grow flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border px-6 py-10 text-center">
    <svg
      width="32"
      height="32"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-muted"
      aria-hidden="true"
    >
      <path d="M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v3" />
      <path d="M3 6v12a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-3" />
      <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
    </svg>
    <p className="max-w-xs text-sm leading-relaxed text-pretty text-muted">{children}</p>
  </div>
)

// Mounted once per address, so one wallet's answer can never show under another. It reads when it mounts and when the
// visitor presses Reload, never on a timer.
function Holdings({ owner }: { owner: string }) {
  const [reads, setReads] = useState(0)
  const [result, setResult] = useState<{ read: number; portfolio?: Portfolio; error?: string }>()

  useEffect(() => {
    const abort = new AbortController()
    api<Portfolio>(`/api/portfolio?owner=${owner}`, { signal: abort.signal }).then(
      (portfolio) => !abort.signal.aborted && setResult({ read: reads, portfolio }),
      (error) => !abort.signal.aborted && setResult({ read: reads, error: messageOf(error) }),
    )
    return () => abort.abort()
  }, [owner, reads])

  const loading = result?.read !== reads
  return (
    <Card
      action={
        <button type="button" disabled={loading} onClick={() => setReads(reads + 1)} className={button}>
          Reload
        </button>
      }
    >
      <div className="mt-2" aria-live="polite" aria-busy={loading}>
        {loading ? (
          <Rows />
        ) : result?.portfolio ? (
          <HoldingsList portfolio={result.portfolio} />
        ) : (
          <p className="text-sm leading-relaxed [overflow-wrap:anywhere] text-destructive">{result?.error}</p>
        )}
      </div>
    </Card>
  )
}

/** While the holdings load: the shape of the list to come. */
const Rows = () => (
  <div>
    <span className="sr-only">Loading holdings…</span>
    <div className="my-1 h-8 w-36 rounded bg-border motion-safe:animate-pulse" />
    {[0, 1, 2, 3].map((row) => (
      <div key={row} className="flex h-15 items-center gap-3">
        <div className="size-8 rounded-full bg-border motion-safe:animate-pulse" />
        <div className="h-4 w-24 rounded bg-border motion-safe:animate-pulse" />
        <div className="ml-auto h-4 w-16 rounded bg-border motion-safe:animate-pulse" />
      </div>
    ))}
  </div>
)

function HoldingsList({ portfolio }: { portfolio: Portfolio }) {
  const { lamports, solUsd, tokens, others, cut, unpriced } = portfolio
  const [shown, setShown] = useState(ROWS)
  const sol = lamports == null || solUsd == null ? null : (lamports / 1e9) * solUsd
  const values = [sol, ...tokens.map((token) => token.usd)].filter((value) => value != null)
  const total = values.length ? values.reduce((sum, value) => sum + value, 0) : null
  const hidden = tokens.length - shown
  const notes = [
    others > 0 && `Plus ${others.toLocaleString('en-US')} NFTs or other assets.`,
    cut && 'This wallet holds more than one page: only its first 1,000 assets are read.',
    unpriced > 0 && `${unpriced.toLocaleString('en-US')} tokens were not priced and are not in the total.`,
  ].filter((note) => note !== false)
  return (
    <>
      <p className="text-3xl font-semibold tracking-tight tabular-nums">{dollars(total)}</p>
      {/* A scrolling region must take the keyboard, so it is focusable and named. */}
      <div role="region" aria-label="Tokens held" tabIndex={0} className="mt-2 max-h-96 overflow-y-auto">
        <ul className="divide-y divide-border text-sm">
          <Row
            mint={TOKENS.SOL.mint}
            symbol="SOL"
            detail="Solana"
            amount={lamports == null ? 'Not available' : formatUnits(lamports, 9)}
            usd={sol}
          />
          {tokens.slice(0, shown).map((token) => (
            <Row
              key={token.mint}
              mint={token.mint}
              symbol={token.symbol}
              detail={shorten(token.mint)} // anyone can name a token SOL: the mint tells them apart
              amount={formatUnits(token.balance, token.decimals)}
              usd={token.usd}
            />
          ))}
        </ul>
        {hidden > 0 && (
          <button type="button" onClick={() => setShown(shown + ROWS)} className={`my-2 w-full ${button}`}>
            Show {Math.min(hidden, ROWS)} more of {hidden.toLocaleString('en-US')}
          </button>
        )}
      </div>
      {notes.map((note) => (
        <p key={note} className="mt-2 text-xs text-muted">
          {note}
        </p>
      ))}
    </>
  )
}

function Row(row: { mint: string; symbol: string; detail: string; amount: string; usd: number | null }) {
  return (
    <li className="flex min-h-15 items-center gap-3 py-2 pr-3">
      <TokenLogo mint={row.mint} size={32} />
      <span className="min-w-0 grow">
        <span translate="no" className="block truncate font-medium">
          {row.symbol}
        </span>
        <span translate="no" className="block text-xs whitespace-nowrap text-muted">
          {row.detail}
        </span>
      </span>
      <span className="shrink-0 text-right whitespace-nowrap tabular-nums">
        <span className="block font-medium">{dollars(row.usd)}</span>
        <span className="block text-xs text-muted">{row.amount}</span>
      </span>
    </li>
  )
}

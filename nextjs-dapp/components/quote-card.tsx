'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  getBase58Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  signAndSendTransactionWithSigners,
} from '@solana/kit'
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react'
import { api, messageOf } from '@/lib/api'
import {
  formatToken,
  formatUnits,
  fromBaseUnits,
  QUOTE_LIFETIME_MS,
  refuseQuote,
  refuseTransaction,
  SLIPPAGE_BPS,
  toBaseUnits,
  TOKENS,
  type Asked,
  type Quote,
  type Side,
} from '@/lib/quote'
import { client, explorerUrl, useWalletReady } from '@/lib/wallet'
import { TokenLogo } from './token-logo'
import { primaryButton, WalletButton } from './wallet-button'

type Held = { quote: Quote; asked: Asked; expiresAt: number }

const FIRST = { from: 'SOL', amount: '0.01' } as const
const other = (side: Side): Side => (side === 'SOL' ? 'USDC' : 'SOL')

/** One quote, held to what was asked for. */
async function askQuote(from: Side, amount: string): Promise<Held> {
  const asked: Asked = {
    src_mint: TOKENS[from].mint,
    dst_mint: TOKENS[other(from)].mint,
    amount_in: toBaseUnits(amount, TOKENS[from].decimals),
    slippage_bps: SLIPPAGE_BPS,
  }
  const expiresAt = Date.now() + QUOTE_LIFETIME_MS
  const quote = await api<Quote>('/api/quote', {
    body: { inputMint: asked.src_mint, outputMint: asked.dst_mint, amount: asked.amount_in },
  })
  const why = refuseQuote(quote, asked)
  if (why.length) throw new Error(`Quote refused: ${why.join('; ')}.`)
  return { quote, asked, expiresAt }
}

export function QuoteCard() {
  const ready = useWalletReady()
  const wallet = useConnectedWallet(client)
  const connected = ready ? wallet : null

  const [from, setFrom] = useState<Side>(FIRST.from)
  const [amount, setAmount] = useState<string>(FIRST.amount)
  const [held, setHeld] = useState<Held>()
  const [expired, setExpired] = useState(false)
  const [busy, setBusy] = useState<'quote' | 'wallet' | undefined>('quote') // the first quote is asked for on load
  const [problem, setProblem] = useState<string>()
  const [error, setError] = useState<string>()
  const [signature, setSignature] = useState<string>()
  // Raised by every new quote and every changed input: an answer to an older number is dropped.
  const turn = useRef(0)
  const input = useRef<HTMLInputElement>(null)

  const to = other(from)

  // The page opens with one live quote, wallet or not.
  useEffect(() => {
    let mounted = true
    const current = () => mounted && turn.current === 0
    askQuote(FIRST.from, FIRST.amount)
      .then(
        (first) => current() && setHeld(first),
        (cause) => current() && setError(messageOf(cause)),
      )
      .finally(() => current() && setBusy(undefined))
    return () => {
      mounted = false
    }
  }, [])

  // One timeout per quote, to turn the button off. Nothing is asked again on its own.
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setExpired(true), held.expiresAt - Date.now())
    return () => clearTimeout(timer)
  }, [held])

  function clear() {
    turn.current += 1
    setHeld(undefined)
    setExpired(false)
    setBusy(undefined)
    setProblem(undefined)
    setError(undefined)
    setSignature(undefined)
  }

  async function getQuote(side: Side, value: string) {
    clear()
    try {
      toBaseUnits(value, TOKENS[side].decimals)
    } catch (cause) {
      setProblem(messageOf(cause))
      return input.current?.focus()
    }
    const mine = turn.current
    setBusy('quote')
    try {
      const next = await askQuote(side, value)
      if (mine === turn.current) setHeld(next)
    } catch (cause) {
      if (mine === turn.current) setError(messageOf(cause))
    } finally {
      if (mine === turn.current) setBusy(undefined)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!busy) void getQuote(from, amount)
  }

  // The other way round starts from what you would have received.
  function turnAround() {
    const next = held ? fromBaseUnits(held.quote.destAmountOut, TOKENS[to].decimals) : amount
    setFrom(to)
    setAmount(next)
    void getQuote(to, next)
  }

  // One click, one unsigned transaction. The wallet shows it, then signs and sends it itself.
  async function reviewInWallet() {
    if (!held || !connected?.signer || busy) return
    if (Date.now() >= held.expiresAt) return setExpired(true)
    const { quote, asked } = held
    const user = connected.account.address
    setBusy('wallet')
    setError(undefined)
    try {
      const { transaction } = await api<{ transaction: string }>('/api/swap', {
        body: {
          quoteId: quote.quoteId,
          userPubkey: user,
          inputMint: quote.inputMint,
          outputMint: quote.outputMint,
          srcAmountIn: quote.srcAmountIn,
          minAmountOut: quote.minAmountOut,
        },
      })
      const why = refuseTransaction(transaction, user, quote, asked)
      if (why.length) throw new Error(`Not passed to the wallet: ${why.join('; ')}.`)
      if (Date.now() >= held.expiresAt) return setExpired(true) // it ran out while the transaction was built
      const decoded = getTransactionDecoder().decode(getBase64Encoder().encode(transaction))
      const sent = await signAndSendTransactionWithSigners([connected.signer], decoded)
      setHeld(undefined)
      setSignature(getBase58Decoder().decode(sent))
    } catch (cause) {
      setError(messageOf(cause))
    } finally {
      setBusy(undefined)
    }
  }

  const loading = busy === 'quote'
  const sending = busy === 'wallet'
  const stale = expired && !sending
  const fresh = held && !stale

  return (
    <section
      aria-labelledby="swap-title"
      className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6"
    >
      <form noValidate onSubmit={submit}>
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 id="swap-title" className="font-semibold">
            Swap
          </h2>
          {/* Enter in the amount presses this one. */}
          <button type="submit" disabled={busy !== undefined} className={quietButton}>
            <svg {...icon} className={loading ? 'motion-safe:animate-spin' : undefined}>
              <path d="M21 12a9 9 0 1 1-2.6-6.4L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            New quote
          </button>
        </div>

        <div className="mt-2 rounded-xl border border-border bg-background px-4 py-3 focus-within:border-primary">
          <label htmlFor="amount" className="block text-xs font-medium text-muted">
            You pay
          </label>
          <div className="flex items-center gap-3">
            <input
              ref={input}
              id="amount"
              name="amount"
              value={amount}
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              disabled={sending}
              aria-invalid={problem !== undefined}
              aria-describedby={problem ? 'amount-problem' : undefined}
              onChange={(event) => {
                setAmount(event.target.value)
                clear()
              }}
              className="h-11 w-full min-w-0 bg-transparent text-2xl font-semibold tabular-nums outline-none disabled:opacity-50"
            />
            <TokenName side={from} />
          </div>
          {problem && (
            <p id="amount-problem" className="pb-1 text-sm text-destructive">
              {problem}
            </p>
          )}
        </div>

        <div className="relative z-10 -my-3 flex justify-center">
          <button
            type="button"
            disabled={sending}
            aria-label={`Swap ${to} to ${from} instead`}
            onClick={turnAround}
            className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-card shadow-sm transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg {...icon}>
              <path d="M7 4v16m0 0-3-3m3 3 3-3" />
              <path d="M17 20V4m0 0-3 3m3-3 3 3" />
            </svg>
          </button>
        </div>

        <div className="rounded-xl border border-border bg-cream px-4 py-3" aria-live="polite" aria-busy={loading}>
          <p className="text-xs font-medium text-muted">You receive about</p>
          <div className="flex h-11 items-center gap-3">
            <p className={`w-full min-w-0 truncate text-2xl font-semibold tabular-nums ${stale ? 'opacity-50' : ''}`}>
              {held ? (
                formatUnits(held.quote.destAmountOut, TOKENS[to].decimals)
              ) : loading ? (
                <Loading className="h-7 w-32" />
              ) : (
                <span className="text-muted">0</span>
              )}
            </p>
            <TokenName side={to} />
          </div>
        </div>

        <QuoteDetails held={held} loading={loading} stale={stale} />

        {error && (
          <p role="alert" className="mt-4 text-sm leading-relaxed [overflow-wrap:anywhere] text-destructive">
            {error}
          </p>
        )}
        {signature && (
          <p role="status" className="mt-4 text-sm leading-relaxed">
            Your wallet sent the transaction.{' '}
            <a
              href={explorerUrl(`/tx/${signature}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium underline"
            >
              See on the explorer whether it landed
            </a>
          </p>
        )}

        <div className="mt-4">
          {!fresh ? (
            <button type="submit" disabled={busy !== undefined} className={`w-full ${primaryButton}`}>
              {loading ? 'Getting a quote…' : stale ? 'Quote expired. Get a new one' : 'Get a quote'}
            </button>
          ) : !connected ? (
            <WalletButton wide />
          ) : (
            <button
              type="button"
              disabled={sending || !connected.signer}
              onClick={reviewInWallet}
              className={`w-full ${primaryButton}`}
            >
              {sending
                ? 'Checking, then your wallet opens…'
                : connected.signer
                  ? 'Review in my wallet'
                  : 'Read-only account'}
            </button>
          )}
        </div>
      </form>
    </section>
  )
}

const icon = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const

const Loading = ({ className }: { className: string }) => (
  <span className={`inline-block rounded bg-border align-middle motion-safe:animate-pulse ${className}`} />
)

function TokenName({ side }: { side: Side }) {
  return (
    <span translate="no" className="flex shrink-0 items-center gap-2 font-semibold">
      <TokenLogo mint={TOKENS[side].mint} size={24} />
      {side}
    </span>
  )
}

// Every name and amount comes from the quote itself, not from what the form shows.
function QuoteDetails({ held, loading, stale }: { held?: Held; loading: boolean; stale: boolean }) {
  if (!held && !loading) return null
  const { quote, asked } = held ?? {}
  const rows: [name: string, value: string | undefined][] = [
    ['At least', quote && formatToken(quote.minAmountOut, quote.outputMint)],
    ['Rate', quote && rate(quote)],
  ]
  if (!quote || quote.platformFee) {
    const fee = quote?.platformFee
    rows.push([`Router fee${fee ? ` (${fee.feeBps / 100}%)` : ''}`, fee && formatToken(fee.amount, fee.mint)])
  }
  return (
    <div className={`mt-4 text-sm ${stale ? 'opacity-50' : ''}`}>
      {quote && asked && quote.srcAmountIn !== asked.amount_in && (
        <p className="mb-2 text-destructive">
          Only {formatToken(quote.srcAmountIn, quote.inputMint)} of the {formatToken(asked.amount_in, quote.inputMint)}{' '}
          you asked for can fill.
        </p>
      )}
      <dl className="space-y-2">
        {rows.map(([name, value]) => (
          <div key={name} className="flex flex-wrap justify-between gap-x-4">
            <dt className="text-muted">{name}</dt>
            <dd className="text-right font-medium whitespace-nowrap tabular-nums">
              {value ?? <Loading className="h-4 w-28" />}
            </dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-3 text-muted">Route</h3>
      <ul className="mt-1.5 max-h-28 space-y-1.5 overflow-y-auto">
        {(quote?.route ?? [undefined]).map((leg, index) => (
          <li
            key={index}
            translate="no"
            className="flex h-9 items-center justify-between gap-3 rounded-lg bg-cream px-3 font-mono text-xs"
          >
            {leg ? (
              <>
                <span className="min-w-0 truncate">
                  {leg.hop + 1}. {leg.label}
                </span>
                <span className="tabular-nums">{leg.percent}%</span>
              </>
            ) : (
              <Loading className="h-4 w-24" />
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function rate({ inputMint, outputMint, srcAmountIn, destAmountOut }: Quote): string | undefined {
  const [paid, received] = [inputMint, outputMint].map((mint) =>
    Object.entries(TOKENS).find(([, token]) => token.mint === mint),
  )
  if (!paid || !received) return
  const price = Number(destAmountOut) / 10 ** received[1].decimals / (Number(srcAmountIn) / 10 ** paid[1].decimals)
  return `1 ${paid[0]} = ${price.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${received[0]}`
}

const quietButton =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium whitespace-nowrap transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50'

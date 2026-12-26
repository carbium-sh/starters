'use client'

import { useId, useRef, type FormEvent, type ReactNode } from 'react'
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react'
import { HIGH_LOSS, lossOf, lossRefusal, TOKENS, type Side } from '@/lib/quote'
import { received, useLiveQuote } from '@/lib/use-live-quote'
import { useReview } from '@/lib/use-review'
import { client, explorerUrl, useWalletReady } from '@/lib/wallet'
import { QuoteDetails, Loading, worth } from './quote-details'
import { QuoteDial } from './quote-dial'
import { ReviewSteps } from './review-steps'
import { partly, RouteFlow } from './route-flow'
import { TokenLogo } from './token-logo'
import { WalletButton } from './wallet-button'

const STATUS = {
  loading: 'Getting a quote…',
  live: 'Live, renews itself',
  expired: 'Expired',
  paused: 'Paused after five quiet minutes',
  failed: 'No quote',
  empty: 'Enter an amount',
}

export function QuoteCard() {
  const ready = useWalletReady()
  const wallet = useConnectedWallet(client)
  const connected = ready ? wallet : null
  const { review, start, clear } = useReview()
  const reviewing = review?.running ?? false
  const live = useLiveQuote(reviewing)
  const { status, held, from, to, amount } = live
  const quote = held?.quote
  const dim = status === 'live' || reviewing ? '' : 'opacity-45'
  const tooMuch = quote && lossRefusal(lossOf(quote))
  // Something to review: a quote for a right amount, at a loss below the limit, with the network there to build it.
  const usable = quote !== undefined && !tooMuch && live.online
  const input = useRef<HTMLInputElement>(null)
  const stopped = status === 'paused' || status === 'failed'

  function submit(event: FormEvent) {
    event.preventDefault()
    if (reviewing) return
    clear()
    live.renew()
  }

  // The one button of a connected wallet: it reviews a live quote and renews one that has stopped.
  async function press() {
    if (!live.online) return
    if (stopped) {
      clear()
      live.renew()
    } else if (status === 'live' && held && connected && usable) {
      if (await start(held, connected)) live.renew(true) // that quote is used: the next one stands ready
    }
  }

  return (
    <section
      aria-labelledby="quote-title"
      className="panel @container flex flex-col p-4 [--mark:var(--color-quote)] sm:p-6"
    >
      <form noValidate onSubmit={submit} className="flex grow flex-col">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 id="quote-title" className="font-display text-2xl font-semibold">
              Quote
            </h2>
            <p className="label mt-1">{STATUS[status]}</p>
          </div>
          <QuoteDial
            expiresAt={status === 'live' ? held?.expiresAt : undefined}
            // With a wallet connected the main button renews. Without one it opens the wallets, so the dial does.
            onRenew={
              stopped && !connected
                ? () => {
                    live.renew()
                    input.current?.focus() // the arrow is gone once a quote loads
                  }
                : undefined
            }
          />
        </div>

        <Field
          label="You pay"
          side={from}
          note={quote && status !== 'empty' ? worth(quote.srcUsd) : ''}
          problem={live.problem}
        >
          {(id, described) => (
            <div className="fit h-12 min-w-0 grow" style={{ ['--n' as string]: Math.max(amount.length, 4) }}>
              <input
                ref={input}
                id={id}
                name="amount"
                value={amount}
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                readOnly={reviewing}
                aria-invalid={live.problem !== undefined}
                aria-describedby={described}
                onChange={(event) => {
                  clear()
                  live.type(event.target.value)
                }}
                className="size-full bg-transparent text-right font-mono font-semibold tabular-nums outline-none"
              />
            </div>
          )}
        </Field>

        <div className="relative z-10 -my-[1.4375rem] flex w-11 @max-md:ml-3 @md:mx-auto">
          <button
            type="button"
            disabled={reviewing}
            aria-label={`Swap ${to} to ${from} instead`}
            onClick={() => {
              clear()
              live.turnAround()
            }}
            className="button size-11 rounded-full px-0"
          >
            <svg
              viewBox="0 0 24 24"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3" />
            </svg>
          </button>
        </div>

        <Field label="You receive" side={to} note={quote ? worth(quote.dstUsd) : ''} gold>
          {(id) => (
            <div
              className="fit h-12 min-w-0 grow"
              style={{ ['--n' as string]: Math.max(held ? received(held).length : 0, 4) }}
            >
              <output
                aria-live="off" // renewals are not read out: the line below says what a visitor asked for
                id={id}
                className={`flex h-full items-center justify-end font-mono font-semibold whitespace-nowrap text-quote-text tabular-nums transition-opacity ${dim}`}
              >
                {held ? received(held) : status === 'loading' ? <Loading className="h-7 w-28" /> : '–'}
              </output>
            </div>
          )}
        </Field>
        <p role="status" className="sr-only">
          {live.said}
        </p>

        <div className="mt-5 grid grow gap-x-8 gap-y-5 @xl:grid-cols-2">
          <div className={`transition-opacity ${dim}`}>
            <QuoteDetails quote={quote} rates={live.rates} loading={status === 'loading'} />
          </div>
          <div className="flex min-h-40 flex-col">
            <h3 className="label mb-3">{review ? 'Checks before your wallet opens' : 'Route'}</h3>
            {review ? (
              <ReviewSteps review={review} />
            ) : (
              // On a wide page a long split scrolls, so it takes the keyboard. The ring is out here, where no mask fades it.
              <div
                className={`flex min-h-0 grow flex-col transition-opacity has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-text ${dim}`}
              >
                <div
                  role="region"
                  aria-label="Route"
                  tabIndex={0}
                  className="fade-cut flex grow flex-col outline-none lg:basis-32 lg:overflow-y-auto"
                >
                  {quote && <RouteFlow quote={quote} />}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="my-4 flex min-h-11 items-center text-sm leading-relaxed">
          <Message live={live} review={review} tooMuch={tooMuch} />
        </div>

        {connected ? (
          <button
            type="button"
            id="review"
            // Not disabled: the focus stays here while a quote loads.
            aria-disabled={
              !live.online || (!stopped && (status !== 'live' || reviewing || !usable || !connected.signer))
            }
            onClick={press}
            className="button button-go corner"
          >
            {stopped
              ? 'Get a new quote'
              : reviewing
                ? 'Checking…'
                : connected.signer
                  ? 'Review in wallet'
                  : 'This account is read only'}
          </button>
        ) : (
          <WalletButton main off={!usable} />
        )}
      </form>
    </section>
  )
}

/** One line for whatever matters most now, in a place that is always there: the card does not jump. */
function Message(props: {
  live: ReturnType<typeof useLiveQuote>
  review: ReturnType<typeof useReview>['review']
  tooMuch?: string
}) {
  const { live, review, tooMuch } = props
  if (review?.signature) {
    return (
      <p role="status">
        Your wallet sent the transaction.{' '}
        <a
          href={explorerUrl(`/tx/${review.signature}`)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium underline underline-offset-4"
        >
          See on the explorer whether it landed
        </a>
      </p>
    )
  }
  const refusal = review?.why ?? live.error ?? tooMuch
  if (refusal) {
    return (
      <p role="alert" className="wrap-anywhere text-danger">
        {refusal}
      </p>
    )
  }
  const quote = live.held?.quote
  const less = live.held && partly(live.held.quote, live.held.asked.amount_in)
  if (less) return <p className="text-danger">{less}</p>
  const loss = quote ? lossOf(quote) : 0
  if (loss === null) return <p>The price could not be compared.</p>
  if (loss >= HIGH_LOSS) {
    return <p className="text-danger">A smaller amount would lose less.</p>
  }
  return <p className="text-muted">Your wallet asks before anything moves.</p>
}

function Field(props: {
  label: string
  side: Side
  note: string
  problem?: string
  gold?: boolean
  children: (id: string, described: string | undefined) => ReactNode
}) {
  const { label, side, note, problem, gold } = props
  const id = useId()
  return (
    <div
      className={`mt-3 border bg-inset px-4 py-3 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-brand-text ${gold ? 'border-b-2 border-b-quote' : ''}`}
    >
      <div className="flex flex-col gap-x-4 @md:flex-row @md:items-center">
        {/* On a phone the second label stands beside the round button. */}
        <label htmlFor={id} className={`shrink-0 whitespace-nowrap text-muted ${gold ? '@max-md:pl-12' : ''}`}>
          {label}
        </label>
        <div className="flex min-w-0 grow items-center gap-3">
          {props.children(id, problem ? `${id}-problem` : undefined)}
          <span translate="no" className="flex shrink-0 items-center gap-2 text-lg font-semibold">
            <TokenLogo key={side} mint={TOKENS[side].mint} symbol={side} size={24} />
            {side}
          </span>
        </div>
      </div>
      <p
        id={`${id}-problem`}
        className={`min-h-4 text-right text-xs whitespace-nowrap ${problem ? 'text-danger' : 'font-mono tracking-wide text-muted'}`}
      >
        {problem ?? note}
      </p>
    </div>
  )
}

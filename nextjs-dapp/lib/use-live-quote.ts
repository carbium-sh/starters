'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { formatUnits, fromBaseUnits, toBaseUnits } from '@/lib/amount'
import { api, messageOf } from '@/lib/api'
import {
  formatToken,
  QUOTE_LIFETIME_MS,
  rateOf,
  refuseQuote,
  SLIPPAGE_BPS,
  TOKENS,
  type Asked,
  type Quote,
  type Side,
} from '@/lib/quote'

const PAUSE_MS = 400 // typing has stopped
const IDLE_MS = 5 * 60_000 // nobody has touched the page for this long: the quote stops renewing itself

export type Held = { quote: Quote; asked: Asked; expiresAt: number }
type State = {
  /** paused: the page renews no more until it is asked to. empty: there is no amount to quote. */
  status: 'loading' | 'live' | 'expired' | 'paused' | 'failed' | 'empty'
  held?: Held
  error?: string
}

export const other = (side: Side): Side => (side === 'SOL' ? 'USDC' : 'SOL')

function onConnection(changed: () => void) {
  addEventListener('online', changed)
  addEventListener('offline', changed)
  return () => {
    removeEventListener('online', changed)
    removeEventListener('offline', changed)
  }
}

/** One quote, held to what was asked for. */
async function askQuote(from: Side, amountIn: string): Promise<Held> {
  const asked: Asked = {
    src_mint: TOKENS[from].mint,
    dst_mint: TOKENS[other(from)].mint,
    amount_in: amountIn,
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

/** The form and its quote: asked as you type, renewed while the page is looked at. still: nothing is renewed while true. */
export function useLiveQuote(still: boolean) {
  const [from, setFrom] = useState<Side>('SOL')
  const [amount, setAmount] = useState('1')
  const [state, setState] = useState<State>({ status: 'loading' }) // the first quote is asked for on load
  const [problem, setProblem] = useState<string>()
  /** For screen readers: the answer to what the visitor did, and never to a renewal. */
  const [said, setSaid] = useState('')
  /** The rate of each quote of this amount: the first, and every renewal. */
  const [rates, setRates] = useState<number[]>([])
  const turn = useRef(0) // raised by every change: an answer to an older question is dropped
  const asking = useRef<string>(undefined) // the question on its way: pressed twice, it is sent once
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined)
  const touched = useRef(0)
  const online = useSyncExternalStore(
    onConnection,
    () => navigator.onLine,
    () => true,
  )

  const ask = useCallback(async (side: Side, amountIn: string, silent = false) => {
    clearTimeout(typing.current)
    const question = `${amountIn} ${side}`
    if (asking.current === question) return
    asking.current = question
    const mine = ++turn.current
    setState(({ held }) => ({ status: 'loading', held })) // the old numbers stay, dimmed
    try {
      const held = await askQuote(side, amountIn)
      if (mine !== turn.current) return
      setState({ status: 'live', held })
      const rate = rateOf(held.quote)
      if (rate !== undefined) setRates((before) => (silent ? [...before.slice(-119), rate] : [rate]))
      const { srcAmountIn, inputMint, destAmountOut, outputMint } = held.quote
      if (!silent)
        setSaid(`${formatToken(srcAmountIn, inputMint)} gives about ${formatToken(destAmountOut, outputMint)}.`)
    } catch (cause) {
      if (mine === turn.current) setState({ status: 'failed', error: messageOf(cause) })
    } finally {
      if (mine === turn.current) asking.current = undefined
    }
  }, [])

  const renew = useCallback(
    (silent = false) => {
      try {
        void ask(from, toBaseUnits(amount, TOKENS[from].decimals), silent)
        setProblem(undefined)
      } catch (cause) {
        setState({ status: 'empty' })
        setProblem(messageOf(cause))
      }
    },
    [ask, from, amount],
  )

  useEffect(() => {
    typing.current = setTimeout(() => void ask('SOL', toBaseUnits('1', TOKENS.SOL.decimals), true))
    const touch = () => void (touched.current = Date.now())
    touch()
    addEventListener('pointerdown', touch)
    addEventListener('keydown', touch)
    return () => {
      removeEventListener('pointerdown', touch)
      removeEventListener('keydown', touch)
      clearTimeout(typing.current)
    }
  }, [ask])

  // One timer per quote. It asks for the next one only while the page is visible, in use, and nobody reviews this one.
  useEffect(() => {
    const { status, held } = state
    if (!held || (status !== 'live' && status !== 'expired')) return
    const next = () => {
      if (still || document.hidden) return setState({ status: 'expired', held })
      if (Date.now() - touched.current > IDLE_MS) return setState({ status: 'paused', held })
      renew(true)
    }
    if (status === 'expired' && (still || document.hidden)) {
      document.addEventListener('visibilitychange', next)
      return () => document.removeEventListener('visibilitychange', next)
    }
    const timer = setTimeout(next, Math.max(0, held.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [state, still, renew])

  // Back on the network, a quote that failed is asked for again.
  useEffect(() => {
    if (state.status !== 'failed' || still) return
    const again = () => renew(true)
    addEventListener('online', again)
    return () => removeEventListener('online', again)
  }, [state.status, still, renew])

  function change(side: Side, text: string) {
    turn.current += 1
    asking.current = undefined
    clearTimeout(typing.current)
    setFrom(side)
    setAmount(text)
    setProblem(undefined)
    setState(({ held }) => ({ status: 'loading', held: side === from ? held : undefined }))
  }

  function type(text: string) {
    change(from, text)
    typing.current = setTimeout(() => {
      try {
        void ask(from, toBaseUnits(text, TOKENS[from].decimals))
      } catch (cause) {
        setState({ status: 'empty' })
        if (text.trim()) setProblem(messageOf(cause))
      }
    }, PAUSE_MS)
  }

  // The other way round starts from what you would have received.
  function turnAround() {
    const { held } = state
    const side = other(from)
    const text = held ? fromBaseUnits(held.quote.destAmountOut, TOKENS[side].decimals) : amount
    change(side, text)
    try {
      void ask(side, toBaseUnits(text, TOKENS[side].decimals))
    } catch (cause) {
      setState({ status: 'empty' })
      setProblem(messageOf(cause))
    }
  }

  return { ...state, online, from, to: other(from), amount, problem, said, rates, type, turnAround, renew }
}

/** What the swap receives, for the field, in the token of the quote. */
export const received = ({ quote }: Held) =>
  formatUnits(quote.destAmountOut, Object.values(TOKENS).find(({ mint }) => mint === quote.outputMint)?.decimals ?? 0)

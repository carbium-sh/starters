'use client'

import { useRef, useState } from 'react'
import {
  getBase58Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  signAndSendTransactionWithSigners,
} from '@solana/kit'
import type { useConnectedWallet } from '@solana/kit-plugin-wallet/react'
import { api, messageOf } from '@/lib/api'
import { refuseQuote, refuseTransaction } from '@/lib/quote'
import type { Held } from '@/lib/use-live-quote'

export const CHECKS = [
  'The quote is what you asked for',
  'The transaction holds only your swap',
  'A second RPC says the money arrives',
]
const STEP_MS = 280 // between two ticks, so that each is seen

type Connected = NonNullable<ReturnType<typeof useConnectedWallet>>
/** passed: how many checks have. failed: the next one refused. */
export type Review = { passed: number; running: boolean; failed?: boolean; why?: string; signature?: string }

/** From the button to the wallet: one unsigned transaction, three checks, and the wallet opens only after the third. */
export function useReview() {
  const [review, setReview] = useState<Review>()
  const busy = useRef(false) // pressed twice in the same instant, it runs once

  async function start({ quote, asked, expiresAt }: Held, { account, signer }: Connected) {
    if (busy.current || !signer) return false
    busy.current = true
    let passed = 0
    let refused = false // by a check, not by the network or the visitor
    const refuse = (why: string[]) => {
      refused = why.length > 0
      if (refused) throw new Error(`Your wallet stays closed: ${why.join('; ')}.`)
    }
    const pass = async () => {
      passed += 1
      setReview({ passed, running: true })
      await new Promise((done) => setTimeout(done, STEP_MS))
    }
    setReview({ passed, running: true })
    try {
      refuse(refuseQuote(quote, asked))
      await pass()
      const user = account.address
      const { quoteId, inputMint, outputMint, srcAmountIn, minAmountOut } = quote
      const { transaction } = await api<{ transaction: string }>('/api/swap', {
        body: { quoteId, userPubkey: user, inputMint, outputMint, srcAmountIn, minAmountOut },
      })
      refuse(refuseTransaction(transaction, user, quote, asked))
      await pass()
      await pass() // the route simulated it on the second RPC before it answered: see app/api/swap/route.ts
      if (Date.now() >= expiresAt) throw new Error('The quote ran out during the checks. Review the new one.')
      const decoded = getTransactionDecoder().decode(getBase64Encoder().encode(transaction))
      const sent = await signAndSendTransactionWithSigners([signer], decoded).catch((cause) => {
        throw new Error(`Your wallet said: ${messageOf(cause)}`)
      })
      setReview({ passed, running: false, signature: getBase58Decoder().decode(sent) })
      return true
    } catch (cause) {
      const check = cause instanceof Error ? cause.cause : undefined // named when the route's own check refused
      if (check === 'simulation') passed = 2
      setReview({ passed, running: false, failed: refused || check !== undefined, why: messageOf(cause) })
      return false
    } finally {
      busy.current = false
    }
  }

  return { review, start, clear: () => setReview(undefined) }
}

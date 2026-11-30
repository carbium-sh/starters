'use client'
// The page: connect a wallet, show what it holds, quote a swap, have the wallet sign and send it, show the signature.
// It calls only this app's routes in app/api, which hold the Carbium key. The wallet is the only signer and sender.
import { useCallback, useEffect, useState } from 'react'
import { createClient, getBase58Decoder, getBase64Encoder, getTransactionDecoder, signAndSendTransactionWithSigners } from '@solana/kit'
import { walletSigner } from '@solana/kit-plugin-wallet'
import { useConnect, useConnectedWallet, useDisconnect, useIsWalletReady, useWallets } from '@solana/kit-plugin-wallet/react'
import { swapRefusals } from '@carbium/sdk'
import { CarbiumTokens } from '@carbium/sdk/tokens'

// Wallet Standard discovery on mainnet, for wallets that can sign and send (the wallet submits the transaction itself).
const client = createClient().use(walletSigner({ chain: 'solana:mainnet', filter: (w) => w.features.includes('solana:signAndSendTransaction') }))
// The token API is keyless, so the browser loads token logos from it directly.
const tokenApi = new CarbiumTokens()

const PAIR = {
  SOL: { mint: 'So11111111111111111111111111111111111111112', decimals: 9 },
  USDC: { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6 },
}
type Side = keyof typeof PAIR
type Portfolio = {
  lamports: number | null
  solUsd: number
  tokens: Array<{ mint: string; symbol: string; balance: number; decimals: number; usd: number | null }>
  others: number
}
type Quote = { quoteId: string; inputMint: string; outputMint: string; inAmount: string; outAmount: string; minAmountOut: string; route: string[] }

async function api<T>(path: string, body?: object): Promise<T> {
  const init = body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
  const res = await fetch(path, init)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`)
  return json as T
}

// Display only: base units shown as a rounded number.
const units = (amount: string | number, decimals: number) =>
  (Number(amount) / 10 ** decimals).toLocaleString(undefined, { maximumFractionDigits: Math.min(decimals, 6) })
const dollars = (value: number | null) => (value == null ? '' : value.toLocaleString(undefined, { style: 'currency', currency: 'USD' }))

// Exact: "0.5" SOL becomes "500000000" lamports, with no floating point on the way.
function toBaseUnits(amount: string, decimals: number): string {
  const parts = /^(\d*)(?:\.(\d*))?$/.exec(amount.trim())
  if (!parts || (parts[2] ?? '').length > decimals) throw new Error(`enter a number with at most ${decimals} decimals`)
  const base = (parts[1] + (parts[2] ?? '').padEnd(decimals, '0')).replace(/^0+/, '')
  if (!base) throw new Error('enter an amount above 0')
  return base
}

export default function Page() {
  const ready = useIsWalletReady(client)
  const wallets = useWallets(client)
  const connected = useConnectedWallet(client)
  const connect = useConnect(client)
  const disconnect = useDisconnect(client)
  const owner = connected?.account.address

  const [portfolio, setPortfolio] = useState<Portfolio>()
  const [from, setFrom] = useState<Side>('SOL')
  const [amount, setAmount] = useState('0.01')
  const [quote, setQuote] = useState<Quote>()
  const [signature, setSignature] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const to: Side = from === 'SOL' ? 'USDC' : 'SOL'

  async function run(step: () => Promise<void>) {
    setBusy(true)
    setError(undefined)
    try {
      await step()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // One read when a wallet connects, and again only when the user presses Reload. Nothing refreshes on a timer.
  const load = useCallback(() => {
    setPortfolio(undefined)
    setError(undefined)
    if (owner) api<Portfolio>(`/api/portfolio?owner=${owner}`).then(setPortfolio, (e: Error) => setError(e.message))
  }, [owner])
  useEffect(load, [load])

  const getQuote = () =>
    run(async () => {
      setQuote(undefined)
      setSignature(undefined)
      const base = toBaseUnits(amount, PAIR[from].decimals)
      setQuote(await api<Quote>('/api/quote', { inputMint: PAIR[from].mint, outputMint: PAIR[to].mint, amount: base }))
    })

  const swap = () =>
    run(async () => {
      if (!quote || !owner || !connected?.signer) throw new Error('connect a wallet that can sign')
      const { transaction } = await api<{ transaction: string }>('/api/swap', { quoteId: quote.quoteId, userPubkey: owner })
      // Refuse a transaction that does more than this quote: another signer, an added instruction, another input, a lower
      // floor or a route leg that spends more than its share. The wallet's prompt then shows what it changes in your balances.
      const why = swapRefusals(transaction, { user: owner, quote: { srcAmountIn: quote.inAmount, minAmountOut: quote.minAmountOut, inputMint: quote.inputMint, outputMint: quote.outputMint } })
      if (why.length) throw new Error(`not signed: ${why.join('; ')}`)
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(transaction))
      // The wallet shows the transaction, then signs and sends it itself. A rejected prompt sends nothing.
      const sent = await signAndSendTransactionWithSigners([connected.signer], tx)
      setQuote(undefined)
      setSignature(getBase58Decoder().decode(sent))
    })

  if (!ready) return <main><p>Looking for wallets…</p></main>

  if (!connected) {
    return (
      <main>
        <h1>Carbium dapp</h1>
        <section>
          {wallets.length === 0 && <p>No Solana wallet found. Install a browser wallet, then reload this page.</p>}
          {wallets.map((wallet) => (
            <button key={wallet.name} disabled={busy} onClick={() => run(async () => void (await connect.dispatchAsync(wallet)))}>
              Connect {wallet.name}
            </button>
          ))}
        </section>
        {error && <p className="error">{error}</p>}
      </main>
    )
  }

  return (
    <main>
      <h1>Carbium dapp</h1>
      <section>
        <code>{owner}</code>
        <div>
          <button onClick={load}>Reload</button> <button onClick={() => disconnect.dispatch()}>Disconnect</button>
        </div>
        {portfolio ? (
          <ul>
            <li>
              {portfolio.lamports == null ? 'SOL balance not available' : `${units(portfolio.lamports, 9)} SOL`}{' '}
              {portfolio.lamports != null && dollars((portfolio.lamports / 1e9) * portfolio.solUsd)}
            </li>
            {portfolio.tokens.map((token) => (
              <li key={token.mint}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={tokenApi.imageUrl(token.mint)} alt="" /> {units(token.balance, token.decimals)} {token.symbol} {dollars(token.usd)}
              </li>
            ))}
            {portfolio.others > 0 && <li>and {portfolio.others} NFTs or other assets</li>}
          </ul>
        ) : (
          <p>Loading what this wallet holds…</p>
        )}
      </section>
      <section>
        <div>
          <input value={amount} inputMode="decimal" size={10} onChange={(e) => { setAmount(e.target.value); setQuote(undefined) }} />{' '}
          <button onClick={() => { setFrom(to); setQuote(undefined) }}>{from} to {to}</button>{' '}
          <button disabled={busy} onClick={getQuote}>Quote</button>
        </div>
        {quote && (
          <>
            <p>
              {units(quote.inAmount, PAIR[from].decimals)} {from} for {units(quote.outAmount, PAIR[to].decimals)} {to}, at least{' '}
              {units(quote.minAmountOut, PAIR[to].decimals)} {to}, via {quote.route.join(', ')}. Valid for 30 seconds.
            </p>
            <button disabled={busy} onClick={swap}>Swap with my wallet</button>
          </>
        )}
        {signature && (
          <p>
            Sent by your wallet:{' '}
            <a href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noreferrer"><code>{signature}</code></a>
          </p>
        )}
      </section>
      {error && <p className="error">{error}</p>}
    </main>
  )
}

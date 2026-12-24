'use client'
// The page: connect a wallet, show what it holds, quote a swap, have the wallet sign and send it, show the signature.
// It calls only this app's routes in app/api, which hold the Carbium key. The wallet is the only signer and sender.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createClient, getBase58Decoder, getBase64Encoder, getTransactionDecoder, signAndSendTransactionWithSigners } from '@solana/kit'
import { walletSigner } from '@solana/kit-plugin-wallet'
import { useConnect, useConnectedWallet, useDisconnect, useIsWalletReady, useWallets } from '@solana/kit-plugin-wallet/react'
import { quoteRefusals, swapRefusals } from '@carbium/sdk'
import { CarbiumTokens } from '@carbium/sdk/tokens'
import { SLIPPAGE_BPS } from '@/lib/slippage'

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
  cut: boolean
  unpriced: number
}
type Quote = { quoteId: string; inputMint: string; outputMint: string; srcAmountIn: string; destAmountOut: string; minAmountOut: string; route: string[] }
type Asked = { src_mint: string; dst_mint: string; amount_in: string; slippage_bps: number }
const QUOTE_LIFETIME_MS = 30_000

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
// Named by the mint in the quote, never by what the form shows now.
const token = (amount: string, mint: string) => {
  const side = PAIR.SOL.mint === mint ? 'SOL' : 'USDC'
  return `${units(amount, PAIR[side].decimals)} ${side}`
}
const dollars = (value: number | null) => (value == null ? '' : value.toLocaleString(undefined, { style: 'currency', currency: 'USD' }))

// Exact: "0.5" SOL becomes "500000000" lamports, with no floating point on the way.
function toBaseUnits(amount: string, decimals: number): string {
  const parts = /^(\d*)(?:\.(\d*))?$/.exec(amount.trim())
  if (!parts || (parts[2] ?? '').length > decimals) throw new Error(`enter a number with at most ${decimals} decimals`)
  const base = (parts[1] + (parts[2] ?? '').padEnd(decimals, '0')).replace(/^0+/, '')
  if (!base) throw new Error('enter an amount above 0')
  if (BigInt(base) > BigInt('18446744073709551615')) throw new Error('this amount is too large')
  return base
}

const never = () => () => {}

export default function Page() {
  const inBrowser = useSyncExternalStore(never, () => true, () => false) // the first render must match the server's
  const ready = useIsWalletReady(client) && inBrowser
  const wallets = useWallets(client)
  const connected = useConnectedWallet(client)
  const connect = useConnect(client)
  const disconnect = useDisconnect(client)
  const owner = connected?.account.address

  // The last read, with the wallet and the press of Reload it belongs to: an answer for another wallet is never shown.
  const [reads, setReads] = useState(0)
  const [read, setRead] = useState<{ key: string; portfolio?: Portfolio; error?: string }>()
  const readKey = `${owner} ${reads}`
  const { portfolio, error: readError } = read?.key === readKey ? read : {}
  const [from, setFrom] = useState<Side>('SOL')
  const [amount, setAmount] = useState('0.01')
  const [held, setHeld] = useState<{ quote: Quote; asked: Asked; expiresAt: number }>()
  const [expired, setExpired] = useState(false)
  const [signature, setSignature] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const to: Side = from === 'SOL' ? 'USDC' : 'SOL'
  const quote = held?.quote
  const turn = useRef(0) // raised by every changed input: the answer to an older one is dropped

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
  useEffect(() => {
    if (!owner) return
    api<Portfolio>(`/api/portfolio?owner=${owner}`).then(
      (portfolio) => setRead({ key: readKey, portfolio }),
      (e: Error) => setRead({ key: readKey, error: e.message }),
    )
  }, [owner, readKey])

  // One timeout per quote, to turn the button off. Nothing is asked again on its own.
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setExpired(true), held.expiresAt - Date.now())
    return () => clearTimeout(timer)
  }, [held])

  const dropQuote = () => {
    turn.current += 1
    setHeld(undefined)
    setExpired(false)
  }

  const getQuote = () =>
    run(async () => {
      dropQuote()
      setSignature(undefined)
      const mine = turn.current
      const expiresAt = Date.now() + QUOTE_LIFETIME_MS
      const asked: Asked = { src_mint: PAIR[from].mint, dst_mint: PAIR[to].mint, amount_in: toBaseUnits(amount, PAIR[from].decimals), slippage_bps: SLIPPAGE_BPS }
      const quote = await api<Quote>('/api/quote', { inputMint: asked.src_mint, outputMint: asked.dst_mint, amount: asked.amount_in })
      if (mine !== turn.current) return
      const why = quoteRefusals(quote, asked)
      if (why.length) throw new Error(`quote refused: ${why.join('; ')}`)
      setHeld({ quote, asked, expiresAt })
    })

  const swap = () =>
    run(async () => {
      if (!held) return
      if (!owner || !connected?.signer) throw new Error('connect a wallet that can sign')
      if (Date.now() >= held.expiresAt) return setExpired(true)
      const { quote } = held
      const { quoteId, inputMint, outputMint, srcAmountIn, minAmountOut } = quote
      const { transaction } = await api<{ transaction: string }>('/api/swap', { quoteId, userPubkey: owner, inputMint, outputMint, srcAmountIn, minAmountOut })
      // The bytes: another signer, an added instruction, another input amount, a lower minimum or a route leg that spends more
      // than its share is refused. They do not show whose accounts are paid: the route simulated that, and the wallet's prompt shows it.
      const why = swapRefusals(transaction, { user: owner, quote })
      if (why.length) throw new Error(`not signed: ${why.join('; ')}`)
      if (Date.now() >= held.expiresAt) return setExpired(true) // it ran out while the transaction was built
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(transaction))
      // The wallet shows the transaction, then signs and sends it itself. A rejected prompt sends nothing.
      const sent = await signAndSendTransactionWithSigners([connected.signer], tx)
      dropQuote()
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
          <button onClick={() => setReads(reads + 1)}>Reload</button> <button onClick={() => disconnect.dispatch()}>Disconnect</button>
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
                <img src={tokenApi.imageUrl(token.mint)} alt="" /> {units(token.balance, token.decimals)} {token.symbol} ({token.mint.slice(0, 4)}…{token.mint.slice(-4)}) {dollars(token.usd)}
              </li>
            ))}
            {portfolio.others > 0 && <li>and {portfolio.others} NFTs or other assets</li>}
            {portfolio.cut && <li>This wallet holds more: only its first 1,000 assets are read.</li>}
            {portfolio.unpriced > 0 && <li>USD values cover the first 64 tokens only.</li>}
          </ul>
        ) : readError ? (
          <p className="error">{readError}</p>
        ) : (
          <p>Loading what this wallet holds…</p>
        )}
      </section>
      <section>
        <div>
          <input name="amount" aria-label={`Amount in ${from}`} value={amount} inputMode="decimal" size={10} onChange={(e) => { setAmount(e.target.value); dropQuote() }} />{' '}
          <button aria-label={`${from} to ${to}, press to switch`} onClick={() => { setFrom(to); dropQuote() }}>{from} to {to}</button>{' '}
          <button disabled={busy} onClick={getQuote}>Quote</button>
        </div>
        {quote && (
          <>
            <p>
              {token(quote.srcAmountIn, quote.inputMint)} for {token(quote.destAmountOut, quote.outputMint)}, at least{' '}
              {token(quote.minAmountOut, quote.outputMint)}, via {quote.route.join(', ')}.{' '}
              {expired ? 'This quote has expired: get a new one.' : 'Valid for 30 seconds.'}
            </p>
            <button disabled={busy || expired} onClick={swap}>Review in my wallet</button>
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

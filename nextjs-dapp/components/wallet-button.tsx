'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useConnect, useConnectedWallet, useDisconnect, useWallets } from '@solana/kit-plugin-wallet/react'
import { messageOf } from '@/lib/api'
import { client, explorerUrl, shorten, useWalletReady } from '@/lib/wallet'

/** Offered when the browser has no wallet: each has Wallet Standard and can sign and send. */
const WALLETS = [
  ['Phantom', 'https://phantom.com/download'],
  ['Solflare', 'https://solflare.com/download'],
  ['Backpack', 'https://backpack.app/download'],
]
const row = 'flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm font-medium hover:bg-inset'
const newTab = { target: '_blank', rel: 'noopener noreferrer' }

/** main: as the main button of the quote card, its menu as wide as itself. off: there is nothing to review yet. */
export function WalletButton({ main = false, off = false }: { main?: boolean; off?: boolean }) {
  const menuId = useId()
  const ready = useWalletReady()
  const address = useConnectedWallet(client)?.account.address
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  function close() {
    setOpen(false)
    // Once connected, the main button of the card is another one: the focus goes there.
    requestAnimationFrame(() => (trigger.current ?? document.getElementById('review'))?.focus())
  }

  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  const connected = ready && address
  return (
    <div
      ref={wrapper}
      className="relative"
      // Tabbing out closes the menu. A wallet's own window takes the focus to no element of the page, and does not.
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        type="button"
        ref={trigger}
        disabled={!main && !ready}
        aria-disabled={off || !ready}
        // Off, it still closes a menu that is open.
        onClick={() => setOpen(!open && !off && ready)}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={connected ? `Wallet ${address}` : undefined}
        className={main ? 'button button-go corner' : `button ${connected ? 'font-mono' : 'button-brand corner'}`}
      >
        {connected && <span className="size-2 bg-brand" />}
        {connected ? shorten(address) : main ? 'Connect wallet to review' : 'Connect wallet'}
      </button>
      {open && (
        <div
          id={menuId}
          className={`absolute right-0 z-50 border border-line-strong bg-surface p-2 shadow-2xl ${
            main ? 'bottom-full mb-2 w-full' : 'top-full mt-2 w-72'
          }`}
        >
          {connected ? <Account address={address} close={close} /> : <Choose close={close} />}
        </div>
      )}
    </div>
  )
}

function Choose({ close }: { close: () => void }) {
  const wallets = useWallets(client)
  const { dispatchAsync: connect, error, isRunning } = useConnect(client)
  return (
    <>
      <p className="px-3 pt-2 pb-1 text-sm font-semibold">
        {wallets.length ? 'Choose a wallet' : 'No Solana wallet in this browser'}
      </p>
      <ul className="max-h-60 overflow-y-auto overscroll-contain">
        {wallets.map((wallet) => (
          <li key={wallet.name}>
            <button
              type="button"
              // A refusal shows below, from the hook's own error.
              onClick={() => connect(wallet).then(close, () => {})}
              disabled={isRunning}
              className={`${row} disabled:opacity-50`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- wallet-standard icons are data URIs */}
              {wallet.icon && <img src={wallet.icon} alt="" width={20} height={20} className="size-5" />}
              {wallet.name}
            </button>
          </li>
        ))}
        {wallets.length === 0 &&
          WALLETS.map(([name, href]) => (
            <li key={name}>
              <a href={href} {...newTab} className={row}>
                Get {name}
              </a>
            </li>
          ))}
      </ul>
      {wallets.length === 0 && (
        <p className="px-3 py-2 text-sm leading-relaxed text-muted">
          Reload the page once it is installed. On a phone, open this page in the browser inside your wallet’s app.
        </p>
      )}
      {isRunning && (
        <p className="px-3 py-2 text-sm text-muted" role="status">
          Connecting…
        </p>
      )}
      <Problem error={error} />
    </>
  )
}

function Account({ address, close }: { address: string; close: () => void }) {
  const { dispatchAsync: disconnect, error, isRunning } = useDisconnect(client)
  const [copy, setCopy] = useState<'copied' | 'refused'>()

  useEffect(() => {
    if (!copy) return
    const timer = setTimeout(() => setCopy(undefined), 2000)
    return () => clearTimeout(timer)
  }, [copy])

  return (
    <>
      <p translate="no" className="border bg-inset px-3 py-2 font-mono text-xs break-all">
        {address}
      </p>
      <button
        type="button"
        className={`mt-1 ${row}`}
        onClick={() =>
          navigator.clipboard.writeText(address).then(
            () => setCopy('copied'),
            () => setCopy('refused'),
          )
        }
      >
        <span aria-live="polite">
          {copy === 'copied' ? 'Copied' : copy ? 'The browser did not allow it' : 'Copy address'}
        </span>
      </button>
      <a href={explorerUrl(`/address/${address}`)} {...newTab} className={row}>
        See it on the explorer
      </a>
      <button
        type="button"
        onClick={() => disconnect().then(close, () => {})}
        disabled={isRunning}
        className={`${row} text-danger`}
      >
        {isRunning ? 'Disconnecting…' : 'Disconnect'}
      </button>
      <Problem error={error} />
    </>
  )
}

const Problem = ({ error }: { error: unknown }) =>
  error != null && (
    <p className="px-3 py-2 text-sm wrap-anywhere text-danger" role="alert">
      {messageOf(error)}
    </p>
  )

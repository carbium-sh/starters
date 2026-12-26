'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { isAddress } from '@solana/kit'
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react'
import type { Portfolio } from '@/app/api/portfolio/route'
import { dollars } from '@/lib/amount'
import { api, HOW_TO_SET, messageOf } from '@/lib/api'
import { client, shorten, useWalletReady } from '@/lib/wallet'
import { HoldingsList, Rows, totalOf } from './holdings-list'

const EXAMPLE = 'HA7t8N44QvoyGyLMYH7NhgiNFeVeUsYQGhtGgMPoQmKa' // a public test wallet of Carbium's

export function HoldingsCard({ hasKey }: { hasKey: boolean }) {
  const ready = useWalletReady()
  const wallet = useConnectedWallet(client)
  const own = ready ? wallet?.account.address : undefined
  // read counts the asks, so the same address can be looked at again.
  const [asked, setAsked] = useState<{ address?: string; read: number }>({ read: 0 })
  const show = (address?: string) => setAsked(({ read }) => ({ address, read: read + 1 }))

  // Lives here, so that the links below can empty the field and put the focus in it: they go away once pressed.
  const [text, setText] = useState('')
  const field = useRef<HTMLInputElement>(null)

  if (!hasKey) return <NoKey />
  const owner = asked.address ?? own ?? EXAMPLE
  const links = [
    owner !== EXAMPLE && ['Show an example', EXAMPLE],
    own && owner !== own && ['Show my wallet', undefined],
  ]
  return (
    <Card>
      <AddressField ref={field} text={text} onText={setText} onAsk={show} />
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <p className="label">Read only: looking signs nothing.</p>
        {links.map(
          (link) =>
            link && (
              <button
                key={link[0]}
                type="button"
                onClick={() => {
                  show(link[1])
                  setText('')
                  field.current?.focus()
                }}
                className="min-h-11 text-sm whitespace-nowrap underline underline-offset-4"
              >
                {link[0]}
              </button>
            ),
        )}
      </div>
      <Holdings
        key={`${owner} ${asked.read}`}
        owner={owner}
        name={owner === own ? 'Your wallet' : owner === EXAMPLE ? 'Example wallet' : 'Wallet'}
        retry={() => show(asked.address)}
      />
    </Card>
  )
}

const Card = ({ children }: { children: ReactNode }) => (
  <section
    aria-labelledby="holdings-title"
    className="panel @container flex flex-col p-4 [--mark:var(--color-brand)] sm:p-6"
  >
    <h2 id="holdings-title" className="font-display text-2xl font-semibold">
      Holdings
    </h2>
    {children}
  </section>
)

function NoKey() {
  return (
    <Card>
      <p className="mt-3 leading-relaxed text-muted">
        A free key from{' '}
        <a
          href="https://carbium.sh"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-foreground underline underline-offset-4"
        >
          carbium.sh
        </a>{' '}
        adds what any wallet holds, with its value in USD. {HOW_TO_SET}
      </p>
      <div aria-hidden="true" className="mt-6 flex grow flex-col justify-center gap-7 max-lg:hidden">
        {[100, 64, 41, 23, 9].map((width) => (
          <div key={width} className="flex items-center gap-4">
            <span className="size-8 rounded-full border border-dashed border-line-strong" />
            <span className="h-2.5 border border-brand/40 bg-brand/10" style={{ width: `${width * 0.8}%` }} />
          </div>
        ))}
      </div>
    </Card>
  )
}

function AddressField(props: {
  ref: Ref<HTMLInputElement>
  text: string
  onText: (text: string) => void
  onAsk: (address: string) => void
}) {
  const { ref, text, onText, onAsk } = props
  const id = useId()
  const [refused, setRefused] = useState<string>()
  const problem = text !== '' && refused === text

  function submit(event: FormEvent) {
    event.preventDefault()
    const address = text.trim()
    if (isAddress(address)) onAsk(address)
    else setRefused(text)
  }

  return (
    <form noValidate onSubmit={submit} className="mt-3">
      <label htmlFor={id} className="text-sm text-muted">
        Look at any wallet
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          ref={ref}
          id={id}
          name="address"
          value={text}
          onChange={(event) => onText(event.target.value)}
          placeholder="Solana address…"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={problem}
          aria-describedby={problem ? `${id}-problem` : undefined}
          className="h-11 min-w-0 grow border bg-inset px-3 font-mono text-base placeholder:text-faint sm:text-sm"
        />
        <button type="submit" className="button">
          Look
        </button>
      </div>
      {problem && (
        <p id={`${id}-problem`} role="alert" className="mt-1.5 text-sm text-danger">
          This is not a Solana address.
        </p>
      )}
    </form>
  )
}

// Mounted once per question, so one wallet's answer can never show under another. It reads once, never on a timer.
function Holdings({ owner, name, retry }: { owner: string; name: string; retry: () => void }) {
  const [result, setResult] = useState<{ portfolio?: Portfolio; error?: string }>()

  useEffect(() => {
    const abort = new AbortController()
    api<Portfolio>(`/api/portfolio?owner=${owner}`, { signal: abort.signal }).then(
      (portfolio) => !abort.signal.aborted && setResult({ portfolio }),
      (error) => !abort.signal.aborted && setResult({ error: messageOf(error) }),
    )
    return () => abort.abort()
  }, [owner])

  const { portfolio, error } = result ?? {}
  const total = portfolio && totalOf(portfolio)
  return (
    <>
      <div className="flex items-end justify-between gap-4 border-y py-3">
        <p>
          <span className="block font-medium">{name}</span>
          <span translate="no" className="font-mono text-xs text-muted">
            {shorten(owner)}
          </span>
        </p>
        <p className="font-mono text-2xl font-semibold tabular-nums @md:text-3xl">
          {total == null ? '–' : dollars(total)}
        </p>
      </div>
      <p role="status" className="sr-only">
        {!result ? 'Loading holdings…' : portfolio ? `${name}: ${total == null ? 'no USD value' : dollars(total)}` : ''}
      </p>
      {error ? (
        <div className="flex flex-col items-start gap-4 py-4">
          <p role="alert" className="text-sm leading-relaxed wrap-anywhere text-danger">
            {error}
          </p>
          <button type="button" onClick={retry} className="button">
            Try again
          </button>
        </div>
      ) : portfolio ? (
        <HoldingsList portfolio={portfolio} />
      ) : (
        <Rows />
      )}
    </>
  )
}

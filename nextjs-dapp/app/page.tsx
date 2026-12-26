import { connection } from 'next/server'
import { HoldingsCard } from '@/components/holdings-card'
import { KeyNotice } from '@/components/key-notice'
import { QuoteCard } from '@/components/quote-card'
import { hasKey } from '@/lib/carbium'

export default async function Home() {
  await connection() // read the key when the page is asked for, not when it is built
  return (
    <main id="content" className="mx-auto max-w-4xl px-4 pt-4 pb-6 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-balance">Swap at a live quote</h1>
        <span className="rounded-full border border-amber-600/40 bg-amber-500/10 px-3 py-1 text-xs font-medium whitespace-nowrap text-amber-800 dark:text-amber-300">
          Mainnet, real funds
        </span>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-pretty text-muted">
        The server builds one unsigned transaction. It is checked three times, then your own wallet signs and sends it.
      </p>
      <KeyNotice />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <QuoteCard />
        <HoldingsCard hasKey={hasKey()} />
      </div>
    </main>
  )
}

import { connection } from 'next/server'
import { AppFooter } from '@/components/app-footer'
import { HoldingsCard } from '@/components/holdings-card'
import { KeyNotice } from '@/components/key-notice'
import { QuoteCard } from '@/components/quote-card'
import { hasKey } from '@/lib/carbium'

const SOURCE = 'https://github.com/carbium-sh/starters/tree/main/nextjs-dapp'
const DEPLOY = `https://vercel.com/new/clone?${new URLSearchParams({
  'repository-url': SOURCE,
  'project-name': 'solana-swap-app',
  'repository-name': 'solana-swap-app',
  env: 'CARBIUM_KEY',
  envDescription: 'A free service key from carbium.sh (c_serv_...)',
  envLink: 'https://carbium.sh',
})}`
const outside = { target: '_blank', rel: 'noopener noreferrer' }

export default async function Home() {
  await connection() // read the key when the page is asked for, not when it is built
  return (
    <>
      <main id="content" className="flex grow flex-col gap-6 py-6 sm:py-8">
        <div>
          <h1 className="font-display text-[clamp(2.25rem,4.4vw,4.75rem)] leading-[1.04] font-bold tracking-tight text-balance">
            Our <span className="text-brand-text">Solana app.</span> Your Vercel.
          </h1>
          <div className="mt-3 flex flex-col gap-x-12 gap-y-5 lg:flex-row lg:items-center lg:justify-between">
            <p className="max-w-2xl text-base leading-relaxed text-pretty text-muted sm:text-lg">
              Get a live quote, see what a wallet holds, and review the swap in your own wallet.
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3">
              <span className="border border-quote/50 bg-quote/10 px-2.5 py-1 font-mono text-xs whitespace-nowrap text-quote-text">
                Mainnet, real funds
              </span>
              <div className="flex gap-2 *:max-sm:px-3">
                <a href={DEPLOY} {...outside} className="button button-brand corner">
                  <svg width="13" height="12" viewBox="0 0 13 12" fill="currentColor" aria-hidden="true">
                    <path d="M6.5 0 13 12H0Z" />
                  </svg>
                  Deploy your own
                </a>
                <a href={SOURCE} {...outside} className="button">
                  Source
                </a>
                <a href="https://carbium.sh/docs" {...outside} className="button">
                  Docs
                </a>
              </div>
            </div>
          </div>
        </div>
        <KeyNotice />
        <div className="grid grow gap-5 lg:max-h-[60rem] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <QuoteCard />
          <HoldingsCard hasKey={hasKey()} />
        </div>
      </main>
      <AppFooter />
    </>
  )
}

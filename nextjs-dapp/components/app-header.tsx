import { ThemeToggle } from './theme-toggle'
import { WalletButton } from './wallet-button'

export function AppHeader({ title }: { title: string }) {
  return (
    <header className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <div className="flex shrink-0 items-center gap-2.5 font-semibold tracking-tight">
        {/* eslint-disable-next-line @next/next/no-img-element -- an SVG needs no resizing */}
        <img src="/icon.svg" alt="" width={28} height={28} className="rounded-md" />
        <span className="whitespace-nowrap max-sm:sr-only">{title}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ThemeToggle />
        <WalletButton />
      </div>
    </header>
  )
}

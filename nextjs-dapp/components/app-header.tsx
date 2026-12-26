import { ThemeToggle } from './theme-toggle'
import { WalletButton } from './wallet-button'

export function AppHeader({ title }: { title: string }) {
  return (
    <header className="relative z-20 flex items-center justify-between gap-3 border-b py-3">
      <div className="flex shrink-0 items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- an SVG needs no resizing */}
        <img src="/icon.svg" alt="" width={32} height={32} />
        <span className="font-mono text-xs tracking-[0.14em] whitespace-nowrap uppercase max-sm:sr-only">{title}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ThemeToggle />
        <WalletButton />
      </div>
    </header>
  )
}

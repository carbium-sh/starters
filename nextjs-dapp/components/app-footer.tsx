const LINKS = [
  ['Next.js', 'https://nextjs.org'],
  ['Solana Kit', 'https://github.com/anza-xyz/kit'],
  ['Carbium', 'https://carbium.sh'],
]

export function AppFooter() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-x-8 border-t py-2 text-sm text-muted">
      <p className="flex flex-wrap items-center gap-x-4">
        Built with
        {LINKS.map(([name, href]) => (
          <a
            key={name}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center whitespace-nowrap text-foreground underline decoration-line-strong underline-offset-4 hover:decoration-current"
          >
            {name}
          </a>
        ))}
      </p>
      <p className="py-2">This app holds no private key and sends nothing itself: your wallet does.</p>
    </footer>
  )
}

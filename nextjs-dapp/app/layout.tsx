import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Carbium dapp', description: 'Connect a wallet, see what it holds and swap through Carbium' }

const css = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
main { max-width: 42rem; margin: 3rem auto; padding: 0 1rem; display: grid; gap: 1rem; }
section { border: 1px solid #8884; border-radius: 0.75rem; padding: 1rem; display: grid; gap: 0.5rem; }
button, input { font: inherit; padding: 0.4rem 0.7rem; border-radius: 0.5rem; border: 1px solid #8886; }
ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.25rem; }
li { display: flex; align-items: center; gap: 0.5rem; }
img { width: 1.25rem; height: 1.25rem; border-radius: 50%; }
code { word-break: break-all; }
.error { color: #d33; }
`

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <head>
        <style>{css}</style>
      </head>
      <body>{children}</body>
    </html>
  )
}

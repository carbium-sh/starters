import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { ThemeProvider } from 'next-themes'
import './globals.css'
import { AppHeader } from '@/components/app-header'
import { Backdrop } from '@/components/backdrop'

// The fonts come with npm install, so a build asks no other host for them.
const inter = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  variable: '--font-inter',
  weight: '100 900',
})
const spaceGrotesk = localFont({
  src: '../node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2',
  variable: '--font-space-grotesk',
  weight: '300 700',
})
const jetbrainsMono = localFont({
  src: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  variable: '--font-jetbrains-mono',
  weight: '100 800',
  adjustFontFallback: false, // the fallback is a monospace, not Arial
})

const title = 'Carbium Solana app'
const description = 'Live Solana quotes, wallet holdings in USD and swaps that your own wallet signs.'
// Vercel names the project's own address in this variable. Anywhere else, put your address here.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL

export const metadata: Metadata = {
  metadataBase: new URL(host ? `https://${host}` : 'http://localhost:3000'),
  title,
  description,
  openGraph: {
    title,
    description,
    type: 'website',
    url: '/',
    images: [{ url: '/og-image.png', width: 1200, height: 630 }],
  },
  twitter: { card: 'summary_large_image' },
}

// The dark ground. components/theme-toggle.tsx changes it with the theme.
export const viewport: Viewport = { themeColor: '#0e0e0e' }

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body className="isolate">
        <a
          href="#content"
          className="fixed -top-20 left-4 z-50 bg-foreground px-4 py-3 text-sm font-medium text-ground focus:top-2"
        >
          Skip to content
        </a>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
          <Backdrop />
          <div className="mx-auto flex min-h-dvh max-w-[105rem] flex-col px-4 sm:px-8">
            <AppHeader title={title} />
            {children}
          </div>
        </ThemeProvider>
      </body>
    </html>
  )
}

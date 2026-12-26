'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { useTheme } from 'next-themes'

const GROUND = { dark: '#0e0e0e', light: '#f6f6f7' } // --ground in app/globals.css
const subscribe = () => () => {}

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const theme = mounted && resolvedTheme === 'light' ? 'light' : 'dark'
  const next = theme === 'dark' ? 'light' : 'dark'

  // The browser's own bar takes the colour of the page.
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', GROUND[theme])
  }, [theme])

  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      className="button size-11 px-0"
      aria-label={`Switch to the ${next} theme`}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {theme === 'dark' ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4" />
          </>
        ) : (
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        )}
      </svg>
    </button>
  )
}

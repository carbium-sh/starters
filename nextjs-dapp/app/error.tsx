'use client'

/** Shown in place of the page when drawing it failed. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="content" className="flex grow flex-col items-start justify-center gap-6">
      <h1 className="font-display text-4xl font-bold">This page could not be shown.</h1>
      <button type="button" onClick={reset} className="button button-brand corner">
        Try again
      </button>
    </main>
  )
}

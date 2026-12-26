import { CHECKS, type Review } from '@/lib/use-review'

/** The three checks, each ticked as it passes. */
export function ReviewSteps({ review: { passed, running, failed } }: { review: Review }) {
  return (
    <ol role="status" className="flex flex-col gap-3 text-sm">
      {CHECKS.map((check, index) => {
        const state =
          index < passed ? 'passed' : index > passed ? 'waiting' : running ? 'running' : failed ? 'failed' : 'waiting'
        return (
          <li key={check} className={`flex items-center gap-3 ${state === 'waiting' ? 'text-faint' : ''}`}>
            <span
              className={`flex size-6 shrink-0 items-center justify-center border ${
                state === 'passed' ? 'border-go bg-go text-ink' : state === 'failed' ? 'border-danger text-danger' : ''
              }`}
            >
              {state === 'running' && <span className="size-2 bg-go motion-safe:animate-pulse" />}
              {(state === 'passed' || state === 'failed') && (
                <svg
                  viewBox="0 0 16 16"
                  className="size-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d={state === 'passed' ? 'm3 8.5 3.5 3.5L13 4.5' : 'm4 4 8 8m0-8-8 8'} />
                </svg>
              )}
            </span>
            <span>
              {check}
              {(state === 'passed' || state === 'failed') && <span className="sr-only">: {state}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

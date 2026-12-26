const WAVES = [
  { hue: 'var(--color-brand)', d: 'M0 300C180 380 330 250 560 262S940 330 1130 268S1420 250 1600 306' },
  { hue: 'var(--color-data-text)', d: 'M0 520C210 452 360 566 610 540S1010 470 1210 520S1480 560 1600 512' },
  { hue: 'var(--color-quote)', d: 'M0 742C240 690 420 800 700 770S1080 700 1290 744S1500 782 1600 752' },
]

/** One soft wash and three thin waves behind the page. */
export function Backdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
      <div className="absolute inset-0 bg-[radial-gradient(60%_70%_at_20%_20%,var(--wash),transparent_70%)]" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="none" fill="none" className="absolute size-full opacity-25">
        {WAVES.map(({ hue, d }) => (
          <path key={d} d={d} stroke={hue} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  )
}

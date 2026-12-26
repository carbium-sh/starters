// Amounts between what a person types, the base units Carbium counts in, and what the page shows. What the page shows
// follows the visitor's own way of writing numbers, so it can be typed or pasted back.

const locale = () => (typeof window === 'undefined' ? 'en-US' : navigator.language)

/** A number in the visitor's own writing, always with the digits 0 to 9: the ones the field reads. */
export const write = (value: number, options?: Intl.NumberFormatOptions) =>
  value.toLocaleString(locale(), { numberingSystem: 'latn', ...options })

const marks = () => {
  const parts = new Intl.NumberFormat(locale(), { numberingSystem: 'latn' }).formatToParts(1234567.5)
  const mark = (type: string, fallback: string) => parts.find((part) => part.type === type)?.value ?? fallback
  return { point: mark('decimal', '.'), group: mark('group', ',') }
}

// The spaces and apostrophes that group digits come in several shapes; a keyboard has one of each.
const plain = (text: string) => text.trim().replace(/\s/g, ' ').replace(/’/g, "'")
const literal = (mark: string) => plain(` ${mark} `).replace(/[.]/g, '\\.') || ' '

/** Exact: "0.5" SOL becomes "500000000" lamports, with no floating point on the way. */
export function toBaseUnits(amount: string, decimals: number): string {
  const { point, group } = marks()
  const [p, g] = [literal(point), literal(group)]
  const text = plain(amount)
  // First as the visitor's locale writes it: grouped, then ungrouped. Then with a point, unless that reads as a group.
  const parts =
    new RegExp(`^([1-9]\\d{0,2}(?:${g}\\d{2,3})*${g}\\d{3})(?:${p}(\\d*))?$`).exec(text) ??
    new RegExp(`^(\\d*)(?:${p}(\\d*))?$`).exec(text) ??
    /^(\d*)\.(\d*)$/.exec(text)
  const fraction = parts?.[2] ?? ''
  if (!parts || fraction.length > decimals) {
    if (parts) throw new Error(`Use at most ${decimals} decimals.`)
    if (point === '.' && /^\d{1,5},\d{1,5}$/.test(text)) {
      throw new Error(`Use a point for decimals: ${text.replace(',', '.')}`)
    }
    throw new Error(`Use a number like ${write(1234.5)}`)
  }
  const base = (parts[1].replace(/\D/g, '') + fraction.padEnd(decimals, '0')).replace(/^0+/, '')
  if (!base) throw new Error('Enter an amount above 0.')
  if (BigInt(base) > BigInt('18446744073709551615')) throw new Error('This amount is too large.')
  return base
}

/** The way back, as exact, for the field: "500000000" lamports become "0.5", or "0,5" where that is how it is written. */
export function fromBaseUnits(base: string, decimals: number): string {
  const digits = base.padStart(decimals + 1, '0')
  const [whole, fraction] = [digits.slice(0, digits.length - decimals), digits.slice(digits.length - decimals)]
  const kept = fraction.replace(/0+$/, '')
  return kept ? whole + marks().point + kept : whole
}

/** Display only: base units as a rounded number, with more decimals for an amount that six would round away. */
export function formatUnits(amount: string | number, decimals: number): string {
  const units = Number(amount) / 10 ** decimals
  if (units >= 1e12) return write(units, { notation: 'compact', maximumFractionDigits: 1 })
  // A token may name up to 255 decimals. Twenty are all a number has room for, on the page and in Intl.
  const most = Math.min(decimals, units < 0.001 ? 20 : 6)
  if (units > 0 && units < 10 ** -most) return `<${write(10 ** -most, { maximumFractionDigits: most })}`
  return write(units, { maximumFractionDigits: most })
}

/** For a narrow column: rounded to four digits when it is longer than the column takes. */
export function shortUnits(amount: number, decimals: number): string {
  const exact = formatUnits(amount, decimals)
  if (exact.length <= 16) return exact
  const units = amount / 10 ** decimals
  return write(units, { notation: units < 1 ? 'scientific' : 'compact', maximumSignificantDigits: 4 })
}

export const percent = (share: number) =>
  write(share, { style: 'percent', maximumFractionDigits: share < 0.01 ? 2 : share < 0.2 ? 1 : 0 })

export function dollars(value: number): string {
  if (value > 0 && value < 0.01) return `<${dollars(0.01)}`
  return write(value, { style: 'currency', currency: 'USD', ...(value >= 1e9 && { notation: 'compact' }) })
}

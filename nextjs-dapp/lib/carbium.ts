// The only module that reads CARBIUM_KEY. 'server-only' fails the build if a client component imports it, so the key
// stays on the server: the page calls the three routes in app/api, and only they call Carbium with it.
import 'server-only'
import { createCarbium, isCarbiumError, type Carbium, type CarbiumError } from '@carbium/sdk'
import { isAddress } from '@solana/kit'
import { HOW_TO_SET } from '@/lib/api'

const key = () => process.env.CARBIUM_KEY?.trim() || undefined
export const hasKey = () => key() !== undefined

// A visitor waits for the answer, so a call is repeated once at most, and never after a wait of over 2 seconds.
const connect = (apiKey?: string) => createCarbium({ apiKey, retry: { maxAttempts: 2, maxHintMs: 2_000 } })
let keyed: Carbium | undefined
let keyless: Carbium | undefined
export const carbium = () => (keyed ??= connect(key()))

/** What a key that gets no quotes lacks, by the reason Carbium gives. A new account has no Quote module yet. */
const NO_QUOTES: Record<string, string> = {
  MODULE_NOT_ENABLED: 'has no Quote module yet. Add the free one at carbium.sh/modules',
  SCOPE_QUOTE_MISSING: 'lacks the quote scope. Add it to the key at carbium.sh',
}
const KEY_AGAIN_MS = 5 * 60_000 // then the key is tried again: what it lacked may have been added
let refused: { why: string; until: number } | undefined

/**
 * Runs quote, swap or prices with the key or, when the key gets no quotes, without it: Carbium answers these three to
 * anyone, 30 calls a minute per IP address. The notice says so on the page. A wrong key is an error, never passed over.
 */
export async function quotes<T>(work: (carbium: Carbium) => Promise<T>): Promise<{ result: T; notice: string | null }> {
  if (!refused || Date.now() >= refused.until) {
    try {
      return { result: await work(carbium()), notice: null }
    } catch (error) {
      const why = hasKey() && isCarbiumError(error) && error.reason ? NO_QUOTES[error.reason] : undefined
      if (!why) throw error
      refused = { why, until: Date.now() + KEY_AGAIN_MS }
    }
  }
  return {
    result: await work((keyless ??= connect())),
    notice: `For the owner of this app: your Carbium key ${refused.why}. Until then quotes and prices are asked without the key, at the public limit of 30 calls a minute.`,
  }
}

export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The check that refused, for the page's list of checks. */
    readonly check?: 'transaction' | 'simulation',
  ) {
    super(message)
  }
}

export function address(value: unknown, name: string): string {
  if (typeof value !== 'string' || !isAddress(value)) throw new Refusal(400, `${name} must be a Solana address`)
  return value
}

export function baseUnits(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value)) {
    throw new Refusal(400, `${name} must be base units, as a decimal string`)
  }
  return value
}

// A JSON body with these fields and no others: a method name or any extra parameter is refused, never passed on.
export async function fields<K extends string>(request: Request, names: readonly K[]): Promise<Record<K, unknown>> {
  const body: unknown = await request.json().catch(() => null)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new Refusal(400, 'the body must be a JSON object')
  }
  const extra = Object.keys(body).find((name) => !names.includes(name as K))
  if (extra !== undefined) throw new Refusal(400, `unknown field: ${extra.slice(0, 40)}`)
  return body as Record<K, unknown>
}

/** What Carbium says of the pair, the amount or the wallet, by its code or, for a refused build, the code in its data. */
const PLAIN: Record<string, string> = {
  '-32051': 'No route for this amount. Try a smaller one.',
  '-32053': 'No pool can pay this amount. Try a smaller one.',
  '-32054': 'Nothing trades this token now.',
  '-32055': 'No route for this amount fits in one transaction. Try a smaller one.',
  '-32095': 'This quote has expired. Get a new one.',
  lamports_short: 'This wallet does not hold enough SOL for the swap, the network fee and the rent.',
  payer_absent: 'This wallet does not hold enough SOL for the swap, the network fee and the rent.',
  token_short: 'This wallet does not hold enough of the token you pay with.',
  token_account_absent: 'This wallet does not hold the token you pay with.',
  token_frozen: 'The token you pay with is frozen in this wallet.',
}

/** Carbium's refusal in words for the page. */
export function words(error: CarbiumError): string {
  const detail = (error.data as { code?: unknown } | null | undefined)?.code
  const known = PLAIN[String(detail)] ?? PLAIN[String(error.code)]
  if (known) return known
  const wait = error.retryAfterMs ? `in ${Math.ceil(error.retryAfterMs / 1000)} seconds` : 'in a minute'
  if (error.reason === 'PUBLIC_LIMITED') {
    return `The 30 calls a minute that Carbium answers without a key are used up. Try again ${wait}. A free key with the Quote module has a limit of its own.`
  }
  if (error.reason === 'CREDITS_PENDING')
    return 'The credits of this app’s Carbium account are still loading. Try again shortly.'
  if (error.reason === 'FREE_QUOTES_SPENT') {
    return 'This app’s free quotes of this month are used up. Its owner can take a quote plan at carbium.sh/modules, or they start again on the 1st.'
  }
  if (error.reason === 'QUOTES_SPENT')
    return `This app’s quotes of this month are used up, so quotes are slower now. Try again ${wait}.`
  if (error.kind === 'rate_limit') return `This app’s Carbium key is at its rate limit. Try again ${wait}.`
  if (error.kind === 'credits') {
    return 'This app’s Carbium account is out of credits. Its owner can add some or change the plan at carbium.sh.'
  }
  if (error.reason === 'SCOPE_DAS_MISSING') {
    return 'The key in CARBIUM_KEY may not read holdings. Add the das scope to it at carbium.sh.'
  }
  if (error.reason === 'UNKNOWN_KEY' || (error.kind === 'auth' && !error.httpStatus)) {
    return `Carbium does not know the key in CARBIUM_KEY. Copy the whole service key (it starts with c_serv_) from carbium.sh. ${HOW_TO_SET}`
  }
  if (error.kind === 'auth') return 'Carbium refused the key in CARBIUM_KEY. See its state at carbium.sh.'
  if (error.kind === 'transport') return 'Carbium did not answer. Check the connection and try again.'
  return 'Carbium could not answer this one. Get a new quote and try again.'
}

// Every route answers JSON. A refusal Carbium sends with HTTP 200 (no route, a wallet that cannot pay) becomes 422, a
// key the SDK itself turns down 401, and a failed connection 502.
export async function answer(work: () => Promise<object>): Promise<Response> {
  try {
    return Response.json(await work())
  } catch (error) {
    if (error instanceof Refusal) {
      return Response.json({ error: error.message, check: error.check }, { status: error.status })
    }
    if (!isCarbiumError(error)) throw error
    console.error(`Carbium: ${error.message}`) // the page says it in plain words, the log has the request id
    const { httpStatus, kind, code } = error
    const status = httpStatus >= 400 ? httpStatus : httpStatus === 200 ? 422 : kind === 'auth' ? 401 : 502
    return Response.json({ error: words(error), kind, code }, { status })
  }
}

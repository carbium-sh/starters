// The only module that reads CARBIUM_KEY. 'server-only' fails the build if a client component imports it, so the key
// stays on the server: the page calls the three routes in app/api, and only they call Carbium with it.
import 'server-only'
import { createCarbium, isCarbiumError, type Carbium } from '@carbium/sdk'
import { isAddress } from '@solana/kit'

let client: Carbium | undefined
export function carbium(): Carbium {
  const apiKey = process.env.CARBIUM_KEY
  if (!apiKey) throw new Refusal(500, 'set CARBIUM_KEY in .env to a service key (c_serv_...) from carbium.sh')
  return (client ??= createCarbium({ apiKey }))
}

export class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export function address(value: unknown, name: string): string {
  if (typeof value !== 'string' || !isAddress(value)) throw new Refusal(400, `${name} must be a Solana address`)
  return value
}

export function baseUnits(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value)) throw new Refusal(400, `${name} must be base units, as a decimal string`)
  return value
}

// A JSON body with these fields and no others: a method name or any extra parameter is refused, never passed on.
export async function fields<K extends string>(request: Request, names: readonly K[]): Promise<Record<K, unknown>> {
  const body: unknown = await request.json().catch(() => null)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Refusal(400, 'the body must be a JSON object')
  const extra = Object.keys(body).find((name) => !names.includes(name as K))
  if (extra !== undefined) throw new Refusal(400, `unknown field: ${extra.slice(0, 40)}`)
  return body as Record<K, unknown>
}

// Every route answers JSON. A Carbium refusal keeps its HTTP status and code; one it sends with HTTP 200, such as no
// route, becomes 422, and a failed connection 502. The SDK never puts the key in an error.
export async function answer(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await work())
  } catch (error) {
    if (error instanceof Refusal) return Response.json({ error: error.message }, { status: error.status })
    if (!isCarbiumError(error)) throw error
    const status = error.httpStatus >= 400 ? error.httpStatus : error.httpStatus === 200 ? 422 : 502
    return Response.json({ error: error.message, kind: error.kind, code: error.code }, { status })
  }
}

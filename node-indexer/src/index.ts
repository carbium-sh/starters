// Carbon Stream to Postgres: every transaction that touches PROGRAM_ID becomes one row in the transactions table.
import { createCarbium, isCarbiumError } from '@carbium/sdk'
import { CarbiumStream, type ReconnectingStream } from '@carbium/sdk/stream'
import bs58 from 'bs58'
import pg from 'pg'

const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const programId = process.env.PROGRAM_ID || MEMO_PROGRAM
const apiKey = process.env.CARBIUM_KEY ?? ''
// Rows waiting for Postgres. Past this the indexer stops rather than grow without bound.
const MAX_WAITING = 50_000

const SCHEMA = `
create table if not exists transactions (
  signature text primary key,
  slot bigint not null,
  ok boolean not null,
  fee_lamports bigint,
  block_time timestamptz,
  source text not null check (source in ('stream', 'rpc')),
  stored_at timestamptz not null default now()
);
create index if not exists transactions_slot on transactions (slot);`

// A resume can replay a slot, and a backfill overlaps the stream: a signature already stored is skipped.
const INSERT = `
insert into transactions (signature, slot, ok, fee_lamports, block_time, source)
select signature, slot, ok, fee, to_timestamp(block_time), source
from unnest($1::text[], $2::bigint[], $3::boolean[], $4::bigint[], $5::float8[], $6::text[])
  as u(signature, slot, ok, fee, block_time, source)
on conflict (signature) do nothing
returning signature, slot, ok, source`

interface Row {
  signature: string
  slot: string
  ok: boolean
  fee: string | null
  blockTime: number | null
  source: 'stream' | 'rpc'
}

const carbium = createCarbium({ apiKey })
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const waiting: Row[] = []
let live: ReconnectingStream | undefined
let writer: Promise<void> | undefined
let stopError: unknown
let backfillDue = false

function stop(error: unknown): void {
  stopError ??= error
  live?.close()
}

// One writer drains the queue, so onUpdate only pushes and returns.
function wake(): void {
  writer ??= write()
    .catch(stop)
    .finally(() => {
      writer = undefined
      if (stopError === undefined && (backfillDue || waiting.length > 0)) wake()
    })
}

async function write(): Promise<void> {
  while (backfillDue || waiting.length > 0) {
    if (backfillDue) {
      backfillDue = false
      await backfill()
    } else {
      await store(waiting.splice(0, 1000))
    }
  }
}

async function store(rows: Row[]): Promise<number> {
  const column = <K extends keyof Row>(k: K) => rows.map((r) => r[k])
  const args = [column('signature'), column('slot'), column('ok'), column('fee'), column('blockTime'), column('source')]
  const { rows: added } = await db.query<{ signature: string; slot: string; ok: boolean; source: string }>(INSERT, args)
  for (const r of added) if (r.source === 'stream') console.log(`tx ${r.slot} ${r.signature} ${r.ok ? 'ok' : 'failed'}`)
  return added.length
}

// One page of the newest signatures (up to 1000): what happened before the stream started, or while it could not replay.
async function backfill(): Promise<void> {
  const page = await carbium.rpc.getSignaturesForAddress(programId, { limit: 1000, commitment: 'confirmed' })
  const rows = page.map((s): Row => ({ signature: s.signature, slot: String(s.slot), ok: !s.err, fee: null, blockTime: s.blockTime, source: 'rpc' }))
  console.log(`backfill ${page.length} signatures, ${await store(rows)} new`)
}

function describe(error: unknown): string {
  if (isCarbiumError(error)) return `${error.kind}${error.reason ? ` ${error.reason}` : ''}: ${error.message}`
  if (error instanceof Error) return error.message || String((error as { code?: unknown }).code ?? error.name)
  return String(error)
}

// A stop signal ends the stream; the rows already received are written before the exit.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => (live ? live.close() : process.exit(0)))
try {
  // Refuses a missing or malformed CARBIUM_KEY before any connection, and stops when the machine has no CA certificates.
  const stream = await CarbiumStream.connect({ apiKey })
  await db.query(SCHEMA)
  live = stream.subscribeWithReconnect(
    { transactions: { program: { accountInclude: [programId], accountExclude: [], accountRequired: [], vote: false } } },
    {
      onUpdate(update) {
        const tx = update.transaction
        if (!tx?.transaction) return
        if (waiting.length >= MAX_WAITING) return stop(new Error(`${MAX_WAITING} rows are waiting: Postgres is not keeping up`))
        const { signature, meta } = tx.transaction
        waiting.push({ signature: bs58.encode(signature), slot: tx.slot, ok: !meta?.err, fee: meta?.fee ?? null, blockTime: null, source: 'stream' })
        wake()
      },
      onReseed({ lastSlot }) {
        console.log(`reseed after slot ${lastSlot ?? 'none'}`)
      },
      onStatus(event) {
        if (event.type === 'retry') console.log(`retry in ${event.delayMs} ms: ${describe(event.error)}`)
        if (event.type !== 'connected') return
        console.log(`connected${event.fromSlot ? ` from slot ${event.fromSlot}` : ''}, indexing ${programId}`)
        // A connection that did not resume (the first, one after a reseed, or a retry before any update) backfills.
        // It runs once the stream is live, so the page overlaps the stream and nothing falls between them.
        if (event.fromSlot === undefined) {
          backfillDue = true
          wake()
        }
      },
    },
  )
  await live.done
} catch (error) {
  stopError ??= error
}
while (writer) await writer
await db.end()
if (stopError !== undefined) {
  console.error(`stopped: ${describe(stopError)}`)
  process.exit(1)
}
process.exit(0)

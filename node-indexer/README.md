# Node indexer

Streams every transaction that touches one program from Carbon Stream into Postgres, and backfills over RPC at start
and after a gap.

## You need

- Docker with Compose, or Node 24 or newer and a Postgres you can reach.
- A Carbium service key (`c_serv_…`) with the `grpc` and `rpc` scopes (the backfill calls `getSignaturesForAddress`
  over RPC), from the dashboard at carbium.sh.
- The DEV plan or above. FREE is refused: it has no streams.

## Run it

```sh
npm create carbium-app@latest my-indexer -- --template node-indexer
cd my-indexer
```

Or clone the repo and `cd starters/node-indexer`. Then put your key in `.env`:

```sh
cp .env.example .env    # write your key after CARBIUM_KEY=
docker compose up --build
```

Without Docker, set `DATABASE_URL` in `.env` (empty means Postgres on localhost), then:

```sh
npm install
npm start
```

Sample output (signatures shortened):

```
connected, indexing MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr
backfill 1000 signatures, 1000 new
tx 381204417 3vTq…9xKd ok
tx 381204419 5Hn2…Rw7c failed
```

With no key it stops before connecting, with exit code 1:

```
stopped: auth: apiKey must be the full service key (c_serv_…) with the grpc scope
```

Read the rows:

```sh
docker compose exec db psql -U postgres -c 'select slot, signature, ok, source from transactions order by slot desc limit 10'
```

## How it works

| File | What it does | Carbium call |
|---|---|---|
| `src/index.ts` | Creates the `transactions` table. Opens one stream for the program's transactions. `onUpdate` only queues a row; one writer stores the queue in batches. After the first connection, and after every reconnect that does not resume from a slot, it backfills one page of signatures. | Carbon Stream `Subscribe` (transactions with `accountInclude`), `getSignaturesForAddress` |
| `compose.yaml` | Postgres on an internal network with no published port, plus the indexer. | none |
| `Dockerfile` | The indexer on `node:24-slim`, with the CA certificates the stream client needs. | none |
| `.env.example` | The variable names. | none |

Each row is keyed on its signature and written with `on conflict do nothing`. A resume after a dropped connection can
replay a slot, and a backfill overlaps the stream; both copies are skipped. Rows from the stream carry the fee. Rows
from a backfill carry the block time and have `source = 'rpc'`.

The SDK resumes from the last slot when the stream can still replay it. When it cannot, or when no transaction has
arrived yet to resume from, the indexer backfills once the stream is live again, so the page overlaps the stream.

## Change it

| Variable | Meaning |
|---|---|
| `CARBIUM_KEY` | Your service key. Read from the environment or `.env`. |
| `PROGRAM_ID` | The program (or any account) to index. Empty means the Memo program. |
| `DATABASE_URL` | Postgres to write to. Compose sets it for you. |

To update the SDK: `npm install @carbium/sdk@latest`. Once this folder is its own repository on GitHub, Dependabot
checks its packages weekly and opens a pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- Opening the stream costs 25 credits. A stream that delivers nothing is not charged.
- Data costs 20 credits per MiB the indexer reads.
- Each backfill is one `getSignaturesForAddress` call, 55 credits. It runs at start and after each reconnect that does
  not resume; during an outage before the first transaction, that is once per reconnect attempt.
- DEV allows 5 streams at once per account, across all its keys. The indexer holds one.
- A backfill reads only the newest 1000 signatures. A longer gap leaves the older ones out.
- Rows are written as soon as their slot is processed. A transaction in a slot that is later dropped stays in the table.
- If more than 50,000 rows wait for Postgres, the indexer stops with exit code 1. Compose restarts it up to 3 times.

## What it never does

It holds no private key, and it never signs or sends a transaction. It only reads. The key is never printed, never
written to the database and never copied into the image (`.dockerignore` leaves out `.env`).

## License

MIT

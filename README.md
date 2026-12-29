# Carbium starters

Six small projects that each do one real thing on Carbium's Solana services, ready to copy and change. Each folder is
a project of its own: it installs and runs by itself, with its own README.

Get a free key at [carbium.sh](https://carbium.sh). [API docs](https://carbium.sh/docs) | [SDKs and tools](https://carbium.sh/sdk) | [Plans](https://carbium.sh/pricing.md)

| Starter | What it does | Language | Plan |
| --- | --- | --- | --- |
| [nextjs-dapp](nextjs-dapp) | An app you can deploy to Vercel ([live demo](https://carbium-solana-app.vercel.app)): a live quote for anyone, a connected wallet's SOL and tokens in USD, and an unsigned swap the server builds and the wallet signs and sends. | TypeScript, Next.js | FREE |
| [node-indexer](node-indexer) | Streams every transaction that touches one program from Carbon Stream into Postgres, with a backfill over RPC at start and after a gap. | TypeScript | DEV |
| [rust-stream](rust-stream) | Prints each slot, and each transaction that touches the accounts you watch, from Carbon Stream as one JSON line. | Rust | DEV |
| [python-pipeline](python-pipeline) | Loads a wallet's transaction history into SQLite and a CSV, adding only what is new on each run. | Python | FREE |
| [webhook-receiver](webhook-receiver) | Receives Carbium webhook deliveries, checks each signature over the raw body, answers 200 and logs one line per transaction. | Go | DEV |
| [wallet-notifier](wallet-notifier) | Posts one Discord or Slack line for each transaction and each coin payment of up to 3 wallets you watch over a WebSocket. | Python | FREE |

The plan is the one your key needs for the first call. Every call goes to mainnet.

## Start one

```sh
npm create carbium-app@latest my-app -- --template node-indexer
```

With pnpm or bun:

```sh
pnpm create carbium-app my-app --template node-indexer
bun create carbium-app my-app --template node-indexer
```

pnpm 11 and later take a new release only after a day; `--config.minimum-release-age=0` after `pnpm` skips the wait.

npm needs the `--` before `--template`. Leave the template out in a terminal and it asks. It copies the starter into a
new, empty folder and prints the next steps: copy `.env.example` to `.env`, set your key, install and run. It never
installs, runs git or writes a key.

Or clone the repo and work in one folder:

```sh
git clone https://github.com/carbium-sh/starters
cd starters/node-indexer
```

Your service key (`c_serv_...`) is on the [carbium.sh](https://carbium.sh) dashboard.

## No key in here

Nothing in this repo holds a key. Each starter reads its key from the environment or from a `.env` file, and its
`.gitignore` keeps `.env` out of git. `.env.example` lists the names with every value left empty. No starter holds a
private key, signs or sends for you: a swap comes back as one unsigned transaction for your own wallet.

## How each starter is checked

`scripts/prove.sh <starter>` runs a starter the way you would, in fresh containers from the image its `starter.json`
names. It installs, runs the first command with no key and with a made-up key (both must be refused, and the made-up
key must never be printed), runs it with a real key when `CARBIUM_KEY` is set, and checks that a `.env` holding a key
stays out of `git add`. The webhook receiver also gets a delivery the script signs itself, which it must accept, and
the same delivery with one byte changed, which it must refuse. `--create` does the same on what `npm create carbium-app` makes. `--door standin` sends the
calls to a local stand-in that refuses every key. CI runs it for every starter on each change.

## License

MIT

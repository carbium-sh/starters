# Rust stream

Prints each slot, and each transaction that touches the accounts you watch, from Carbon Stream as one JSON line on
stdout.

## You need

- Rust 1.89 or newer. Nothing else to install: the stream protos build with a bundled `protoc`.
- The system CA certificates (the `ca-certificates` package on Debian and Ubuntu). The stream client checks the
  server against them.
- A Carbium service key (`c_serv_…`) with the grpc scope, from the dashboard at carbium.sh.
- The DEV plan or above. FREE is refused: it has no streams.

## Run it

```sh
npm create carbium-app@latest my-stream -- --template rust-stream
cd my-stream
```

Or clone the repo and `cd starters/rust-stream`. Then:

```sh
cp .env.example .env    # write your key after CARBIUM_KEY=
cargo run
```

Sample output (signature shortened):

```
{"type":"slot","slot":381204417,"parent":381204416}
{"type":"tx","slot":381204417,"signature":"3vTq…9xKd","ok":true,"fee":5000}
{"type":"slot","slot":381204418,"parent":381204417}
```

Status lines (`connected`, `retry in …`) go to stderr, so stdout stays JSON: `cargo run | jq`. With no key it stops
before connecting, with exit code 1:

```
stopped: auth: api_key must be the full service key (c_serv_…) with the grpc scope
```

## How it works

| File | What it does | Carbium call |
|---|---|---|
| `src/main.rs` | Connects, opens one stream with a slots filter and a transactions filter on `ACCOUNTS`, and prints one line per slot, per transaction and per reseed. | Carbon Stream `Subscribe` (slots, transactions with `account_include`) |
| `Cargo.toml` | The `carbium` crate with the `stream` feature, plus tokio, serde_json, bs58 and dotenvy. | none |
| `.env.example` | The variable names. | none |

The crate's `subscribe_with_reconnect` reconnects on its own and resumes from the last slot when the stream can still
replay it. A resume can replay a slot you already saw: dedupe on slot and signature. When the stream cannot replay
what it missed, the program prints `{"type":"reseed","last_slot":…}`. Re-read that range over RPC
(`getSignaturesForAddress`) if you need it, in a spawned task so the stream keeps being read.

A key, plan or request refusal stops the stream: the program prints `stopped: …` to stderr and exits with code 1.

## Change it

| Variable | Meaning |
|---|---|
| `CARBIUM_KEY` | Your service key. Read from the environment or `.env`. |
| `ACCOUNTS` | Comma-separated accounts or programs to watch. Empty means the Memo program. |

To update the SDK: `cargo update -p carbium`. Once this folder is its own repository on GitHub, Dependabot checks its
packages weekly and opens a pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- Opening the stream costs 25 credits. A stream that delivers nothing is not charged.
- Data costs 20 credits per MiB the program reads.
- DEV allows 5 streams at once per account, across all its keys. The program holds one.
- Updates wait in a queue of 32. A reader that takes nothing for 10 s is cut, so keep slow work off the loop.

## What it never does

It holds no private key, and it never signs or sends a transaction. It only reads. The key is never printed.

## License

MIT

# Python data pipeline

Loads a wallet's transaction history into a SQLite file and a CSV: the slot, time, status, fee and SOL change of each
transaction. Each run adds only what is new, then exits.

## You need

- Python 3.11 or newer.
- A Carbium service key (`c_serv_…`) with the `rpc` scope, from the dashboard at [carbium.sh](https://carbium.sh).
- The FREE plan is enough.
- Scope: one wallet per run, and its last 30 days at most: that is how far back `getSignaturesForAddress` reaches.

## Run it

```sh
npm create carbium-app@latest my-pipeline -- --template python-pipeline
cd my-pipeline
# or: git clone https://github.com/carbium-sh/starters && cd starters/python-pipeline
python3 -m venv .venv && . .venv/bin/activate    # Debian and Ubuntu: sudo apt install python3-venv first
pip install -r requirements.txt
cp .env.example .env    # put your key after CARBIUM_KEY=
python pipeline.py
```

It prints one JSON line and exits:

```
{"wallet": "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", "added": 10, "waiting": 0, "rows": 10, "gap": false, "database": "history.db", "csv": "history.csv"}
```

Run it again later to add the transactions that came since. Read the rows with any SQLite tool:

```sh
sqlite3 history.db "select slot, status, fee_lamports, sol_change_lamports from history order by slot desc limit 5"
```

`history.csv` holds the same rows, with the time in UTC and the SOL change in SOL. Without a key the script prints
`set CARBIUM_KEY to your c_serv_ key` and exits 2. A refused call prints its status, code and message as one JSON
line and exits 1.

## How it works

| File | What it does | Carbium call |
|---|---|---|
| `pipeline.py` | Finds the newest stored transaction, lists the newer ones, reads each, stores one row per transaction, writes the CSV and prints a summary | `getSignaturesForAddress` (with `until` after the first run), `getTransaction` with `maxSupportedTransactionVersion: 1` |
| `requirements.txt` | The one dependency, `carbium` | |
| `.env.example` | The variable names; copy it to `.env` | |

The first run starts the history with the latest `LIMIT` transactions. Each later run lists the signatures after the
newest stored one (up to 5 pages of 1,000), stores the oldest `LIMIT` of them, and leaves the rest for the next run:
`waiting` says how many. `gap: true` means more than 5,000 transactions came between two runs, and the older ones
among them were skipped.

The SOL change is the wallet's balance after the transaction minus its balance before, read at the wallet's place in
the account keys, lookup table addresses included. The fee is the transaction's fee, paid by its first signer. A
transaction the service no longer holds is stored with its slot, time and status, and an empty fee and change.

## Change it

| Variable | Default | What it sets |
|---|---|---|
| `CARBIUM_KEY` | none | Your service key, from the environment or `.env` |
| `WALLET` | an example wallet | The wallet whose history is read |
| `LIMIT` | `10` | How many transactions one run reads |

To update the SDK: `pip install -U -r requirements.txt`. Once this folder is its own repository on GitHub, Dependabot
checks its packages weekly and opens a pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- Each `getSignaturesForAddress` page and each `getTransaction` costs 1 credit. A first run with `LIMIT` 10 makes
  11 calls, 11 credits.
- On FREE each of the two methods runs at about one call every 4 seconds per account, after a burst of about 20
  calls. The client waits and tries again by itself when it is asked to slow down.
- `getTransaction` ends at the ledger's first available block, so the oldest rows may come without a fee.

## What it never does

It only reads. It holds no private key, signs nothing and sends nothing. It never prints your key. It runs once and
exits: no loop, no timer, no cron.

## Licence

MIT

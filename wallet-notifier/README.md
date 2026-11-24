# Wallet notifier

Posts one Discord or Slack line for each transaction of the wallets you watch, with a link to the transaction.

## You need

- Python 3.11 or newer.
- A Carbium service key (`c_serv_…`) with the `rpc` and `ws` scopes, from the dashboard at [carbium.sh](https://carbium.sh).
- The FREE plan is enough.
- A Discord or Slack incoming webhook URL, if you want the lines in a chat. Without one, they are printed.
- Scope: your own wallets, 10 at most. FREE holds 10 subscriptions per account, across all its keys.

## Run it

```sh
npm create carbium-app@latest my-notifier -- --template wallet-notifier
cd my-notifier
# or: git clone https://github.com/carbium-sh/starters && cd starters/wallet-notifier
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env    # put your key after CARBIUM_KEY=, your wallets after WATCH_ADDRESSES=
python notifier.py
```

It prints each wallet's balance when it starts, then one line per transaction until you stop it with Ctrl-C:

```
watching 5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9 12.345678901 SOL at slot 381234567
5tzF…uAi9 ok at slot 381234570: https://solscan.io/tx/<signature>
```

Without a key it prints `set CARBIUM_KEY to your c_serv_ key` and exits 2. A refused key prints its status, code and
message as one JSON line and exits 1.

## How it works

| File | What it does | Carbium call |
|---|---|---|
| `notifier.py` | Opens one WebSocket, subscribes once per wallet, reads the starting balances, posts one line per transaction | `logsSubscribe` with `mentions` (one wallet each), `getBalance`, `getSignaturesForAddress` after a reconnect |
| `requirements.txt` | `carbium` and `httpx` | |
| `.env.example` | The variable names; copy it to `.env` | |

A transaction that touches two of your wallets is posted once. The socket client reconnects by itself and subscribes
again. The server keeps nothing for you while the socket is away, so after each reconnect the notifier reads each
wallet's signatures since the last one it saw before the drop, and posts the ones it missed.

Lines go to the chat one at a time, in the order they came. When the chat answers 429, the notifier waits the
`Retry-After` the chat sends, then tries again; after 5 tries it drops that line and says so.

## Change it

| Variable | Default | What it sets |
|---|---|---|
| `CARBIUM_KEY` | none | Your service key, from the environment or `.env` |
| `WATCH_ADDRESSES` | an example wallet | 1 to 10 wallets, comma separated |
| `NOTIFY_URL` | none | A Discord or Slack incoming webhook URL. Discord gets `{"content": line}`, others `{"text": line}` |

`NOTIFY_URL` holds the chat webhook's token: keep it in the environment or `.env`, never in code. The notifier never
prints it.

To update the SDK: `pip install -U -r requirements.txt`. Once this folder is its own repository on GitHub, Dependabot
checks its packages weekly and opens a pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- Each subscription costs 25 credits when it is accepted, again after each reconnect, plus 20 credits per MiB the
  socket delivers.
- `getBalance` costs 1 credit per wallet at start. A catch-up after a reconnect costs 55 credits per wallet and reads
  at most 100 signatures each.
- FREE allows 5 connections and 10 subscriptions per account. A busy wallet can fill a chat channel quickly.

## What it never does

No prices and no USD values. No timer and no polling: each line comes from a transaction the socket reported. It
holds no private key, signs nothing and sends nothing on chain. It never prints your key.

## Licence

MIT

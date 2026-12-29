# Wallet notifier

Posts one Discord or Slack line for each transaction of the wallets you watch, and for each coin that comes in or goes
out, with a link to the transaction. A payment in USDC is told also when it names only the wallet's USDC account, as most do.

## You need

- Python 3.11 or newer.
- A Carbium service key (`c_serv_…`) with the `rpc`, `das` and `ws` scopes, from the dashboard at [carbium.sh](https://carbium.sh).
- The FREE plan is enough.
- A Discord or Slack incoming webhook URL, if you want the lines in a chat. Without one, they are printed.
- Scope: your own wallets, 3 at most. Each takes three subscriptions, and FREE holds 10 per account, across all its keys.
  On a larger plan raise `MAX_WALLETS` at the top of `notifier.py`: three subscriptions for each wallet, out of 5,000 on
  DEV, 20,000 on BUSINESS and 50,000 on PRO, and at most 1,000 on one connection, which is all the notifier opens.

## Run it

```sh
npm create carbium-app@latest my-notifier -- --template wallet-notifier
cd my-notifier
# or: git clone https://github.com/carbium-sh/starters && cd starters/wallet-notifier
python3 -m venv .venv && . .venv/bin/activate    # Debian and Ubuntu: sudo apt install python3-venv first
pip install -r requirements.txt
cp .env.example .env    # put your key after CARBIUM_KEY=, your wallets after WATCH_ADDRESSES=
python notifier.py
```

It prints each wallet's balance when it starts, then one line per transaction until you stop it with Ctrl-C:

```
watching 5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9 12.345678901 SOL at slot 381234567
5tzF…uAi9 ok, +25 USDC at slot 381234570: https://solscan.io/tx/<signature>
5tzF…uAi9 ok, -5.5 USDC, +1,234,500 DezX…B263 at slot 381234610: https://solscan.io/tx/<signature>
5tzF…uAi9 failed at slot 381234655: https://solscan.io/tx/<signature>
```

Only USDC and USDT are called by name. Every other coin shows its mint, since anyone can call a coin USDC. SOL that moves
has no amount in the line. A few coins, stock tokens among them, set a multiplier in their mint: the line shows the amount
before it, a wallet app after it.

Without a key it prints `set CARBIUM_KEY to your c_serv_ key` and exits 2. A refused key prints its status, code and
message as one JSON line and exits 1.

## How it works

| File | What it does | Carbium call |
|---|---|---|
| `notifier.py` | Opens one WebSocket, hears each transaction that names a wallet and each change of a coin it holds, posts one line per transaction | `logsSubscribe` with `mentions`, `programSubscribe` on both token programs filtered by owner, `getSignaturesForAddress` and `getTransaction` for what is behind a coin's change, `getTokenAccounts` and `getBalance` at the start |
| `requirements.txt` | `carbium` and `httpx` | |
| `.env.example` | The variable names; copy it to `.env` | |

A transaction that touches two of your wallets is posted once, with what it did to the first of them. The amounts are the
ones the transaction itself carries. A line waits up to three seconds for them and then goes out without. When the
transaction behind a change cannot be found, the line links the coin's account.

The socket client reconnects by itself and subscribes again. The server keeps nothing for you while the socket is away, so
after each reconnect the notifier reads each wallet's signatures since the last one it saw before the drop, and the coins
whose amount is another than before, and posts what it missed. A coin that came in and left again meanwhile is told by the
transaction that sent it.

Lines go to the chat one at a time, in the order they came. When the chat answers 429, the notifier waits the
`Retry-After` the chat sends, then tries again; after 5 tries it drops that line and says so.

## Change it

| Variable | Default | What it sets |
|---|---|---|
| `CARBIUM_KEY` | none | Your service key, from the environment or `.env` |
| `WATCH_ADDRESSES` | an example wallet | 1 to 3 wallets, comma separated |
| `NOTIFY_URL` | none | A Discord or Slack incoming webhook URL. Discord gets `{"content": line}`, others `{"text": line}` |

`NOTIFY_URL` holds the chat webhook's token: keep it in the environment or `.env`, never in code. The notifier never
prints it.

To update the SDK: `pip install -U -r requirements.txt`. Once this folder is its own repository on GitHub, Dependabot
checks its packages weekly and opens a pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- Listening costs 21 credits per wallet at the start and again after each reconnect (1 for `logsSubscribe`, 10 for each
  `programSubscribe`), plus 20 credits per MiB the socket delivers.
- Reading a wallet's coins costs 1 credit per 1,000 of them, at the start and after each reconnect. A wallet with more than
  10,000 coin accounts is refused.
- A coin that changes costs 2 credits: one look for its transaction, one to read it. FREE answers 20 of each at once and
  then one every four seconds, so on a busy wallet lines come later and some without amounts.
- After a reconnect it reads at most 100 signatures of each wallet and of each coin that changed.
- Wrapped SOL is left out: it comes and goes inside swaps, and those name the wallet.
- FREE allows 5 connections and 10 subscriptions per account. A busy wallet can fill a chat channel quickly.

## What it never does

No prices and no USD values. No timer and no polling: each line comes from a transaction the socket reported. It
holds no private key, signs nothing and sends nothing on chain. It never prints your key.

## Licence

MIT

# Next.js dapp

A Next.js page that connects a browser wallet, shows what it holds with USD values, quotes a swap, and has the server
build the unsigned transaction that the wallet signs and sends.

## You need

- Node.js 22.12 or newer.
- A Carbium service key (`c_serv_...`) from the dashboard at [carbium.sh](https://carbium.sh). The FREE plan works.
- The free Quote plan on the account (dashboard, MODULES), for prices, quotes and swaps.
- The key's scopes: `das` and `quote`. The routes call nothing else.
- A browser wallet that supports Wallet Standard and can sign and send transactions.

## Run it

Create the app, or clone the repository:

```sh
npm create carbium-app@latest my-app -- --template nextjs-dapp
cd my-app
# or
git clone https://github.com/carbium-sh/starters && cd starters/nextjs-dapp
```

Install, set the key, and start it:

```sh
npm install
cp .env.example .env      # then set CARBIUM_KEY in .env
npm run dev
```

Open http://localhost:3000 and connect your wallet. Each route also answers a plain request:

```sh
curl -s 'http://localhost:3000/api/portfolio?owner=<your wallet address>'
# {"lamports":...,"solUsd":...,"tokens":[{"mint":"...","symbol":"...","balance":...,"decimals":...,"usd":...}],"others":...,"cut":...,"unpriced":...}
```

Without a key every route answers HTTP 500 with:

```json
{"error":"set CARBIUM_KEY in .env to a service key (c_serv_...) from carbium.sh"}
```

## How it works

The browser talks only to this app's own routes. The routes hold the key and make the Carbium calls.

| File | What it does | Carbium call |
|---|---|---|
| `app/page.tsx` | Connects a wallet, lists its holdings, quotes, hands the built transaction to the wallet, shows the signature | none; token logos come from the keyless token API |
| `app/api/portfolio/route.ts` | `GET ?owner=`: SOL, held tokens and their USD values | `das.getAssetsByOwner` with `showFungible` and `showNativeBalance`, then one `quote.prices` |
| `app/api/quote/route.ts` | `POST {inputMint, outputMint, amount}`: one quote, valid for 30 seconds | `quote.quote` |
| `app/api/swap/route.ts` | `POST {quoteId, userPubkey}`: one unsigned transaction for that wallet | `quote.swap`, once per request |
| `lib/slippage.ts` | The slippage the route asks for and the page checks | none |
| `lib/carbium.ts` | Reads `CARBIUM_KEY`, checks input, turns errors into JSON | none |
| `app/layout.tsx` | The page shell and its CSS | none |

The key stays on the server. `lib/carbium.ts` is the only file that reads it, and it imports `server-only`, so the
build fails if browser code imports it. The variable has no `NEXT_PUBLIC_` prefix, so Next.js never puts it in the
browser bundle.

Each route makes fixed calls. It takes only the fields listed above and refuses any other field with HTTP 400, so a
request cannot name a JSON-RPC method. There is no general RPC route and no send route.

The page takes a quote only when it is for the pair, amount and slippage it asked for, and drops it after 30 seconds
or when you change the form. It sends the quote id and the connected address to `/api/swap`, and checks the
transaction that comes back against the quote: your wallet as the only signer, no more input, no lower minimum and no
added instruction. If anything differs, the wallet never opens. The bytes do not show who owns the account that
receives the output, so read the balance changes in your wallet's prompt. Otherwise the wallet shows it, signs it and
sends it through its own connection, and the page shows the signature. A rejected prompt sends nothing. Press Reload
to read the balances again once the transaction lands.

This runs on Solana mainnet with real funds. A quote is valid for 30 seconds. When it expires, quote again; never sign
an old transaction again.

## Change it

| Variable | What it sets |
|---|---|
| `CARBIUM_KEY` | Your service key. Read only by the server routes. Required. |

The pair is `PAIR` in `app/page.tsx` and the slippage is `SLIPPAGE_BPS` in `lib/slippage.ts`.

When you deploy the app, its routes are public: anyone who can reach them spends your key's budget. Limit the key to
the `das` and `quote` scopes, and set `CARBIUM_KEY` in your host's environment settings. A FREE account holds one live
key, so on FREE the deployed app uses that key. A separate key for each deployment needs a plan that allows more keys
(DEV allows 5).

To update the SDK: `npm install @carbium/sdk@latest`. Once this folder is its own repository on GitHub, Dependabot
checks its packages weekly and opens a pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- One wallet read costs 1 credit (`getAssetsByOwner`). The SOL balance it adds costs nothing. DAS calls on FREE run at
  up to 3 a second per account.
- `prices`, `quote` and `swap` cost no credits. Each counts as one quote on the account's quote plan. The free quote plan
  allows 10 a second per account, with at most 8 in flight per key.
- FREE keys and free quote calls also share 20 requests a second per client network. For a deployed app, that is the
  server's network.
- `prices` is a table rebuilt about every 5 seconds and cached for 1 second. This app calls it once per wallet read.
- The token API is keyless and allows 300 requests a minute per client.
- A swap carries a 5 bps router fee inside the transaction. The wallet also pays the network fee, the priority fee and
  the rent for any token account the swap creates.

Full details: https://carbium.sh/skill.md.

## What it never does

- Hold, ask for or use a private key. The wallet is the only signer.
- Sign or send a transaction itself. The wallet does both after you approve.
- Put the key in the browser, a URL or a log.
- Forward a JSON-RPC method named in a request.
- Retry a swap build, refresh prices or balances on a timer, or trade on its own.

## License

MIT.

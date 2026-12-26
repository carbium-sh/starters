# Carbium Solana app

A Next.js app that shows a live Solana quote to anyone, lists what a connected wallet holds in USD, and builds a swap on
the server that is checked three times before the wallet opens. The visitor's own wallet signs and sends it; the app
holds no private key.

![Carbium Solana app](public/og-image.png)

**It runs on Solana mainnet with real funds.** Try it with a small amount.

## Deploy to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcarbium-sh%2Fstarters%2Ftree%2Fmain%2Fnextjs-dapp&project-name=carbium-solana-app&repository-name=carbium-solana-app&env=CARBIUM_KEY&envDescription=A%20free%20service%20key%20from%20carbium.sh%20%28c_serv_...%29&envLink=https%3A%2F%2Fcarbium.sh&demo-title=Carbium%20Solana%20app&demo-description=Live%20Solana%20quotes%2C%20wallet%20holdings%20in%20USD%20and%20swaps%20that%20your%20own%20wallet%20signs.&demo-url=https%3A%2F%2Fcarbium-solana-app.vercel.app&demo-image=https%3A%2F%2Fraw.githubusercontent.com%2Fcarbium-sh%2Fstarters%2Fmain%2Fnextjs-dapp%2Fpublic%2Fog-image.png)

Vercel asks for one value, `CARBIUM_KEY`: a free service key (`c_serv_...`) from [carbium.sh](https://carbium.sh). Paste
it and the app is live at your own address.

A new account's key works as it is. Add the free Quote module at [carbium.sh/modules](https://carbium.sh/modules) when you
want a quote limit of your own: until then the app asks for quotes without the key, at the public limit of 30 calls a
minute, and says so on the page.

Before you share the link, set `SOLANA_RPC_URL` to an RPC of your own. The default is Solana's public endpoint, which is
rate limited and may refuse a busy server, and no swap reaches the wallet without its answer.

## Run it locally

You need Node.js 22.12 or newer.

```sh
npm create carbium-app@latest my-app -- --template nextjs-dapp
cd my-app
npm install
cp .env.example .env      # then set CARBIUM_KEY in .env
npm run dev
```

Open http://localhost:3000. It also runs without a key: quotes and swaps work at the public limit, and holdings stay
empty. To go past the quote, connect a browser wallet that supports Wallet Standard and can sign and send.

## How it works

The browser talks to three routes of this app, and loads token logos from Carbium's token API at `tokens.carbium.io`,
which needs no key. The routes hold the key and make the Carbium calls. Each takes only the fields listed here and refuses
any other with HTTP 400.

| File                           | What it does                                                                                                                        | Carbium method                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `app/api/quote/route.ts`       | `POST {inputMint, outputMint, amount}`: one quote, valid for 30 seconds                                                             | `quote`                           |
| `app/api/swap/route.ts`        | `POST {quoteId, userPubkey, inputMint, outputMint, srcAmountIn, minAmountOut}`: one unsigned transaction for that wallet, simulated | `swap`, once per request          |
| `app/api/portfolio/route.ts`   | `GET ?owner=`: SOL, tokens and their USD values                                                                                     | `getAssetsByOwner`, then `prices` |
| `components/quote-card.tsx`    | The quote, its 30 second limit, the checks and the hand-over to the wallet                                                          | none                              |
| `components/holdings-card.tsx` | The holdings, highest value first                                                                                                   | none                              |
| `lib/quote.ts`                 | The pair, the slippage, exact amounts and two of the three checks                                                                   | none                              |
| `lib/simulate.ts`              | One simulation on the RPC in `SOLANA_RPC_URL`                                                                                       | none                              |
| `lib/carbium.ts`               | Reads the key, and puts Carbium's refusals into words                                                                               | none                              |
| `lib/limit.ts`                 | The limit per visitor                                                                                                               | none                              |
| `lib/wallet.ts`                | Finds and connects wallets on mainnet                                                                                               | none                              |

The key stays on the server. `lib/carbium.ts` is the only file that reads it, and it imports `server-only`, so the build
fails if browser code imports it.

### The three checks before you sign

If one of them fails, the page says why and the wallet does not open.

1. **The quote** is for the pair you asked for, takes no more than your amount, and its minimum is within your slippage.
2. **The transaction's bytes**: your wallet is the only signer, the amounts are the quote's, and there is no instruction
   a swap does not need. The bytes do not show which token accounts are paid from and to.
3. **One simulation on an RPC that is not Carbium's**, which shows that: your balance of the output token rises by at
   least the minimum, the input token falls by no more than the quote says, and no other token falls. For SOL this leaves
   out the network fee, up to 0.001 SOL of rent for each account the transaction opens, whoever owns it, and, unless SOL
   is what you receive, up to 0.001 SOL for charges of the exchanges on the route.

They hold the transaction to the quote. They do not tell you whether its price is fair, and a simulation shows one moment
only, so read the balance changes in your wallet's own prompt. After 30 seconds the quote expires and the button asks for
a new one. Nothing is repeated on a timer.

## Change it

| Variable         | What it sets                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| `CARBIUM_KEY`    | Your service key, with the `das` and `quote` scopes. Read by the server only.                                        |
| `SOLANA_RPC_URL` | The RPC that simulates a swap before the wallet opens. Any but Carbium's, which is refused. Read by the server only. |

Set both in the project's environment variables on Vercel, then redeploy, or in `.env` on your computer. Never give them a
name that starts with `NEXT_PUBLIC_`: Next.js puts those in the browser bundle.

- The pair is `TOKENS` and the slippage `SLIPPAGE_BPS` (50 is 0.5%), both in `lib/quote.ts`.
- The colours are in `app/globals.css`, the title and description in `app/layout.tsx`, the share picture is
  `public/og-image.png`.
- On a host other than Vercel, put your address in `metadataBase` in `app/layout.tsx`, so shared links find the picture.
- `npm run lint`, `npm run typecheck` and `npm run format` check your changes.

Every package is pinned to one version, since the checks before signing live in `@carbium/sdk`. Once this folder is its own
repository on GitHub, Dependabot opens a weekly pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- Carbium takes a router fee of 0.05% inside the transaction, already in the amounts shown. The wallet also pays the
  network fee, the priority fee and the rent for any token account the swap opens.
- `quote`, `swap` and `prices` cost no credits. The free Quote module allows 10 a second per account. Free callers on one
  network share 20 requests a second.
- One holdings read costs 1 credit. A free account makes up to 3 a second.
- Holdings show the first 1,000 assets, with USD values for the first 64 mints. The page says when a list is cut.
- The routes are public, so visitors spend your key's budget. Each answers 10 requests a minute per IP address and 60 in
  all. `lib/limit.ts` counts in one server's memory, and Vercel runs several, so this slows abuse and does not stop it: for
  a busy site put your own sign-in or a firewall rule in front.

Full details: [carbium.sh/skill.md](https://carbium.sh/skill.md).

## Licence

MIT, see [LICENSE](LICENSE). The grid background, the theme toggle, the wallet button and the colours derive from the
Solana Foundation's MIT templates, whose notice is kept there.

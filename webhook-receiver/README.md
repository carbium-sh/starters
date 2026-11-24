# Go webhook receiver

Receives Carbium webhook deliveries, checks each signature over the raw body, answers 200 and logs one JSON line per
transaction.

## You need

- Go 1.26 or newer.
- A Carbium account on the DEV plan or above: FREE accounts cannot create webhooks.
- A webhook on that account, and its `whsec_` secret, which is shown once, when you create it.
- A public HTTPS address on port 443 that reaches this receiver. Carbium does not deliver to an IP address.
- Scope: the deliveries of the webhooks that share this secret.

## Run it

```sh
npm create carbium-app@latest my-receiver -- --template webhook-receiver
cd my-receiver
# or: git clone https://github.com/carbium-sh/starters && cd starters/webhook-receiver
go mod tidy && go build
cp .env.example .env    # put the webhook's secret after CARBIUM_WEBHOOK_SECRET=
./carbium-webhook-receiver
```

It prints `listening on :8080, POST /webhooks/carbium` and waits. Point a webhook at your public address, from the
dashboard's Webhooks tab or with the carbium CLI and a full-access account key:

```sh
carbium webhooks create --key-id <service key id> --url https://<your host>/webhooks/carbium \
  --address <wallet> --secret-file ~/carbium-webhook-secret --allow-writes
CARBIUM_WEBHOOK_SECRET="$(cat ~/carbium-webhook-secret)" ./carbium-webhook-receiver
carbium webhooks test <webhook id> --allow-writes
```

Each delivery logs one line per transaction, and the test event logs one with `"test":true`:

```
{"blockTime":1763800000,"ok":true,"signature":"1111…1111","slot":0,"test":true,"truncated":false,"webhookId":"evt_test_…"}
```

Without the secret it prints `set CARBIUM_WEBHOOK_SECRET …` and exits 2.

## How it works

| File | What it does | Carbium call |
|---|---|---|
| `main.go` | Reads the raw body, checks the signature, answers, drops duplicates, logs each transaction | `webhooks.Verify` from carbium-go, which runs locally |
| `go.mod` | The one dependency, `github.com/carbium-sh/carbium-go` | |
| `.env.example` | The variable names; copy it to `.env` | |

Answers: 200 for a good delivery, sent before any other work; 401 when the signature, the timestamp (300 s either
way) or a header is wrong; 405 for any method but POST; 413 for a body over 256 KiB. Carbium retries with the same
`webhook-id`, so a delivery seen before logs `"duplicate":true` and nothing more. The ids are kept in memory: after a
restart, a retry is logged again.

A delivery holds one transaction as `getTransaction` returns it. Over 64 KiB it comes in a short form with the
signature and status only, marked `"truncated":true`. The test event has slot 0 and `"test":true`.

## Change it

| Variable | Default | What it sets |
|---|---|---|
| `CARBIUM_WEBHOOK_SECRET` | none | The webhook's `whsec_` secret, from the environment or `.env` |
| `PORT` | `8080` | The port it listens on |

Put your own work after the 200 in `ServeHTTP`. Keep it short, or hand it to a queue: a delivery not answered within
15 s counts as failed.

To update the SDK: `go get github.com/carbium-sh/carbium-go@latest`. Once this folder is its own repository on GitHub,
Dependabot checks its packages weekly and opens a pull request for each update (`.github/dependabot.yml`).

## Costs and limits

- Each delivered event costs 1 credit, a delivered test event too.
- A delivery without a 2xx within 15 s is tried again, 8 times over about 27 hours. A webhook with no success for 5
  days is disabled. Pause or delete a webhook you no longer use.
- A webhook takes at most 200 transactions of one slot.

## What it never does

It never parses the body before the check, and never logs the secret. It holds no private key, signs nothing and
sends nothing. It makes no call to Carbium.

## Licence

MIT

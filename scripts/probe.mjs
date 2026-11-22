// The client half of a scripts/prove.sh leg for a server, run beside it on the proof's network. PROBE=get asks GET URL
// once the server answers and prints "HTTP <status>" and the body. PROBE=deliver sends one Standard Webhooks delivery,
// signed here with the made-up secret in the variable SECRET_NAME names, then the same delivery with one byte changed,
// and prints "HTTP <status>" for each. It never prints the secret.
import crypto from 'node:crypto'

const { URL: url, PROBE } = process.env
// The first answer, waiting while the server starts; a server gone before it answers ends the probe.
const first = async (init) => {
  for (let up = false; ; await new Promise((r) => setTimeout(r, 1000))) {
    try { return await fetch(url, { redirect: 'manual', ...init }) } catch (error) {
      if (error.cause?.code !== 'ENOTFOUND') up = true
      else if (up) { console.log('the server stopped before it answered'); process.exit(1) }
    }
  }
}
if (PROBE === 'deliver') {
  const key = Buffer.from(process.env[process.env.SECRET_NAME].replace(/^whsec_/, ''), 'base64')
  const id = `evt_prove_${crypto.randomBytes(6).toString('hex')}`
  const ts = String(Math.floor(Date.now() / 1000))
  const body = JSON.stringify([{ slot: 0, blockTime: Number(ts), signature: '1'.repeat(64), err: null, test: true }])
  const signature = `v1,${crypto.createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64')}`
  const headers = { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': signature }
  console.log(`HTTP ${(await first({ method: 'POST', headers, body })).status}`)
  const changed = body.replace('"slot":0', '"slot":1')
  console.log(`HTTP ${(await fetch(url, { method: 'POST', headers, body: changed })).status} for the delivery with one byte changed`)
} else {
  const answer = await first()
  console.log(`HTTP ${answer.status}\n${(await answer.text()).slice(0, 4000)}`)
}

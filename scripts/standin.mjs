// The door's stand-in for scripts/prove.sh --door standin. On the proof's internal network it answers for
// services.carbium.sh (443, and 9443 for Carbon Stream) and the other Carbium hosts, refuses every request the way the
// door refuses an unknown key
// (HTTP 401, gRPC UNAUTHENTICATED, a 401 WebSocket handshake), and logs one line per refusal saying whether the
// planted key came with it. It never prints a key.
import fs from 'node:fs'
import http2 from 'node:http2'

const planted = process.env.STANDIN_PLANTED || '\0'
const carrier = ['x-api-key', 'x-token', 'authorization', 'sec-websocket-protocol']
const log = (kind, req) => {
  const values = carrier.map((name) => String(req.headers[name] ?? ''))
  const key = values.some((v) => v.includes(planted)) ? 'the planted key' : values.some(Boolean) ? 'another key' : 'no key'
  console.log(`refused ${kind} ${req.headers[':authority'] ?? req.headers.host} ${String(req.url).split('?')[0]}: ${key}`)
}
const tls = { key: fs.readFileSync('/pki/leaf-key.pem'), cert: fs.readFileSync('/pki/leaf.pem'), allowHTTP1: true }
const refuse = (req, res) => {
  if (req.httpVersionMajor === 2 && String(req.headers['content-type']).startsWith('application/grpc')) {
    log('grpc', req)
    res.stream.respond({ ':status': 200, 'content-type': 'application/grpc', 'grpc-status': '16', 'grpc-message': 'unknown api key' }, { endStream: true })
    return
  }
  log('http', req)
  res.writeHead(401, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'unknown api key', data: { reason: 'UNKNOWN_KEY' } } }))
}
const refuseSocket = (req, socket) => {
  log('websocket', req)
  socket.end('HTTP/1.1 401 Unauthorized\r\ncontent-length: 0\r\nconnection: close\r\n\r\n')
}
await Promise.all([443, 9443].map((port) => new Promise((ready) => {
  http2.createSecureServer(tls).on('request', refuse).on('upgrade', refuseSocket).listen(port, ready)
})))
console.log('stand-in on 443 and 9443')

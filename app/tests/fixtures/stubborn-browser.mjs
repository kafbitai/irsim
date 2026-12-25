// Stands in for a browser that never closes: it answers the DevTools calls that `irsim export
// --pictures` makes, and ignores Browser.close, the end of the connection and every signal it can.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {})
const remember = (pid) => appendFileSync(process.env.STUBBORN_PIDS, `${pid}\n`)
remember(process.pid)
// A helper that left the process group and holds the error output open.
const helper = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], {
  detached: true,
  stdio: ['ignore', 'ignore', 'inherit'],
})
remember(helper.pid)

const RESULTS = {
  'Target.createBrowserContext': { browserContextId: 'context' },
  'Target.createTarget': { targetId: 'target' },
  'Page.captureScreenshot': { data: Buffer.from('RIFF\0\0\0\0WEBP').toString('base64') },
}

let sessions = 0
const server = createServer()
server.on('upgrade', (request, socket) => {
  const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  socket.on('error', () => {})
  const send = (message) => {
    const body = Buffer.from(JSON.stringify(message))
    const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255])
    socket.write(Buffer.concat([head, body]))
  }
  let data = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    data = Buffer.concat([data, chunk])
    while (data.length >= 2) {
      const long = (data[1] & 127) === 126
      const start = long ? 8 : 6
      if (data.length < start) return
      const length = long ? data.readUInt16BE(2) : data[1] & 127
      if (data.length < start + length) return
      const mask = data.subarray(start - 4, start)
      const text = Buffer.from(data.subarray(start, start + length).map((byte, at) => byte ^ mask[at % 4]))
      const isText = (data[0] & 15) === 1
      data = data.subarray(start + length)
      if (!isText) continue
      const { id, method, sessionId } = JSON.parse(text.toString())
      if (method === 'Browser.close') continue
      const result = method === 'Target.attachToTarget' ? { sessionId: `session-${(sessions += 1)}` } : (RESULTS[method] ?? {})
      send({ id, result, sessionId })
      if (method === 'Page.navigate') send({ method: 'Runtime.bindingCalled', params: { name: 'irsimDone', payload: '' }, sessionId })
    }
  })
})
server.listen(0, '127.0.0.1', () => {
  console.error(`DevTools listening on ws://127.0.0.1:${server.address().port}/devtools/browser/stubborn`)
})

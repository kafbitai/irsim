import { projectUrl } from './project'
import { serverConnection } from './server-status'

const CHECK_MS = 5000
/** The server sends a ping each 15 s. */
const SILENT_MS = 40_000

/**
 * Opens an `EventSource` on the events of the project and calls `attach` with it, and with each one that replaces it.
 * The browser reconnects after a dropped connection. This replaces the source when the browser gave up,
 * which it does after an HTTP error, and when no ping came, as after a sleep that left a dead connection.
 * `serverConnection` follows it.
 */
export function openEventStream(attach: (source: EventSource) => void): () => void {
  let source: EventSource
  let heardAt = 0
  const heard = () => {
    heardAt = Date.now()
  }
  const connect = () => {
    heard()
    source = new EventSource(projectUrl('events'))
    source.addEventListener('open', heard)
    source.addEventListener('ping', heard)
    source.addEventListener('open', serverConnection.opened)
    source.addEventListener('error', serverConnection.dropped)
    attach(source)
    source.addEventListener('revision', serverConnection.revision)
  }
  connect()
  const timer = setInterval(() => {
    if (source.readyState !== 2 && Date.now() - heardAt < SILENT_MS) return
    if (source.readyState !== 2) serverConnection.dropped()
    source.close()
    connect()
  }, CHECK_MS)
  return () => {
    clearInterval(timer)
    source.close()
  }
}

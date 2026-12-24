import { startCanvasSync } from '../../../lib/canvas-sync'
import { designRevision } from '../../../lib/design-revision'
import { addViewer, closeOnStop, stoppingResponse, subscribe } from '../../../lib/events'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const PING_MS = 15_000

export async function GET(request: Request): Promise<Response> {
  const stopping = stoppingResponse()
  if (stopping) return stopping
  startCanvasSync()
  const encoder = new TextEncoder()
  let stop = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => controller.enqueue(encoder.encode(chunk))
      const unsubscribe = subscribe(({ event, data }) =>
        send(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
      )
      const removeViewer = addViewer()
      const timer = setInterval(() => send('event: ping\ndata: {}\n\n'), PING_MS)
      stop = () => {
        clearInterval(timer)
        unsubscribe()
        forget()
        removeViewer()
        request.signal.removeEventListener('abort', stop)
        try {
          controller.close()
        } catch {}
      }
      const forget = closeOnStop(stop)
      request.signal.addEventListener('abort', stop)
      send(': connected\n\n')
      // Read after `subscribe`: a later change sends its own event.
      void designRevision()
        .then((revision) => send(`event: revision\ndata: ${JSON.stringify({ revision })}\n\n`))
        .catch(() => undefined)
    },
    cancel: () => stop(),
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}

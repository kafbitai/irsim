import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { jobName, seatJob } from '../../../../../lib/council/climb-rule'
import { readCouncil, seatLogDir } from '../../../../../lib/council/council-store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** `?seat=0`: what the agent of a seat wrote, as plain text. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const seat = Number(new URL(request.url).searchParams.get('seat'))
  const council = await readCouncil((await params).id)
  if (!council?.seats[seat]) return Response.json({ error: 'no such council or seat' }, { status: 404 })
  // The run that gave no answer is the one the seat still has to do.
  const job = council.climb && seatJob(council.climb, seat)
  const dir = seatLogDir(council.id, seat, council.climb ? (job ? jobName(job) : 'none') : 'review')
  const [errors, output] = await Promise.all(
    ['errors.txt', 'output.jsonl'].map((name) => readFile(join(dir, name), 'utf8').catch(() => '')),
  )
  const text = [errors, output].filter(Boolean).join('\n') || 'The agent wrote nothing.'
  return new Response(text, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'Cache-Control': 'no-store' },
  })
}

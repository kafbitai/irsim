import { agentOf } from '../../../../../lib/agents'
import { BOARD_NAME, boardExists } from '../../../../../lib/board-name'
import { bad, readBody } from '../../../../../lib/comments-input'
import { listSessions } from '../../../../../lib/comments-store'
import { endEditing, listEditing, refreshEditing, startEditing } from '../../../../../lib/editing-store'
import { startedFromCanvas } from '../../../../../lib/local-request'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const NO_STORE = { 'Cache-Control': 'no-store' }

/** Reports active board edits for a session: `{ state: 'start' | 'heartbeat' | 'end', boards?: string[] }`. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!startedFromCanvas(request)) {
    return Response.json({ error: 'Forbidden origin' }, { status: 403, headers: NO_STORE })
  }
  const body = await readBody(request)
  if (body instanceof Response) return body
  const { id } = await params
  const { state, boards } = body
  if (state !== 'start' && state !== 'heartbeat' && state !== 'end') {
    return bad('state must be start, heartbeat or end')
  }
  if (state === 'start') {
    if (!Array.isArray(boards) || boards.length === 0 || !boards.every((b) => typeof b === 'string')) {
      return bad('boards must be a non-empty array of board names')
    }
    const validBoards: string[] = []
    for (const raw of boards) {
      if (!BOARD_NAME.test(raw)) return bad(`invalid board name: ${raw}`)
      if (!boardExists(raw)) {
        return Response.json({ error: `no board named ${raw}` }, { status: 404, headers: NO_STORE })
      }
      validBoards.push(raw)
    }
    const session = (await listSessions()).find((one) => one.id === id)
    const agent = session?.agent ?? agentOf(body.agent)
    const snapshot = startEditing(id, agent, validBoards)
    return Response.json({ ok: true, boards: snapshot }, { headers: NO_STORE })
  }
  if (state === 'heartbeat') {
    refreshEditing(id)
    return Response.json({ ok: true, boards: listEditing() }, { headers: NO_STORE })
  }
  if (boards !== undefined) {
    if (!Array.isArray(boards) || !boards.every((b) => typeof b === 'string' && BOARD_NAME.test(b))) {
      return bad('boards must be an array of valid board names')
    }
    endEditing(id, boards)
  } else {
    endEditing(id)
  }
  return Response.json({ ok: true, boards: listEditing() }, { headers: NO_STORE })
}

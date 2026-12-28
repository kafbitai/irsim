import { editCanvas } from '../../../../lib/canvas-file'
import {
  DEVICE_ERROR,
  deviceSize,
  effectiveTurn,
  isDevice,
  isTurn,
} from '../../../../lib/device-frame'
import { nextDeviceFrameName, siblingDevicesOf, sourceBoardOf } from '../../../../lib/device-group'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const DEVICE_GAP = 80

/** Adds a sibling device frame on the same page sharing the same source board file. */
export async function POST(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'body is not valid JSON' }, { status: 400 })
  }
  if (!isRecord(body) || typeof body.page !== 'string' || typeof body.board !== 'string') {
    return Response.json({ error: 'page and board must be strings' }, { status: 400 })
  }
  if (!isDevice(body.device) || body.device === 'none') {
    return Response.json({ error: `device ${DEVICE_ERROR} (and not none)` }, { status: 400 })
  }
  if (body.turn !== undefined && body.turn !== null && !isTurn(body.turn)) {
    return Response.json({ error: 'turn must be landscape or null' }, { status: 400 })
  }
  const { page: pageId, board: boardName, device } = body
  const turn = effectiveTurn(device, body.turn)
  const size = deviceSize(device, turn)
  if (!size) {
    return Response.json({ error: `device ${DEVICE_ERROR}` }, { status: 400 })
  }
  let created: Record<string, unknown> | null = null
  const failure = await editCanvas((canvas) => {
    const page = canvas.pages.find((entry) => entry.id === pageId)
    if (!page) return { error: `no page named ${pageId}`, status: 404 }
    const origin = page.boards.find((entry) => entry.name === boardName)
    if (!origin) return { error: `no board named ${boardName} on page ${pageId}`, status: 404 }
    const source = sourceBoardOf(origin as { name: string; board?: string })
    const existingNames = new Set(page.boards.map((entry) => entry.name))
    const siblings = siblingDevicesOf(
      page.boards as unknown as { name: string; board?: string; x: number; y: number; width: number; height: number }[],
      origin as { name: string; board?: string },
    )
    const rightmost = siblings.reduce(
      (best, item) => (item.x + item.width > best.x + best.width ? item : best),
      origin as unknown as { x: number; y: number; width: number; height: number },
    )
    const name = nextDeviceFrameName(existingNames, source, device)
    const entry: Record<string, unknown> = {
      name,
      board: source,
      title: typeof origin.title === 'string' && origin.title !== '' ? origin.title : source,
      x: Math.round(rightmost.x + rightmost.width + DEVICE_GAP),
      y: Math.round(rightmost.y),
      width: size.width,
      height: size.height,
      device,
      ...(turn ? { turn } : {}),
      ...(typeof origin.section === 'string' ? { section: origin.section } : {}),
    }
    created = entry
    return {
      canvas: {
        ...canvas,
        pages: canvas.pages.map((p) =>
          p === page ? { ...p, boards: [...p.boards, entry as (typeof p.boards)[number]] } : p,
        ),
      },
    }
  })
  if (failure) return Response.json({ error: failure.error }, { status: failure.status })
  return Response.json({ ok: true, board: created }, { status: 201 })
}

/** Removes one sibling device frame; never removes the last frame of a board. */
export async function DELETE(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'body is not valid JSON' }, { status: 400 })
  }
  if (!isRecord(body) || typeof body.page !== 'string' || typeof body.board !== 'string') {
    return Response.json({ error: 'page and board must be strings' }, { status: 400 })
  }
  const { page: pageId, board: boardName } = body
  let removed: Record<string, unknown> | null = null
  const failure = await editCanvas((canvas) => {
    const page = canvas.pages.find((entry) => entry.id === pageId)
    if (!page) return { error: `no page named ${pageId}`, status: 404 }
    const target = page.boards.find((entry) => entry.name === boardName)
    if (!target) return { error: `no board named ${boardName} on page ${pageId}`, status: 404 }
    const siblings = siblingDevicesOf(
      page.boards as { name: string; board?: string }[],
      target as { name: string; board?: string },
    )
    if (siblings.length <= 1) {
      return { error: 'cannot remove the last device of a board', status: 400 }
    }
    removed = target
    return {
      canvas: {
        ...canvas,
        pages: canvas.pages.map((p) =>
          p === page ? { ...p, boards: p.boards.filter((entry) => entry.name !== boardName) } : p,
        ),
      },
    }
  })
  if (failure) return Response.json({ error: failure.error }, { status: failure.status })
  return Response.json({ ok: true, removed })
}

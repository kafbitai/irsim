import { editCanvas } from '../../../../lib/canvas-file'
import {
  DEVICE_ERROR,
  type Device,
  type DeviceTurn,
  bodyRoom,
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

type BoxBoard = {
  name: string
  board?: string | undefined
  props?: Record<string, unknown> | undefined
  x: number
  y: number
  width: number
  height: number
  device?: Device | undefined
  turn?: DeviceTurn | undefined
}

const visualBox = (board: BoxBoard) => {
  const room = bodyRoom(board)
  return {
    left: board.x - room.left,
    right: board.x + board.width + room.right,
    top: board.y - room.top,
    bottom: board.y + board.height + room.bottom,
  }
}

/**
 * Finds the nearest clear `x` position to the right of the rightmost sibling device frame,
 * accounting for `bodyRoom` on both existing boards and the new device (e.g. Laptop deck).
 */
const placeClearOfNeighbors = (
  boards: readonly BoxBoard[],
  siblings: readonly BoxBoard[],
  origin: BoxBoard,
  device: Exclude<Device, 'none'>,
  turn: DeviceTurn | null | undefined,
  size: { width: number; height: number },
): { x: number; y: number } => {
  const newRoom = bodyRoom({ device, turn: turn ?? undefined, width: size.width, height: size.height })
  const rightmostBox = siblings.reduce(
    (best, item) => {
      const box = visualBox(item)
      return box.right > best.right ? box : best
    },
    visualBox(origin),
  )
  const y = Math.round(origin.y)
  let x = Math.round(rightmostBox.right + DEVICE_GAP + newRoom.left)
  const candTop = y - newRoom.top
  const candBottom = y + size.height + newRoom.bottom
  for (let i = 0; i < boards.length + 1; i += 1) {
    const candLeft = x - newRoom.left
    const candRight = x + size.width + newRoom.right
    let bumped = false
    for (const other of boards) {
      const box = visualBox(other)
      const vOverlap = candTop < box.bottom && candBottom > box.top
      const hOverlap = candLeft < box.right + DEVICE_GAP && candRight > box.left - DEVICE_GAP
      if (vOverlap && hOverlap) {
        x = Math.round(box.right + DEVICE_GAP + newRoom.left)
        bumped = true
      }
    }
    if (!bumped) break
  }
  return { x, y }
}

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
    const originBox = origin as unknown as BoxBoard
    const allBoards = page.boards as unknown as BoxBoard[]
    const source = sourceBoardOf(originBox)
    const existingNames = new Set(
      canvas.pages.flatMap((entry) => entry.boards.map((board) => board.name)),
    )
    const siblings = siblingDevicesOf(allBoards, originBox)
    const { x, y } = placeClearOfNeighbors(allBoards, siblings, originBox, device, turn, size)
    const name = nextDeviceFrameName(existingNames, source, device)
    const entry: Record<string, unknown> = {
      name,
      board: source,
      ...(originBox.props && Object.keys(originBox.props).length > 0 ? { props: originBox.props } : {}),
      title: typeof origin.title === 'string' && origin.title !== '' ? origin.title : source,
      x,
      y,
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
      page.boards as unknown as BoxBoard[],
      target as unknown as BoxBoard,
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

'use client'

import { useEffect, useRef } from 'react'
import type { Camera } from './camera'
import type { PlacedBoard, Rect, Size, View } from './geometry'
import { visibleWorld } from './geometry'

type Culled = Rect & { name: string }

/**
 * Brings `culled` up to date with the boards that are more than one viewport away from the visible
 * world, and returns only the ones that changed. A name that is no longer in `boards` is dropped.
 */
export function cullChanges(
  culled: Set<string>,
  boards: Culled[],
  view: View,
  size: Size,
): { name: string; away: boolean }[] {
  if (size.width === 0 || size.height === 0) return []
  const world = visibleWorld(view, size)
  const left = world.x - world.width
  const right = world.x + 2 * world.width
  const top = world.y - world.height
  const bottom = world.y + 2 * world.height
  const changes: { name: string; away: boolean }[] = []
  let kept = 0
  for (const board of boards) {
    const away =
      board.x + board.width < left ||
      board.x > right ||
      board.y + board.height < top ||
      board.y > bottom
    if (away) kept += 1
    if (away === culled.has(board.name)) continue
    if (away) culled.add(board.name)
    else culled.delete(board.name)
    changes.push({ name: board.name, away })
  }
  if (culled.size > kept) {
    const names = new Set(boards.map((board) => board.name))
    for (const name of culled) if (!names.has(name)) culled.delete(name)
  }
  return changes
}

const mark = (camera: Camera, name: string, away: boolean) =>
  camera
    .worldElement()
    ?.querySelector<HTMLElement>(`:scope > [data-board="${CSS.escape(name)}"]`)
    ?.toggleAttribute('data-culled', away)

const update = (camera: Camera, culled: Set<string>, boards: PlacedBoard[]) => {
  for (const { name, away } of cullChanges(culled, boards, camera.view, camera.size)) {
    mark(camera, name, away)
  }
}

/**
 * Sets `data-culled` on the `[data-board]` elements that are more than one viewport away from the
 * visible world, and only on the elements whose state changed. It runs outside React on every drawn
 * view, and once for each new `boards`, which a drag makes on every frame.
 */
export function useCulling(camera: Camera, boards: PlacedBoard[]) {
  const culled = useRef<Set<string>>(new Set())
  const latest = useRef(boards)

  useEffect(() => {
    latest.current = boards
    update(camera, culled.current, boards)
  }, [camera, boards])

  useEffect(() => {
    const names = culled.current
    const unsubscribe = camera.subscribe(() => update(camera, names, latest.current))
    return () => {
      unsubscribe()
      for (const name of names) mark(camera, name, false)
      names.clear()
    }
  }, [camera])
}

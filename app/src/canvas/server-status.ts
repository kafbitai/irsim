import type { Notice } from './toast'

export const SERVER_DOWN_MESSAGE = 'irsim server is not running. Start irsim serve to reconnect.'

export type ServerStatus = 'online' | 'down'

export type ServerEvent = { type: 'open' } | { type: 'probe'; ok: boolean }

export const nextServerStatus = (_current: ServerStatus, event: ServerEvent): ServerStatus => {
  if (event.type === 'open') return 'online'
  return event.ok ? 'online' : 'down'
}

export const resolveToast = ({
  serverDown,
  editError,
  notice,
}: {
  serverDown: boolean
  editError: string | null
  notice: Notice | null
}): Notice | null => {
  if (serverDown) return { message: SERVER_DOWN_MESSAGE, tone: 'error' }
  if (editError) return { message: editError, tone: 'error' }
  return notice
}

export const visibleQueuedThumbs = (queued: number, serverDown: boolean): number =>
  serverDown ? 0 : queued

export const probeServerHealth = async (
  fetcher: typeof fetch = fetch,
): Promise<boolean> => {
  try {
    const response = await fetcher('/api/health', { cache: 'no-store' })
    return response.ok
  } catch {
    return false
  }
}

import { useEffect } from 'react'
import type { Comment } from './types'

/**
 * Scrolls the opened thread into view. A prompt that was just sent is opened by its id before the
 * list has it, so the scroll waits until the thread is listed.
 */
export function useScrollToThread(activeId: string | null, comments: readonly Pick<Comment, 'id'>[]): void {
  const listed = comments.some((comment) => comment.id === activeId)
  // The DOM scroll position is an external system.
  useEffect(() => {
    if (activeId && listed) {
      document.getElementById(`comment-${activeId}`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [activeId, listed])
}

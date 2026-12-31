'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  isLikelyNetworkError,
  mergeOfflineComments,
  newOpId,
  offlineQueue,
} from '../offline-queue'
import { projectUrl } from '../project'
import { serverConnection } from '../server-status'
import { useMountEffect } from '../use-mount-effect'
import { useOfflineQueue } from '../use-offline-queue'
import type { Comment, NewComment, QuestionAnswer } from './types'

async function request(method: string, url: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method,
    cache: 'no-store',
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (response.ok) return response.json().catch(() => null)
  const detail = await response.json().catch(() => null)
  const message = (detail as { error?: unknown } | null)?.error
  throw new Error(typeof message === 'string' ? message : `HTTP ${response.status}`)
}

export class UploadError extends Error {
  constructor(
    message: string,
    readonly refused: boolean,
  ) {
    super(message)
  }
}

/** Sends the bytes of a pasted image and returns its id. Throws an `UploadError`, `refused` for a type or size refusal. */
export async function uploadImage(file: Blob): Promise<string> {
  const response = await fetch(projectUrl('images.create'), {
    method: 'POST',
    cache: 'no-store',
    headers: { 'content-type': file.type || 'application/octet-stream' },
    body: file,
  })
  const detail = (await response.json().catch(() => null)) as {
    id?: unknown
    error?: unknown
  } | null
  if (response.ok && typeof detail?.id === 'string') return detail.id
  const message = typeof detail?.error === 'string' ? detail.error : `HTTP ${response.status}`
  throw new UploadError(message, response.status === 413 || response.status === 415)
}

/**
 * The comments of one page, newest first, merged with any unsent offline comments and replies.
 * `refetch` is stable and ignores a response that a later request has overtaken.
 */
export function useComments(pageId: string) {
  const [serverComments, setServerComments] = useState<Comment[]>([])
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)
  const { ops } = useOfflineQueue()

  const refetch = useCallback(async () => {
    const ticket = ++latest.current
    try {
      const response = await fetch(projectUrl('comments.list', {}, { page: pageId }), {
        cache: 'no-store',
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as Comment[]
      if (ticket === latest.current) setServerComments(Array.isArray(data) ? data : [])
    } catch (failure) {
      if (ticket === latest.current && !serverConnection.isDown()) {
        setError(String((failure as Error)?.message ?? failure))
      }
    }
  }, [pageId])

  useMountEffect(() => {
    void refetch()
  })

  useEffect(() => offlineQueue.onSynced(() => void refetch()), [refetch])

  const merged = useMemo(
    () => mergeOfflineComments(serverComments, ops, pageId),
    [serverComments, ops, pageId],
  )

  const write = useCallback(
    async (method: string, url: string, body?: unknown, onResult?: (result: unknown) => void) => {
      setError(null)
      try {
        const result = await request(method, url, body)
        onResult?.(result)
      } catch (failure) {
        setError(String((failure as Error)?.message ?? failure))
        throw failure
      } finally {
        await refetch()
      }
    },
    [refetch],
  )

  const sendOne = (id: string, sessionId: string) =>
    write('POST', projectUrl('comments.send'), { sessionId, page: pageId, ids: [id] })

  const actions = {
    create: async (input: NewComment, sendTo: string | null = null): Promise<string | null> => {
      const opId = input.opId ?? newOpId()
      const payload = { ...input, opId }
      const queue = async () => {
        setError(null)
        await offlineQueue.enqueue({
          opId,
          page: pageId,
          kind: 'comment.create',
          payload: input as unknown as Record<string, unknown>,
        })
        return null
      }
      if (serverConnection.isDown()) return queue()
      let id: unknown
      try {
        await write('POST', projectUrl('comments.create'), payload, (created) => {
          id = (created as { id?: unknown } | null)?.id
        })
      } catch (failure) {
        if (isLikelyNetworkError(failure)) return queue()
        throw failure
      }
      if (!sendTo || typeof id !== 'string') return null
      return sendOne(id, sendTo).then(
        () => null,
        (failure: unknown) => String((failure as Error)?.message ?? failure),
      )
    },
    edit: async (id: string, body: string, images: string[]) => {
      if (merged.commentOps.has(id)) {
        await offlineQueue.updateQueued(id, (op) => ({
          ...op,
          payload: { ...op.payload, body, images },
        }))
        return
      }
      const queue = async () => {
        setError(null)
        await offlineQueue.enqueue({
          page: pageId,
          kind: 'comment.edit',
          targetId: id,
          payload: { body, images },
        })
      }
      if (serverConnection.isDown()) return queue()
      try {
        await write('PATCH', projectUrl('comments.edit', { comment: id }), { body, images })
      } catch (failure) {
        if (isLikelyNetworkError(failure)) return queue()
        throw failure
      }
    },
    resolve: async (id: string) => {
      const queue = async () => {
        setError(null)
        await offlineQueue.enqueue({
          page: pageId,
          kind: 'comment.resolve',
          targetId: id,
          payload: { status: 'resolved' },
        })
      }
      if (serverConnection.isDown()) return queue()
      try {
        await write('PATCH', projectUrl('comments.edit', { comment: id }), { status: 'resolved' })
      } catch (failure) {
        if (isLikelyNetworkError(failure)) return queue()
        throw failure
      }
    },
    reply: async (id: string, body: string, images: string[] = []) => {
      const opId = newOpId()
      const payload = {
        author: 'user',
        body,
        ...(images.length > 0 ? { images } : {}),
      }
      const queue = async () => {
        setError(null)
        await offlineQueue.enqueue({
          opId,
          page: pageId,
          kind: 'comment.reply',
          targetId: id,
          payload,
        })
      }
      if (serverConnection.isDown()) return queue()
      try {
        await write('POST', projectUrl('comments.reply', { comment: id }), { ...payload, opId })
      } catch (failure) {
        if (isLikelyNetworkError(failure)) return queue()
        throw failure
      }
    },
    answerQuestions: (id: string, replyAt: string, body: string, answers: QuestionAnswer[]) =>
      write('POST', projectUrl('comments.reply', { comment: id }), {
        author: 'user',
        body,
        replyAt,
        answers,
        opId: newOpId(),
      }),
    remove: async (id: string) => {
      if (merged.commentOps.has(id)) {
        await offlineQueue.discard(id)
        return
      }
      const queue = async () => {
        setError(null)
        await offlineQueue.enqueue({
          page: pageId,
          kind: 'comment.delete',
          targetId: id,
          payload: {},
        })
      }
      if (serverConnection.isDown()) return queue()
      try {
        await write('DELETE', projectUrl('comments.delete', { comment: id }))
      } catch (failure) {
        if (isLikelyNetworkError(failure)) return queue()
        throw failure
      }
    },
    send: (sessionId: string) =>
      write('POST', projectUrl('comments.send'), { sessionId, page: pageId }),
    sendOne,
    retarget: (id: string, sessionId: string) =>
      write('PATCH', projectUrl('comments.edit', { comment: id }), { sessionId }),
    retryOp: (opId: string) => offlineQueue.retry(opId),
    discardOp: (opId: string) => offlineQueue.discard(opId),
  }

  return {
    comments: merged.comments,
    commentOps: merged.commentOps,
    replyOps: merged.replyOps,
    error,
    refetch,
    uploadImage,
    ...actions,
  }
}

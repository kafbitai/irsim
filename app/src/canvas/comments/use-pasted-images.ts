'use client'

import { useEffect, useId, useRef, type ClipboardEvent } from 'react'
import { useKept } from '../kept-drafts'
import { UploadError, uploadImage } from './use-comments'

export const MAX_IMAGES = 4

const withImages = new Set<string>()

export const hasUnsentImages = (): boolean => withImages.size > 0

const imageFiles = (data: DataTransfer): File[] => {
  const files = Array.from(data.files).filter((file) => file.type.startsWith('image/'))
  if (files.length > 0) return files
  return Array.from(data.items).flatMap((item) => {
    const file = item.kind === 'file' && item.type.startsWith('image/') ? item.getAsFile() : null
    return file ? [file] : []
  })
}

/** Image ids of one comment form. A paste with an image file uploads it; a plain text paste is left to the textarea. `keepAs` names them for `KeepDrafts`. */
export function usePastedImages(initial: string[] = [], keepAs?: string) {
  const [{ images, uploading, message }, update] = useKept(keepAs && `${keepAs}:images`, {
    images: initial,
    uploading: 0,
    message: null as string | null,
  })
  /** Changed in place. Kept with the images, so an upload can end after its box is gone. */
  const [counts] = useKept(keepAs && `${keepAs}:counts`, { reserved: initial.length, epoch: 0 })
  const id = useId()

  const saved = useRef(initial)
  const savedKey = initial.join('\n')

  useEffect(() => {
    saved.current = savedKey === '' ? [] : savedKey.split('\n')
  }, [savedKey])

  useEffect(() => {
    const changed =
      images.length !== saved.current.length || images.some((image, i) => image !== saved.current[i])
    if (changed && images.length > 0) withImages.add(id)
    else withImages.delete(id)
  }, [images, id, savedKey])

  useEffect(() => () => void withImages.delete(id), [id])

  const add = async (file: File) => {
    const mine = counts.epoch
    counts.reserved += 1
    update((now) => ({ ...now, uploading: now.uploading + 1 }))
    try {
      const id = await uploadImage(file)
      if (mine === counts.epoch) update((now) => ({ ...now, images: [...now.images, id] }))
    } catch (failure) {
      if (mine !== counts.epoch) return
      counts.reserved -= 1
      const message =
        failure instanceof UploadError && failure.refused
          ? failure.message
          : 'Could not upload the image.'
      update((now) => ({ ...now, message }))
    } finally {
      if (mine === counts.epoch) update((now) => ({ ...now, uploading: now.uploading - 1 }))
    }
  }

  const addFiles = (picked: File[]) => {
    const files = picked.filter((file) => file.type.startsWith('image/'))
    if (files.length === 0) return
    const room = Math.max(MAX_IMAGES - counts.reserved, 0)
    const message = files.length > room ? `Up to ${MAX_IMAGES} images.` : null
    update((now) => ({ ...now, message }))
    for (const file of files.slice(0, room)) void add(file)
  }

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = imageFiles(event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    addFiles(files)
  }

  const remove = (id: string) => {
    counts.reserved -= 1
    update((now) => ({ ...now, images: now.images.filter((image) => image !== id) }))
  }

  const reset = (list: string[]) => {
    counts.epoch += 1
    counts.reserved = list.length
    update({ images: list, uploading: 0, message: null })
  }

  return { images, uploading, message, onPaste, addFiles, remove, reset }
}

// Screenshots waiting to be sent with the next message. They stay in the main
// process (the UI only gets thumbnails) and are dropped once sent. Kept free
// of Electron so it can be unit-tested.

import { randomUUID } from 'node:crypto'
import type { Attachment } from '@shared/types'

export const MAX_PENDING = 6

export interface StoredImage {
  meta: Attachment
  /** PNG bytes, already scaled for the model. */
  png: Buffer
}

export class AttachmentStore {
  private readonly items = new Map<string, StoredImage>()

  add(png: Buffer, meta: Omit<Attachment, 'id'>): Attachment {
    if (this.items.size >= MAX_PENDING) {
      throw new Error(`You can attach up to ${MAX_PENDING} screenshots to one message. Remove one first.`)
    }
    const attachment: Attachment = { id: randomUUID(), ...meta }
    this.items.set(attachment.id, { meta: attachment, png })
    return attachment
  }

  remove(id: string): void {
    this.items.delete(id)
  }

  /** Take the given attachments for a message: they're removed from the store. Unknown ids are an error. */
  take(ids: readonly string[]): StoredImage[] {
    const out: StoredImage[] = []
    for (const id of new Set(ids)) {
      const item = this.items.get(id)
      if (!item) throw new Error('A screenshot for this message is no longer available. Capture it again.')
      out.push(item)
    }
    for (const item of out) this.items.delete(item.meta.id)
    return out
  }

  get size(): number {
    return this.items.size
  }
}

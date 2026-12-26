import { describe, expect, it } from 'vitest'
import { acceleratorFromKey, DEFAULT_CAPTURE_SHORTCUT, displayAccelerator, isValidAccelerator, keyName } from '../src/shared/accelerator'
import { AttachmentStore, MAX_PENDING } from '../src/main/attachments'
import { chatReducer, initialChat } from '../src/shared/chatState'

const press = (code: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods
})

describe('accelerators', () => {
  it('names keys by their physical code', () => {
    expect(keyName('KeyS')).toBe('S')
    expect(keyName('Digit2')).toBe('2')
    expect(keyName('F12')).toBe('F12')
    expect(keyName('ArrowUp')).toBe('Up')
    expect(keyName('ShiftLeft')).toBeNull()
  })

  it('records a shortcut from a key press', () => {
    expect(acceleratorFromKey(press('KeyS', { metaKey: true, altKey: true, shiftKey: true }))).toEqual({ accelerator: 'Command+Alt+Shift+S' })
    expect(acceleratorFromKey(press('F8'))).toEqual({ accelerator: 'F8' })
  })

  it('refuses shortcuts that would clash with typing', () => {
    expect(acceleratorFromKey(press('KeyS'))).toHaveProperty('problem')
    expect(acceleratorFromKey(press('KeyS', { shiftKey: true }))).toHaveProperty('problem')
    expect(acceleratorFromKey(press('ShiftLeft', { shiftKey: true }))).toHaveProperty('problem')
  })

  it('checks accelerators that arrive from the UI', () => {
    expect(isValidAccelerator(DEFAULT_CAPTURE_SHORTCUT)).toBe(true)
    expect(isValidAccelerator('')).toBe(true)
    expect(isValidAccelerator('F5')).toBe(true)
    expect(isValidAccelerator('Shift+S')).toBe(false)
    expect(isValidAccelerator('Command+Command+S')).toBe(false)
    expect(isValidAccelerator('Command+Hyper+S')).toBe(false)
    expect(isValidAccelerator('Command+')).toBe(false)
    expect(isValidAccelerator(42)).toBe(false)
  })

  it('shows accelerators with Mac symbols in the usual order', () => {
    expect(displayAccelerator('Command+Alt+Shift+S')).toBe('⌥⇧⌘S')
    expect(displayAccelerator('')).toBe('Off')
  })
})

describe('AttachmentStore', () => {
  const meta = { name: 'Screenshot', width: 10, height: 10, thumbnail: 'data:image/jpeg;base64,AA==' }

  it('hands each screenshot to one message only', () => {
    const s = new AttachmentStore()
    const a = s.add(Buffer.from('png-a'), meta)
    const b = s.add(Buffer.from('png-b'), meta)
    expect(s.take([b.id, a.id, b.id]).map((x) => x.png.toString())).toEqual(['png-b', 'png-a'])
    expect(s.size).toBe(0)
    expect(() => s.take([a.id])).toThrow('no longer available')
  })

  it('removes, and limits how many wait at once', () => {
    const s = new AttachmentStore()
    const first = s.add(Buffer.from('x'), meta)
    s.remove(first.id)
    for (let i = 0; i < MAX_PENDING; i++) s.add(Buffer.from('x'), meta)
    expect(() => s.add(Buffer.from('x'), meta)).toThrow(`up to ${MAX_PENDING}`)
  })
})

describe('chat timeline', () => {
  it('keeps the screenshots sent with a message', () => {
    const s = chatReducer(initialChat, { type: 'user-sent', turnId: 't', prompt: 'what is this?', attachments: [{ name: 'Shot', thumbnail: 'data:x' }] })
    expect(s.turns[0]?.attachments).toEqual([{ name: 'Shot', thumbnail: 'data:x' }])
    expect(chatReducer(initialChat, { type: 'user-sent', turnId: 't', prompt: 'hi' }).turns[0]).not.toHaveProperty('attachments')
  })
})

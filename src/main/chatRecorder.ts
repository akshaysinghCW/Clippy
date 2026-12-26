// Keeps the open chat's timeline in the main process and saves it. It runs
// the same reducer as the UI over the same events, so what's saved is what
// the user saw. Kept free of Electron so it can be unit-tested.

import { randomUUID } from 'node:crypto'
import { chatReducer, initialChat, type ChatState, type Turn } from '@shared/chatState'
import type { AgentEvent, ChatModes } from '@shared/types'
import { titleFrom, type ChatStore, type SavedChat } from './chatStore'

/** Told about each change to a turn: `final` when it's saved (sent, or finished). For live sharing. */
export type TurnListener = (chatId: string, seq: number, turn: Turn, turnCount: number, final: boolean) => void

export class ChatRecorder {
  private id: string | null = null
  private state: ChatState = initialChat

  constructor(
    private readonly store: ChatStore,
    private readonly folder: string,
    private readonly onTurn?: TurnListener
  ) {}

  /** The chat's turns as they are now (including a turn still running). */
  get turns(): Turn[] {
    return this.state.turns
  }

  /** The open chat's id, or null until the first message of a new chat. */
  get chatId(): string | null {
    return this.id
  }

  /** Switch to a saved chat. */
  open(saved: SavedChat): void {
    this.id = saved.summary.id
    this.state = { turns: saved.turns }
  }

  /** Start a new, unsaved chat. */
  reset(): void {
    this.id = null
    this.state = initialChat
  }

  /** The user sent a message. A new chat is saved now, titled after it. */
  /** `title` names a new chat (scheduled runs use the task's name); otherwise it's taken from the message. */
  /** `profile` is the agent profile in use: its reference is saved with a new chat, its name with the turn. */
  userSent(
    turnId: string,
    prompt: string,
    modes: ChatModes,
    attachments: { name: string; thumbnail: string }[] = [],
    title?: string,
    profile?: { ref: string; name: string } | null
  ): void {
    if (!this.id) {
      this.id = randomUUID()
      this.store.createChat({ id: this.id, folder: this.folder, title: title ?? titleFrom(prompt), modes, profileRef: profile?.ref ?? null })
    }
    this.state = chatReducer(this.state, { type: 'user-sent', turnId, prompt, modes, attachments, ...(profile ? { profile: profile.name } : {}) })
    this.save(turnId)
  }

  /** Apply an agent event. A finished turn is saved, with the SDK session to resume. */
  event(event: AgentEvent, sdkSessionId: string | null): void {
    this.state = chatReducer(this.state, { type: 'event', event })
    if (event.kind === 'file-changed' && this.id) {
      this.store.recordFileChange(this.id, {
        turnId: event.turnId,
        path: event.path,
        before: event.before ?? null,
        after: event.after ?? null,
        created: event.created
      })
      this.tell(event.turnId, false)
    } else if (event.kind === 'files-undone' && this.id) {
      const from = this.state.turns.findIndex((t) => t.id === event.turnId)
      const undone = from === -1 ? [] : this.state.turns.slice(from).filter((t) => t.undone)
      this.store.markChangesUndone(this.id, undone.map((t) => t.id))
      for (const t of undone) this.save(t.id)
    } else if (event.kind === 'workflow-note' && this.id) {
      // It comes after the step's run has finished and been saved.
      this.save(event.turnId)
    } else if (event.kind === 'done' && this.id) {
      this.save(event.turnId)
      if (sdkSessionId) this.store.setSessionId(this.id, sdkSessionId)
      // The chat's cost so far, so a reopened chat can tell its next run's cost.
      if (event.chatCostUsd !== undefined) this.store.setChatCosts(this.id, { total: event.chatCostUsd, models: event.modelTotals ?? null })
    } else this.tell(event.turnId, false)
  }

  saveModes(modes: ChatModes): void {
    if (this.id) this.store.setModes(this.id, modes)
  }

  private save(turnId: string): void {
    if (!this.id) return
    const seq = this.state.turns.findIndex((t) => t.id === turnId)
    const turn = this.state.turns[seq]
    if (turn) this.store.saveTurn(this.id, seq, turn)
    this.tell(turnId, true)
  }

  private tell(turnId: string, final: boolean): void {
    if (!this.id || !this.onTurn) return
    const seq = this.state.turns.findIndex((t) => t.id === turnId)
    const turn = this.state.turns[seq]
    if (turn) this.onTurn(this.id, seq, turn, this.state.turns.length, final)
  }
}

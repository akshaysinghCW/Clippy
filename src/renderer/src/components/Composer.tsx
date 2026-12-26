import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, AudioLines, Bot, Camera, Cpu, ListChecks, Mic, ShieldCheck, Square, X } from 'lucide-react'
import { Icon } from './Icon'
import { displayAccelerator } from '@shared/accelerator'
import { parseSlash, suggestCommands, suggestSkills, type NamedSkill, type SlashAction } from '@shared/slashCommands'
import { MODELS, modelName, type ProfileInfo } from '@shared/profiles'
import type { Attachment, ChatModes } from '@shared/types'

interface Props {
  disabledReason: string | null
  running: boolean
  modes: ChatModes
  onModes: (modes: Partial<ChatModes>) => void
  onSend: (text: string) => void
  /** A slash command (other than a problem, which the box shows itself). */
  onCommand: (action: Exclude<SlashAction, { kind: 'problem' }>) => void
  /** Skills that are on, for /skill. */
  skills: NamedSkill[]
  /** Agent profiles to pick from, and the chat's (null: default). */
  profiles: ProfileInfo[]
  profileRef: string | null
  onProfile: (ref: string | null) => void
  onManageProfiles: () => void
  /** The chat's model from the model menu (null: the profile's, or the default). */
  model: string | null
  onModel: (model: string | null) => void
  onStop: () => void
  attachments: Attachment[]
  capturing: boolean
  /** The global shortcut, for the button's tooltip ("" when off). */
  shortcut: string
  onCapture: () => void
  onRemoveAttachment: (id: string) => void
  onCaptureSettings: () => void
  /** Text to put in the box (from a clippy:// link); `key` changes each time it should be applied. */
  draft?: { text: string; key: number }
  /** Text to add to the box (what you said); `key` changes each time. */
  append?: { text: string; key: number }
  /** Changes when the message box should take the focus (⌘L, the summon shortcut). */
  focusKey?: number
  /** Push-to-talk (Stage 26). */
  voice?: { phase: 'idle' | 'recording' | 'transcribing'; holdKeyName: string; onPress: () => void; onRelease: () => void }
  /** Stage 38: voice mode, on or off. */
  liveVoice?: { on: boolean; toggle: () => void }
}

/** The profile menu's last choice, which opens Agent Studio instead of choosing a profile. */
const MANAGE_PROFILES = '__manage__'

function placeholder(modes: ChatModes): string {
  if (modes.plan) return 'Describe the task. Clippy plans first and waits for your OK.'
  if (modes.safe) return 'Ask about the files here. Nothing will be changed.'
  return 'Ask Clippy to do something in this folder…'
}

export function Composer({
  disabledReason,
  running,
  modes,
  onModes,
  onSend,
  onCommand,
  skills,
  profiles,
  profileRef,
  onProfile,
  onManageProfiles,
  model,
  onModel,
  onStop,
  attachments,
  capturing,
  shortcut,
  onCapture,
  onRemoveAttachment,
  onCaptureSettings,
  draft,
  append,
  voice,
  liveVoice,
  focusKey
}: Props): React.JSX.Element {
  const [text, setText] = useState('')
  const profileModel = profiles.find((p) => p.ref === profileRef)?.def.model ?? null
  const [problem, setProblem] = useState<string | null>(null)
  const [pick, setPick] = useState(0)
  const [hideHelp, setHideHelp] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  // The message box grows with what you type, up to about ten lines (Round 3).
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`
    // Scroll only once the box is at its tallest (no stray scrollbar in a short box).
    el.style.overflowY = el.scrollHeight > 240 ? 'auto' : 'hidden'
  }, [text])

  // Help as you type: commands while typing "/name", skills while typing "/skill name".
  const commandHelp = suggestCommands(text)
  const skillHelp = suggestSkills(text, skills)
  const help: { key: string; label: string; detail: string; insert: string }[] = hideHelp
    ? []
    : commandHelp.length
      ? commandHelp.map((c) => ({ key: c.name, label: `/${c.name}${c.args ? ` ${c.args}` : ''}`, detail: c.description, insert: `/${c.name} ` }))
      : skillHelp.map((s) => ({ key: s.id, label: s.name, detail: s.id, insert: `/skill ${s.id} ` }))
  const picked = help.length ? Math.min(pick, help.length - 1) : -1

  const complete = (insert: string): void => {
    setText(insert)
    setPick(0)
    box.current?.focus()
  }

  useEffect(() => {
    if (!draft) return
    setText(draft.text)
    box.current?.focus()
  }, [draft])

  useEffect(() => {
    if (focusKey) box.current?.focus()
  }, [focusKey])

  useEffect(() => {
    if (!append) return
    setText((t) => (t.trim() ? `${t.replace(/\s+$/, '')} ${append.text}` : append.text))
    box.current?.focus()
  }, [append])
  const disabled = Boolean(disabledReason)

  const submit = (): void => {
    const value = text.trim()
    if (!value || disabled || running) return
    const action = parseSlash(value, skills)
    if (action?.kind === 'problem') {
      setProblem(action.message)
      return
    }
    setProblem(null)
    if (action) onCommand(action)
    else onSend(value)
    setText('')
  }

  const modeNote = 'Saved with this chat. A new chat starts with both off.'
  return (
    <footer className="composer">
      {help.length > 0 && (
        <ul className="slash-help" role="listbox" aria-label="Commands">
          {help.map((h, i) => (
            <li key={h.key} role="option" aria-selected={i === picked}>
              <button className={i === picked ? 'active' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => complete(h.insert)}>
                <span className="slash-name mono">{h.label}</span>
                <span className="slash-detail">{h.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p className="composer-problem" role="alert">
          {problem}
        </p>
      )}
      {/* Round 3: one rounded box holds the message, what's attached, and every control. */}
      <div className={`composer-card${disabled ? ' disabled' : ''}`}>
        {attachments.length > 0 && (
          <ul className="attachments" aria-label="Screenshots to send with the next message">
            {attachments.map((a) => (
              <li key={a.id} className="attachment">
                <img src={a.thumbnail} alt={a.name} />
                <span className="attachment-name">{a.name}</span>
                <button className="attachment-remove" onClick={() => onRemoveAttachment(a.id)} aria-label={`Remove ${a.name}`} title="Remove">
                  <Icon icon={X} size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={box}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setProblem(null)
            setHideHelp(false)
          }}
          onKeyDown={(e) => {
            if (help.length && !e.nativeEvent.isComposing) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                setPick((picked + (e.key === 'ArrowDown' ? 1 : help.length - 1)) % help.length)
                return
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                setHideHelp(true)
                return
              }
              // Tab completes; so does Enter, unless the command is already typed in full.
              const choice = help[picked]!
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && text.trim() !== choice.insert.trim())) {
                e.preventDefault()
                complete(choice.insert)
                return
              }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={disabledReason ?? (attachments.length ? 'Ask about the screenshot…' : placeholder(modes))}
          disabled={disabled}
          rows={1}
          aria-label="Message"
          title="Enter to send, Shift+Enter for a new line, / for commands"
        />
        <div className="composer-tools" role="group" aria-label="Chat modes and tools">
          <div className="composer-row composer-settings">
            <label
              className="select-pill"
              title="The agent profile for this chat: its model and what the agent may do. Changes apply from the next message; its instructions only to a new chat."
            >
              <Icon icon={Bot} size={14} />
              <select
                className="profile-select"
                aria-label="Profile"
                value={profileRef ?? ''}
                disabled={disabled || running}
                onChange={(e) => {
                  if (e.target.value === MANAGE_PROFILES) onManageProfiles()
                  else onProfile(e.target.value || null)
                }}
              >
                <option value="">Default profile</option>
                {profiles.map((p) => (
                  <option key={p.ref} value={p.ref}>
                    {p.def.name}
                    {p.scope === 'team' ? ' (team)' : ''} · {modelName(p.def.model)}
                  </option>
                ))}
                {profileRef && !profiles.some((p) => p.ref === profileRef) && <option value={profileRef}>(not available)</option>}
                <option disabled>──────────</option>
                <option value={MANAGE_PROFILES}>Manage profiles…</option>
              </select>
            </label>
            <label
              className="select-pill"
              title="The model for this chat. Opus is the most capable; Sonnet and Haiku are faster and cost less. Changes apply from the next message."
            >
              <Icon icon={Cpu} size={14} />
              <select
                className="profile-select model-select"
                aria-label="Model"
                value={model ?? ''}
                disabled={disabled || running}
                onChange={(e) => onModel(e.target.value || null)}
              >
                <option value="">{profileModel ? `${modelName(profileModel)} (profile)` : 'Default model'}</option>
                {MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="composer-row composer-actions">
            <label
              className={`mode-pill${modes.plan ? ' on' : ''}`}
              title={running ? 'Plan mode can be changed between messages.' : `Plan mode: the agent proposes a plan first and changes nothing until you approve it. ${modeNote}`}
            >
              <input type="checkbox" checked={modes.plan} disabled={disabled || running} onChange={(e) => onModes({ plan: e.target.checked })} />
              <Icon icon={ListChecks} size={14} />
              Plan
            </label>
            <label
              className={`mode-pill${modes.safe ? ' on' : ''}`}
              title={`Safe mode: read-only tools only; changes are refused. Applies right away. ${modeNote}`}
            >
              <input type="checkbox" checked={modes.safe} disabled={disabled} onChange={(e) => onModes({ safe: e.target.checked })} />
              <Icon icon={ShieldCheck} size={14} />
              Safe
            </label>
            <span className="composer-divider" aria-hidden />
            <button
              className="composer-icon"
              onClick={onCapture}
              onContextMenu={(e) => {
                e.preventDefault()
                onCaptureSettings()
              }}
              disabled={capturing}
              aria-label={capturing ? 'Capturing the screen' : 'Capture the screen'}
              title={`Capture the screen and attach it to your next message${shortcut ? ` (${displayAccelerator(shortcut)} from any app)` : ''}. Right-click for capture settings.`}
            >
              <Icon icon={Camera} size={17} />
              <span className="composer-icon-label quiet">{capturing ? 'Capturing…' : 'Capture'}</span>
            </button>
            {voice && (
              <button
                className={`composer-icon mic${voice.phase === 'recording' ? ' on' : ''}`}
                disabled={disabled || voice.phase === 'transcribing'}
                onPointerDown={(e) => {
                  e.preventDefault()
                  voice.onPress()
                }}
                onPointerUp={() => voice.onRelease()}
                onPointerLeave={() => voice.phase === 'recording' && voice.onRelease()}
                aria-pressed={voice.phase === 'recording'}
                aria-label="Hold to talk"
                title={`Hold to talk${voice.holdKeyName ? ` (or hold ${voice.holdKeyName})` : ''}. Speech is turned into text on this Mac.`}
              >
                <Icon icon={Mic} size={17} />
                {voice.phase === 'idle' ? (
                  <span className="composer-icon-label quiet">Talk</span>
                ) : (
                  <span className="composer-icon-label">{voice.phase === 'recording' ? 'Listening…' : 'Writing…'}</span>
                )}
              </button>
            )}
            {liveVoice && (
              <button
                className={`composer-icon mic${liveVoice.on ? ' on' : ''}`}
                onClick={liveVoice.toggle}
                aria-pressed={liveVoice.on}
                aria-label={liveVoice.on ? 'End voice mode' : 'Voice mode'}
                title={liveVoice.on ? 'End voice mode (Esc)' : 'Voice mode: talk back and forth without holding a key. Speech is turned into text on this Mac.'}
              >
                <Icon icon={AudioLines} size={17} />
                {liveVoice.on ? <span className="composer-icon-label">End voice</span> : <span className="composer-icon-label quiet">Voice</span>}
              </button>
            )}
            <span className="composer-spacer" />
            {running ? (
              <button className="round-button stop" onClick={onStop} aria-label="Stop" title="Stop the agent">
                <Icon icon={Square} size={11} fill="currentColor" />
              </button>
            ) : (
              <button className="round-button send" onClick={submit} disabled={disabled || !text.trim()} aria-label="Send" title="Send (Enter)">
                <Icon icon={ArrowUp} size={16} strokeWidth={2.2} />
              </button>
            )}
          </div>
        </div>
      </div>
    </footer>
  )
}

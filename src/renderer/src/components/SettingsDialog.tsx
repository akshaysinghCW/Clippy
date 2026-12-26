import { useEffect, useRef, useState } from 'react'
import type { WebChoice } from '@shared/web'
import { HOLD_KEYS, VOICE_MODELS, type VoiceSettings } from '@shared/voice'
import { displayAccelerator } from '@shared/accelerator'
import type { AppState, ApprovalMode, DesktopSettings, NetworkMode, ShellSettings, ThemeSetting } from '@shared/types'
import { errorMessage } from '../errors'
import { AccountPanel } from './AccountPanel'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  app: AppState
  running: boolean
  onState: (state: AppState) => void
  onChangeKey: () => void
  onCaptureSettings: () => void
  onUsage: () => void
  onClose: () => void
}

const APPROVAL_LABEL: Record<ApprovalMode, string> = {
  writes: 'Ask before file changes and commands',
  all: 'Ask before every file tool and command',
  off: "Don't ask"
}

const KEY_LABEL = { env: 'From the ANTHROPIC_API_KEY environment variable', stored: 'Saved, encrypted with your Keychain' } as const

export function SettingsDialog({ app, running, onState, onChangeKey, onCaptureSettings, onUsage, onClose }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const apply = async (fn: () => Promise<AppState>): Promise<void> => {
    setError(null)
    try {
      onState(await fn())
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  const isMac = navigator.userAgent.includes('Mac')
  const desktop = (next: Partial<Pick<DesktopSettings, 'theme' | 'notifications' | 'openAtLogin' | 'vibrancy'>>): void =>
    void apply(() => api.setDesktopSettings(next))
  const shell = (next: Partial<ShellSettings>): void => void apply(() => api.setShellSettings(next))

  return (
    <dialog ref={dialogRef} className="skills-dialog settings-dialog" onClose={onClose} aria-labelledby="settings-title">
      <div className="dialog-head">
        <h2 id="settings-title">Settings</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}

      <section className="settings-section">
        <h3>General</h3>
        <div className="settings-row">
          <span>
            Anthropic API key
            <small>{app.key.source ? KEY_LABEL[app.key.source] : 'Not set'}</small>
          </span>
          <button
            disabled={running}
            onClick={() => {
              dialogRef.current?.close()
              onChangeKey()
            }}
          >
            {app.key.hasKey ? 'Change…' : 'Add…'}
          </button>
        </div>
        <label className="settings-row">
          <span>Theme</span>
          <select value={app.desktop.theme} onChange={(e) => desktop({ theme: e.target.value as ThemeSetting })}>
            <option value="system">Same as macOS</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label className="settings-row">
          <span>
            Notifications
            <small>When an approval is needed or a run finishes while the app isn&apos;t in front.</small>
          </span>
          <input type="checkbox" checked={app.desktop.notifications} onChange={(e) => desktop({ notifications: e.target.checked })} />
        </label>
        <label className="settings-row">
          <span>
            Open at login
            <small>Start {app.appName} when you log in to your Mac. It waits in the menu bar.</small>
          </span>
          <input type="checkbox" checked={app.desktop.openAtLogin} onChange={(e) => desktop({ openAtLogin: e.target.checked })} />
        </label>
        {isMac && (
          <label className="settings-row">
            <span>
              See-through sidebar
              <small>The chat list lets your desktop show through, softly blurred, like Finder and Notes.</small>
            </span>
            <input type="checkbox" checked={app.desktop.vibrancy} onChange={(e) => desktop({ vibrancy: e.target.checked })} />
          </label>
        )}
        <SummonRow app={app} apply={apply} />
      </section>

      <section className="settings-section">
        <h3>Account</h3>
        <AccountPanel app={app} onState={onState} />
      </section>

      <BackendSection app={app} running={running} />

      <section className="settings-section">
        <h3>Agent</h3>
        <label className="settings-row">
          <span>
            Approvals
            <small>Which tool calls wait for you. Applies right away, even mid-run.</small>
          </span>
          <select value={app.approvalMode} onChange={(e) => void apply(() => api.setApprovalMode(e.target.value as ApprovalMode))}>
            {(Object.keys(APPROVAL_LABEL) as ApprovalMode[]).map((m) => (
              <option key={m} value={m}>
                {APPROVAL_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="settings-row">
          <span>
            Shell commands
            <small>Always run in a sandbox that can only write inside the working folder. Applies from the next message.</small>
          </span>
          <input type="checkbox" checked={app.shell.enabled} onChange={(e) => shell({ enabled: e.target.checked })} />
        </label>
        {app.shell.enabled && (
          <label className="settings-row">
            <span>
              Network for commands
              <small>Applies from the next message.</small>
            </span>
            <select value={app.shell.network} onChange={(e) => shell({ network: e.target.value as NetworkMode })}>
              <option value="off">Off</option>
              <option value="ask">Ask for each host</option>
            </select>
          </label>
        )}
        {(['search', 'fetch'] as const).map((which) => (
          <label className="settings-row" key={which}>
            <span>
              {which === 'search' ? 'Web search' : 'Reading web pages'}
              <small>
                {which === 'search'
                  ? 'The agent can search the web. What it searches for leaves your Mac.'
                  : 'The agent can read a web page by its address (not pages on this Mac or your local network).'}{' '}
                In safe and plan mode it always asks.
                {app.teamSettings?.guardrails.blockedTools.includes('Web') ? ' Your team has turned web tools off.' : ''}
              </small>
            </span>
            <select value={app.web[which]} onChange={(e) => void apply(() => api.setWebSettings({ [which]: e.target.value as WebChoice }))}>
              <option value="ask">Ask each time</option>
              <option value="allow">Allow</option>
              <option value="off">Off</option>
            </select>
          </label>
        ))}
      </section>

      <VoiceSection app={app} apply={apply} />

      <ComputerSection app={app} apply={apply} />

      <section className="settings-section">
        <h3>Usage</h3>
        <div className="settings-row">
          <span>
            ${app.usage.monthSpend.toFixed(2)} this month{app.usage.budget !== null ? ` of $${app.usage.budget.toFixed(2)}` : ''}
            <small>{app.usage.teamName ? `In ${app.usage.teamName}. ` : ''}Billed to your own API key.</small>
          </span>
          <button
            onClick={() => {
              dialogRef.current?.close()
              onUsage()
            }}
          >
            Usage…
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>Screen capture</h3>
        <div className="settings-row">
          <span>
            Global shortcut
            <small>{displayAccelerator(app.capture.shortcut)}{app.capture.shortcut && !app.capture.shortcutActive ? ' (not working: another app may use it)' : ''}</small>
          </span>
          <button
            onClick={() => {
              dialogRef.current?.close()
              onCaptureSettings()
            }}
          >
            Capture settings…
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>About</h3>
        <div className="settings-row">
          <span>
            {app.appName} {app.desktop.version}
            <small className="mono">{app.desktop.dataFolder}</small>
          </span>
          <button onClick={() => void api.revealDataFolder()}>Show data folder</button>
        </div>
        <div className="settings-row">
          <span>
            Backups of your chats
            <small>
              {app.backups.length
                ? `Made daily; the last ${app.backups.length} are kept. Newest: ${new Date(app.backups[0]!.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.`
                : 'Made daily, the last seven kept. The first one is made shortly after the app starts.'}
            </small>
          </span>
          {app.backups.length > 0 && (
            <select
              value=""
              disabled={running}
              aria-label="Restore a backup"
              onChange={(e) => e.target.value && void apply(() => api.restoreBackup(e.target.value))}
            >
              <option value="">Restore…</option>
              {app.backups.map((b) => (
                <option key={b.name} value={b.name}>
                  {new Date(b.at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </option>
              ))}
            </select>
          )}
        </div>
      </section>
    </dialog>
  )
}

/** Computer use (Stage 25): off by default, with the permissions it needs and the apps it never touches. */
function ComputerSection({ app, apply }: { app: AppState; apply: (fn: () => Promise<AppState>) => Promise<void> }): React.JSX.Element {
  const c = app.computer
  const [apps, setApps] = useState(c.settings.blockedApps.join('\n'))
  useEffect(() => setApps(c.settings.blockedApps.join('\n')), [c.settings.blockedApps])
  const teamOff = app.teamSettings?.guardrails.blockedTools.includes('Computer') ?? false
  return (
    <section className="settings-section">
      <h3>Computer use</h3>
      <label className="settings-row">
        <span>
          Let the agent use other apps
          <small>
            It sees your main display and uses the mouse and keyboard, for things no connector can do. Every action waits for your
            approval, and Esc or Stop ends it. Not for scheduled tasks.{teamOff ? ' Your team has turned computer use off.' : ''}
            {!c.available ? ' This build doesn\u2019t include the computer-use helper (it needs Apple\u2019s command line tools to build).' : ''}
          </small>
        </span>
        <input
          type="checkbox"
          checked={c.settings.enabled}
          disabled={!c.available}
          onChange={(e) => void apply(() => api.setComputerSettings({ enabled: e.target.checked }))}
        />
      </label>
      {c.settings.enabled && (
        <>
          <div className="settings-row">
            <span>
              Screen Recording
              <small>{c.permissions.screen === 'granted' ? 'Allowed.' : 'Needed for screenshots. Allow Clippy, then restart it.'}</small>
            </span>
            {c.permissions.screen !== 'granted' && <button onClick={() => void api.openPrivacySettings('screen')}>Open Settings…</button>}
          </div>
          <div className="settings-row">
            <span>
              Accessibility
              <small>{c.permissions.accessibility ? 'Allowed.' : 'Needed to click and type. macOS asks, then lists Clippy under Accessibility.'}</small>
            </span>
            {!c.permissions.accessibility && (
              <span>
                <button onClick={() => void apply(() => api.requestAccessibility())}>Ask macOS</button>{' '}
                <button className="link" onClick={() => void api.openPrivacySettings('accessibility')}>
                  Open Settings…
                </button>
              </span>
            )}
          </div>
          <label className="team-field">
            <span>Never use these apps either (one per line: a name, or a bundle id)</span>
            <textarea
              rows={3}
              value={apps}
              onChange={(e) => setApps(e.target.value)}
              onBlur={() => void apply(() => api.setComputerSettings({ blockedApps: apps.split('\n').map((a) => a.trim()).filter(Boolean) }))}
              placeholder="Mail\ncom.apple.Notes"
            />
          </label>
          <p className="panel-empty">Always off limits: {c.alwaysBlocked.join(', ')}. Screenshots are sent to Anthropic with your messages, so close anything private first.</p>
        </>
      )}
    </section>
  )
}

/** Voice (Stage 26): the speech model, push-to-talk and reading aloud. */
function VoiceSection({ app, apply }: { app: AppState; apply: (fn: () => Promise<AppState>) => Promise<void> }): React.JSX.Element {
  const v = app.voice
  const set = (next: Partial<VoiceSettings>): void => void apply(() => api.setVoiceSettings(next))
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [shortcut, setShortcut] = useState(v.settings.shortcut)
  useEffect(() => setShortcut(v.settings.shortcut), [v.settings.shortcut])
  useEffect(() => {
    const load = (): void => setVoices(window.speechSynthesis.getVoices().filter((x) => x.localService))
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load)
  }, [])
  const model = VOICE_MODELS.find((m) => m.id === v.settings.model)!
  const status = v.status
  return (
    <section className="settings-section">
      <h3>Voice</h3>
      <div className="settings-row">
        <span>
          Speech model
          <small>
            {status.state === 'ready'
              ? `${model.name} model downloaded. Speech is turned into text on this Mac.`
              : status.state === 'downloading'
                ? `Downloading\u2026 ${Math.round(status.progress * 100)}%`
                : status.state === 'error'
                  ? `The download didn\u2019t finish: ${status.message}`
                  : `Talking needs a speech model (about ${model.approxMB} MB), downloaded once. Nothing you say leaves your Mac.`}
          </small>
        </span>
        <span>
          <select value={v.settings.model} disabled={status.state === 'downloading'} onChange={(e) => set({ model: e.target.value as VoiceSettings['model'] })} aria-label="Language">
            {VOICE_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>{' '}
          {status.state === 'downloading' ? (
            <button onClick={() => void apply(() => api.cancelVoiceDownload())}>Cancel</button>
          ) : status.state === 'ready' ? (
            <button className="link danger" onClick={() => void apply(() => api.removeVoiceModel())}>
              Delete
            </button>
          ) : (
            <button onClick={() => void apply(() => api.downloadVoiceModel())}>Download…</button>
          )}
        </span>
      </div>
      {v.microphone === 'denied' && (
        <p className="approval-error">The microphone is blocked for Clippy. Allow it in System Settings → Privacy &amp; Security → Microphone.</p>
      )}
      <label className="settings-row">
        <span>
          Hold to talk
          <small>Hold this key in the window while you speak (or hold the Talk button).</small>
        </span>
        <select value={v.settings.holdKey} onChange={(e) => set({ holdKey: e.target.value })}>
          {HOLD_KEYS.map((k) => (
            <option key={k.code} value={k.code}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      <form
        className="settings-row"
        onSubmit={(e) => {
          e.preventDefault()
          set({ shortcut: shortcut.trim() })
        }}
      >
        <span>
          Talk from any app
          <small>
            Press once to start, again to stop; the window comes forward with your words. For example Alt+Shift+Space.
            {v.settings.shortcut && !v.shortcutActive ? ' It isn\u2019t working: another app may have it.' : ''}
          </small>
        </span>
        <span>
          <input value={shortcut} onChange={(e) => setShortcut(e.target.value)} placeholder="Off" aria-label="Talk shortcut" size={16} />{' '}
          <button type="submit">Save</button>
        </span>
      </form>
      <label className="settings-row">
        <span>
          Send straight away
          <small>Send what you said without checking it in the box first.</small>
        </span>
        <input type="checkbox" checked={v.settings.sendImmediately} onChange={(e) => set({ sendImmediately: e.target.checked })} />
      </label>
      <label className="settings-row">
        <span>
          Read answers aloud
          <small>Every answer is read out when it finishes. Code and tables are summarised, not read out.</small>
        </span>
        <input type="checkbox" checked={v.settings.readAloud} onChange={(e) => set({ readAloud: e.target.checked })} />
      </label>
      <label className="settings-row">
        <span>Voice and speed</span>
        <span>
          <select value={v.settings.voiceName ?? ''} onChange={(e) => set({ voiceName: e.target.value || null })} aria-label="Voice">
            <option value="">The Mac’s default</option>
            {voices.map((x) => (
              <option key={x.name} value={x.name}>
                {x.name} ({x.lang})
              </option>
            ))}
          </select>{' '}
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={v.settings.rate}
            onChange={(e) => set({ rate: Number(e.target.value) })}
            aria-label="Speed"
          />
        </span>
      </label>
    </section>
  )
}

/** The shortcut that brings Clippy forward from any app (Stage 29). */
function SummonRow({ app, apply }: { app: AppState; apply: (fn: () => Promise<AppState>) => Promise<void> }): React.JSX.Element {
  const [value, setValue] = useState(app.summon.shortcut)
  useEffect(() => setValue(app.summon.shortcut), [app.summon.shortcut])
  return (
    <form
      className="settings-row"
      onSubmit={(e) => {
        e.preventDefault()
        void apply(() => api.setSummonShortcut(value.trim()))
      }}
    >
      <span>
        Bring Clippy forward
        <small>
          A shortcut that works from any app: the window comes forward, ready to type. Pressed again, it hides Clippy. For example
          Alt+Space.{app.summon.shortcut && !app.summon.active ? ' It isn\u2019t working: another app may have it.' : ''}
        </small>
      </span>
      <span>
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Off" aria-label="Summon shortcut" size={14} />{' '}
        <button type="submit">Save</button>
      </span>
    </form>
  )
}

/**
 * Settings → Team server (Dec 2026): use another Supabase project without
 * rebuilding. The project built into this copy stays the default (teammates
 * keep it); a project chosen here wins over it. Switching signs you out and
 * restarts Clippy.
 */
function BackendSection({ app, running }: { app: AppState; running: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const { builtIn, custom } = app.backend
  const ready = Boolean(url.trim() && key.trim()) && !busy
  const check = async (save: boolean): Promise<void> => {
    setBusy(true)
    setResult(null)
    try {
      setResult(save ? await api.setBackend(url, key) : await api.testBackend(url, key))
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }
  const backToBuiltIn = async (): Promise<void> => {
    setBusy(true)
    try {
      await api.useBuiltInBackend()
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) })
      setBusy(false)
    }
  }
  return (
    <section className="settings-section">
      <h3>Team server</h3>
      <div className="settings-row">
        <span>
          Supabase project
          <small>
            {custom
              ? `${custom}, chosen here. Built into this copy: ${builtIn ?? 'none'}.`
              : builtIn
                ? `${builtIn}, built into this copy. Accounts, teams and shared chats live there.`
                : 'None in this copy, so accounts and teams are off.'}
          </small>
        </span>
        <span className="settings-buttons">
          {custom && (
            <button disabled={running || busy} onClick={() => void backToBuiltIn()}>
              {builtIn ? 'Use built-in' : 'Remove'}
            </button>
          )}
          <button disabled={busy} onClick={() => (setOpen(!open), setResult(null))}>
            {open ? 'Cancel' : 'Change…'}
          </button>
        </span>
      </div>
      {open && (
        <div className="backend-form">
          <label className="team-field">
            <span>Project address</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcd.supabase.co" spellCheck={false} autoFocus />
          </label>
          <label className="team-field">
            <span>Publishable key</span>
            <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="sb_publishable_…" spellCheck={false} />
          </label>
          <small className="muted">
            In your Supabase project: the address is under Project Settings → Data API, and the publishable key under Project Settings → API Keys. Never use the secret key. Saving signs you out and restarts Clippy.
          </small>
          {result && (
            <p className={result.ok ? 'backend-ok' : 'backend-error'} role="status">
              {result.message}
            </p>
          )}
          <div className="backend-actions">
            <button disabled={!ready} onClick={() => void check(false)}>
              {busy ? 'Checking…' : 'Test'}
            </button>
            <button className="primary" disabled={!ready || running} onClick={() => void check(true)} title={running ? 'Wait until the agent has finished.' : undefined}>
              Save and restart
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

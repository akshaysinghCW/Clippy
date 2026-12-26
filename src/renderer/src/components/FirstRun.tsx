import { useState } from 'react'
import type { AppState } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
}

/** First-run setup for a new partner: what the app is, their API key, a working folder. */
export function FirstRun({ app, onState }: Props): React.JSX.Element {
  const [step, setStep] = useState<'welcome' | 'key' | 'folder'>('welcome')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const act = async (fn: () => Promise<AppState>, after?: (s: AppState) => void): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const s = await fn()
      onState(s)
      after?.(s)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const steps = ['welcome', 'key', 'folder'] as const
  return (
    <main className="first-run">
      <div className="first-run-card">
        <ol className="first-run-steps" aria-label="Setup steps">
          {steps.map((s, i) => (
            <li key={s} className={s === step ? 'current' : steps.indexOf(step) > i ? 'done' : undefined}>
              {['Welcome', 'API key', 'Working folder'][i]}
            </li>
          ))}
        </ol>

        {step === 'welcome' && (
          <>
            <h1>Welcome to {app.appName}</h1>
            <p>
              {app.appName} runs an AI agent (Claude) on your Mac, inside one folder you choose. It reads and writes files
              there, and can run commands in a sandbox. It asks before changing anything, unless you tell it not to.
            </p>
            <ul>
              <li>You use your own Anthropic API key. It stays on this Mac, encrypted with your Keychain.</li>
              <li>Your chats are saved on this Mac. Nothing is shared unless you share it.</li>
              <li>The agent can&apos;t see files outside the folder you choose.</li>
            </ul>
            <div className="first-run-actions">
              <button className="approve" onClick={() => setStep(app.key.hasKey ? 'folder' : 'key')}>
                Get started
              </button>
            </div>
          </>
        )}

        {step === 'key' && (
          <>
            <h1>Your Anthropic API key</h1>
            <p>
              Create a key in the{' '}
              <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
                Anthropic Console
              </a>{' '}
              (it starts with <code>sk-ant-</code>), then paste it here. Use costs are billed to your Anthropic account.
            </p>
            <form
              className="first-run-form"
              onSubmit={(e) => {
                e.preventDefault()
                if (key.trim()) void act(() => api.setApiKey(key), () => setStep('folder'))
              }}
            >
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="sk-ant-…"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                aria-label="Anthropic API key"
                autoFocus
              />
              <button type="submit" className="approve" disabled={!key.trim() || busy || !app.key.canStore}>
                Save key
              </button>
            </form>
            {!app.key.canStore && <p className="warn">Secure storage isn&apos;t available, so the key can&apos;t be saved.</p>}
          </>
        )}

        {step === 'folder' && (
          <>
            <h1>Choose a working folder</h1>
            <p>
              The agent works only inside this folder. Start with a new, empty folder, or one with a few files you&apos;d
              like help with. You can change it later.
            </p>
            {app.folder && <p className="first-run-folder">{app.folder}</p>}
            <div className="first-run-actions">
              <button disabled={busy} onClick={() => void act(() => api.chooseFolder())}>
                {app.folder ? 'Choose a different folder…' : 'Choose folder…'}
              </button>
              <button className="approve" disabled={!app.folder || !app.key.hasKey || busy} onClick={() => void act(() => api.finishFirstRun())}>
                Start using {app.appName}
              </button>
            </div>
          </>
        )}

        {error && (
          <p className="approval-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  )
}

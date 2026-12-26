import { useState } from 'react'
import type { AppState } from '@shared/types'

interface Props {
  app: AppState
  onSave: (key: string) => void
  onClear: () => void
  onCancel?: () => void
}

export function KeyPrompt({ app, onSave, onClear, onCancel }: Props): React.JSX.Element {
  const [key, setKey] = useState('')
  const fromEnv = app.key.source === 'env'

  return (
    <section className="key-prompt">
      <h2>Anthropic API key</h2>
      {fromEnv ? (
        <p>
          The key is coming from the <code>ANTHROPIC_API_KEY</code> environment variable, which takes priority. To use a
          different key, change that variable and restart the app.
        </p>
      ) : (
        <>
          <p>
            Paste your key from the Anthropic Console. It&apos;s stored encrypted in your macOS Keychain and only used by
            this app on this Mac. Alternatively, set <code>ANTHROPIC_API_KEY</code> before starting the app.
          </p>
          {!app.key.canStore && <p className="warn">Secure storage isn&apos;t available, so the key can&apos;t be saved.</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (key.trim()) onSave(key)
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
            />
            <button type="submit" disabled={!key.trim() || !app.key.canStore}>
              Save key
            </button>
          </form>
        </>
      )}
      <div className="key-actions">
        {app.key.source === 'stored' && (
          <button className="link danger" onClick={onClear}>
            Remove saved key
          </button>
        )}
        {onCancel && (
          <button className="link" onClick={onCancel}>
            Back to chat
          </button>
        )}
      </div>
    </section>
  )
}

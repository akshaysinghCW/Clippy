import { useEffect, useRef } from 'react'
import { displayAccelerator } from '@shared/accelerator'
import { SHORTCUTS } from '@shared/navHistory'
import { CloseButton } from './CloseButton'

/** The keyboard shortcut cheat sheet (⌘/), including the global ones you set (Stage 29). */
export function ShortcutsDialog({ globals, onClose }: { globals: { keys: string; what: string }[]; onClose: () => void }): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} className="skills-dialog" onClose={onClose} aria-labelledby="shortcuts-title">
      <div className="dialog-head">
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <CloseButton onClick={() => ref.current?.close()} />
      </div>
      <dl className="shortcut-list">
        {SHORTCUTS.map((s) => (
          <div key={s.keys} style={{ display: 'contents' }}>
            <dt>{s.keys}</dt>
            <dd>{s.what}</dd>
          </div>
        ))}
        {globals
          .filter((g) => g.keys)
          .map((g) => (
            <div key={g.what} style={{ display: 'contents' }}>
              <dt>{displayAccelerator(g.keys)}</dt>
              <dd>{g.what} (from any app)</dd>
            </div>
          ))}
      </dl>
      <p className="panel-empty">The shortcuts that work from any app are set in Settings. The mouse&apos;s back and forward buttons work too.</p>
    </dialog>
  )
}

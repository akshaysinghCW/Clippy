import { useEffect, useRef } from 'react'
import type { ReleaseNote } from '@shared/releaseNotes'
import { Markdown } from './Markdown'

/** Release notes (Stage 30): after an update, the versions you skipped; from Help, all of them. */
export function WhatsNewDialog({ notes, title, onClose }: { notes: ReleaseNote[]; title: string; onClose: () => void }): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} className="skills-dialog whats-new" onClose={onClose} aria-labelledby="whats-new-title">
      <div className="dialog-head">
        <h2 id="whats-new-title">{title}</h2>
        <button className="approve" onClick={() => ref.current?.close()}>
          OK
        </button>
      </div>
      {notes.map((n) => (
        <article key={n.version}>
          <h3>Version {n.version}</h3>
          <Markdown text={n.text} />
        </article>
      ))}
      {notes.length === 0 && <p className="panel-empty">No notes for this version.</p>}
    </dialog>
  )
}

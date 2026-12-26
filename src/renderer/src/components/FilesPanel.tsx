import { ChevronRight, File, FileCode, FileImage, FileSpreadsheet, FileText, Folder, Link } from 'lucide-react'
import { Icon } from './Icon'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FileEntry, FilePreview, GitState } from '@shared/types'
import { errorMessage } from '../errors'
import { ChangesView } from './ChangesView'
import { EditorDialog } from './EditorDialog'
import { commentsMessage, type FileComment } from '@shared/fileComments'

const api = window.clippy

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** The folder part of a relative path ("" for the working folder). */
function parentOf(path: string): string {
  const i = path.lastIndexOf('/')
  return i === -1 ? '' : path.slice(0, i)
}

function PreviewView({ preview, entry }: { preview: FilePreview | null; entry: FileEntry }): React.JSX.Element {
  if (!preview) return <p className="panel-empty">Loading preview…</p>
  switch (preview.kind) {
    case 'text':
      return (
        <>
          <pre className="preview-text">{preview.text || '(empty file)'}</pre>
          {preview.truncated && <p className="panel-empty">Showing the first 256 KB of {formatSize(preview.size)}.</p>}
        </>
      )
    case 'image':
      return <img className="preview-image" src={preview.dataUrl} alt={entry.name} />
    case 'document':
      return preview.thumbnail ? (
        <img className="preview-image preview-doc" src={preview.thumbnail} alt={`First page of ${entry.name}`} />
      ) : (
        <p className="panel-empty">No preview for this document. Use Open to view it.</p>
      )
    case 'binary':
      return <p className="panel-empty">Binary file, {formatSize(preview.size)}. Use Open to view it.</p>
    case 'too-large':
      return <p className="panel-empty">Too large to preview ({formatSize(preview.size)}). Use Open to view it.</p>
    case 'dir':
      return <p className="panel-empty">Folder.</p>
  }
}

interface TreeProps {
  dir: string
  depth: number
  entries: Record<string, FileEntry[] | undefined>
  expanded: Set<string>
  selected: string | null
  dropTarget: string | null
  onToggle: (entry: FileEntry) => void
  onSelect: (entry: FileEntry) => void
}

/** An icon for a file, from its extension (Round 2). */
function fileIcon(name: string): Parameters<typeof Icon>[0]['icon'] {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
  if (['csv', 'tsv', 'xlsx', 'xls', 'numbers', 'parquet'].includes(ext)) return FileSpreadsheet
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'tiff', 'bmp'].includes(ext)) return FileImage
  if (['md', 'txt', 'pdf', 'doc', 'docx', 'rtf', 'pages'].includes(ext)) return FileText
  if (['js', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'swift', 'c', 'h', 'cpp', 'css', 'html', 'json', 'yml', 'yaml', 'toml', 'sh', 'sql'].includes(ext)) return FileCode
  return File
}

function Tree({ dir, depth, entries, expanded, selected, dropTarget, onToggle, onSelect }: TreeProps): React.JSX.Element | null {
  const list = entries[dir]
  if (!list) return depth === 0 ? <p className="panel-empty">Loading…</p> : null
  if (list.length === 0) return depth === 0 ? <p className="panel-empty">This folder is empty. Drop files here to add them.</p> : null
  return (
    <ul className="tree" role={depth === 0 ? 'tree' : 'group'}>
      {list.map((e) => {
        const isDir = e.kind === 'dir'
        const open = isDir && expanded.has(e.path)
        return (
          <li key={e.path} role="treeitem" aria-expanded={isDir ? open : undefined} aria-selected={selected === e.path}>
            <button
              className={`tree-row${selected === e.path ? ' selected' : ''}${dropTarget === e.path ? ' drop' : ''}`}
              style={{ paddingLeft: 8 + depth * 14 }}
              data-dir={isDir ? e.path : parentOf(e.path)}
              onClick={() => (isDir ? onToggle(e) : onSelect(e))}
              onDoubleClick={() => !isDir && void api.openFile(e.path)}
              title={e.path}
            >
              <span className={`tree-chevron${open ? ' open' : ''}`} aria-hidden>
                {isDir && <Icon icon={ChevronRight} size={12} />}
              </span>
              <Icon icon={isDir ? Folder : e.kind === 'link' ? Link : fileIcon(e.name)} className={isDir ? 'tree-icon folder' : 'tree-icon'} />
              <span className="tree-name">{e.name}</span>
            </button>
            {open && (
              <Tree
                dir={e.path}
                depth={depth + 1}
                entries={entries}
                expanded={expanded}
                selected={selected}
                dropTarget={dropTarget}
                onToggle={onToggle}
                onSelect={onSelect}
              />
            )}
          </li>
        )
      })}
    </ul>
  )
}

interface FilesPanelProps {
  folder: string
  chatId: string | null
  git: GitState | null
  /** Bumped when the chat's file changes may have changed. */
  changesKey: number
  turnOrder: string[]
  /** Git on this Mac (Stage 31), for Install Git. */
  gitTools: { installed: boolean; installing: boolean }
  /** Send your comments on a file to the agent (Stage 28); resolves false if they couldn't be sent. */
  onSendComments: (message: string) => Promise<boolean>
}

export function FilesPanel({ folder, chatId, git, changesKey, turnOrder, onSendComments, gitTools }: FilesPanelProps): React.JSX.Element {
  const [tab, setTab] = useState<'files' | 'changes'>('files')
  const [editing, setEditing] = useState<string | null>(null)
  /** Comments on parts of files, by file (Stage 28). */
  const [comments, setComments] = useState<Record<string, FileComment[]>>({})
  const [selection, setSelection] = useState('')
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const previewRef = useRef<HTMLDivElement>(null)

  // Text selected inside the preview, for a comment.
  useEffect(() => {
    const onChange = (): void => {
      const sel = window.getSelection()
      const inside = sel && sel.rangeCount > 0 && previewRef.current?.contains(sel.getRangeAt(0).commonAncestorContainer)
      setSelection(inside ? sel!.toString().trim() : '')
    }
    document.addEventListener('selectionchange', onChange)
    return () => document.removeEventListener('selectionchange', onChange)
  }, [])
  const [entries, setEntries] = useState<Record<string, FileEntry[] | undefined>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<FileEntry | null>(null)
  const [preview, setPreview] = useState<FilePreview | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded
  const selectedRef = useRef(selected)
  selectedRef.current = selected

  const load = useCallback(async (dir: string) => {
    try {
      const list = await api.listFiles(dir)
      setEntries((prev) => ({ ...prev, [dir]: list }))
    } catch {
      // The folder was removed or renamed: forget it.
      setEntries((prev) => ({ ...prev, [dir]: undefined }))
      setExpanded((prev) => {
        const next = new Set(prev)
        next.delete(dir)
        return next
      })
    }
  }, [])

  const showPreview = useCallback(async (entry: FileEntry) => {
    setPreview(null)
    try {
      setPreview(await api.previewFile(entry.path))
    } catch (err) {
      setSelected(null)
      setError(errorMessage(err))
    }
  }, [])

  // A new folder starts from scratch.
  useEffect(() => {
    setEntries({})
    setExpanded(new Set())
    setSelected(null)
    setPreview(null)
    setError(null)
    void load('')
  }, [folder, load])

  // Live updates: reload what's on screen, and the preview if its file changed.
  useEffect(
    () =>
      api.onFilesChanged(() => {
        void load('')
        for (const dir of expandedRef.current) void load(dir)
        const sel = selectedRef.current
        if (sel) void showPreview(sel)
      }),
    [load, showPreview]
  )

  const toggle = (entry: FileEntry): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(entry.path)) next.delete(entry.path)
      else {
        next.add(entry.path)
        void load(entry.path)
      }
      return next
    })
  }

  const select = (entry: FileEntry): void => {
    setError(null)
    setSelected(entry)
    void showPreview(entry)
  }

  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  /** The folder a drop lands in: the row under the pointer's folder, or the working folder. */
  const dropDir = (e: React.DragEvent): string => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-dir]')
    return row?.dataset.dir ?? ''
  }

  return (
    <aside
      className={`files-panel${dropTarget !== null ? ' dropping' : ''}`}
      aria-label="Files in the working folder"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setDropTarget(dropDir(e))
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null)
      }}
      onDrop={(e) => {
        e.preventDefault()
        const dir = dropDir(e)
        setDropTarget(null)
        const dropped = Array.from(e.dataTransfer.files)
        void act(async () => {
          const added = await api.addDroppedFiles(dropped, dir)
          if (dir) setExpanded((prev) => new Set(prev).add(dir))
          await load(dir)
          const first = added[0]
          if (first && dropped.length === 1) {
            const list = await api.listFiles(dir)
            const entry = list.find((x) => x.path === first)
            if (entry && entry.kind !== 'dir') select(entry)
          }
        })
      }}
    >
      <div className="panel-head">
        <div className="panel-tabs segmented" role="tablist" aria-label="Files panel">
          <button role="tab" aria-selected={tab === 'files'} className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>
            Files
          </button>
          <button role="tab" aria-selected={tab === 'changes'} className={tab === 'changes' ? 'active' : ''} onClick={() => setTab('changes')}>
            Changes{git?.kind === 'repo' && git.info.files.length ? ` \u00b7 ${git.info.files.length}` : ''}
          </button>
        </div>
        {tab === 'files' && (
          <span className="panel-hint">{dropTarget !== null ? `Drop to add to ${dropTarget || 'the folder'}` : 'Drop files here to add them'}</span>
        )}
      </div>
      {tab === 'changes' ? (
        <div className="tree-wrap">
          <ChangesView chatId={chatId} git={git} refreshKey={changesKey} turnOrder={turnOrder} gitTools={gitTools} />
        </div>
      ) : (
        <>
      <div className="tree-wrap">
        <Tree
          dir=""
          depth={0}
          entries={entries}
          expanded={expanded}
          selected={selected?.path ?? null}
          dropTarget={dropTarget}
          onToggle={toggle}
          onSelect={select}
        />
      </div>
      {error && (
        <p className="approval-error panel-error" role="alert">
          {error}
        </p>
      )}
      {selected && (
        <section className="preview" aria-label={`Preview of ${selected.name}`}>
          <div className="preview-head">
            <span className="preview-name" title={selected.path}>
              {selected.path}
            </span>
            <span className="preview-size">{formatSize(selected.size)}</span>
          </div>
          <div className="preview-actions">
            {preview?.kind === 'text' && !preview.truncated && preview.size <= 1024 * 1024 && (
              <button onClick={() => setEditing(selected.path)}>Edit</button>
            )}
            <button onClick={() => void act(() => api.openFile(selected.path))}>Open</button>
            <button onClick={() => void act(() => api.revealFile(selected.path))}>Show in Finder</button>
            <button
              className="reject"
              onClick={() =>
                void act(async () => {
                  if (await api.trashFile(selected.path)) {
                    setSelected(null)
                    setPreview(null)
                  }
                })
              }
            >
              Move to Trash
            </button>
          </div>
          {preview?.kind === 'text' && (
            <div className="file-comments">
              {noteFor !== null ? (
                <form
                  className="team-inline"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!note.trim()) return
                    setComments((c) => ({ ...c, [selected.path]: [...(c[selected.path] ?? []), { quote: noteFor, note: note.trim() }] }))
                    setNoteFor(null)
                    setNote('')
                  }}
                >
                  <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Your comment on the selected text" aria-label="Comment" />
                  <button type="submit" className="approve" disabled={!note.trim()}>
                    Add
                  </button>
                  <button type="button" className="link" onClick={() => setNoteFor(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <button className="link" disabled={!selection} onClick={() => setNoteFor(selection)} title="Select text in the preview first">
                  Comment on the selection
                </button>
              )}
              {(comments[selected.path] ?? []).length > 0 && (
                <>
                  <ol className="comment-list">
                    {comments[selected.path]!.map((c, i) => (
                      <li key={i}>
                        <q>{c.quote.length > 60 ? `${c.quote.slice(0, 60)}\u2026` : c.quote}</q> {c.note}{' '}
                        <button
                          className="link"
                          aria-label="Remove comment"
                          onClick={() => setComments((all) => ({ ...all, [selected.path]: all[selected.path]!.filter((_, j) => j !== i) }))}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ol>
                  <button
                    className="approve"
                    onClick={() =>
                      void onSendComments(commentsMessage(selected.path, comments[selected.path]!)).then(
                        (sent) => sent && setComments((all) => ({ ...all, [selected.path]: [] }))
                      )
                    }
                  >
                    Send {comments[selected.path]!.length === 1 ? 'the comment' : `${comments[selected.path]!.length} comments`} to the agent
                  </button>
                </>
              )}
            </div>
          )}
          <div className="preview-body" ref={previewRef}>
            <PreviewView preview={preview} entry={selected} />
          </div>
        </section>
      )}
      {editing && <EditorDialog path={editing} onClose={() => setEditing(null)} />}
        </>
      )}
    </aside>
  )
}

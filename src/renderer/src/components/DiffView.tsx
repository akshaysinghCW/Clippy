import { diffStats, lineDiff } from '@shared/textDiff'

/** A line diff of an edit: removed lines in red, added in green, long unchanged stretches folded. */
export function DiffView({ before, after, title }: { before: string; after: string; title?: string }): React.JSX.Element {
  const rows = lineDiff(before, after)
  const stats = diffStats(rows)
  return (
    <div className="diff-view">
      <div className="diff-head">
        {title && <span className="mono">{title}</span>}
        <span className="diff-stats">
          <span className="diff-add-count">+{stats.added}</span> <span className="diff-del-count">−{stats.removed}</span>
        </span>
      </div>
      <pre className="diff-body">
        {rows.map((r, i) =>
          r.type === 'gap' ? (
            <div key={i} className="diff-gap">
              … {r.count} unchanged line{r.count === 1 ? '' : 's'}
            </div>
          ) : (
            <div key={i} className={`diff-${r.type}`}>
              <span className="diff-sign" aria-hidden>
                {r.type === 'add' ? '+' : r.type === 'del' ? '−' : ' '}
              </span>
              {r.text || ' '}
            </div>
          )
        )}
      </pre>
    </div>
  )
}

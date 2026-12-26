import { useEffect, useState } from 'react'
import type { ComputerOverlayState } from '@shared/types'

const api = window.clippy

/** The small floating panel while the agent uses the computer: what it's doing, approve or reject, and Stop. */
export function ComputerOverlay(): React.JSX.Element {
  const [state, setState] = useState<ComputerOverlayState>({ active: false, status: '', pending: null })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void api.computerOverlayState().then(setState, () => {})
    return api.onComputerOverlay(setState)
  }, [])

  const answer = async (approve: boolean): Promise<void> => {
    if (!state.pending) return
    setBusy(true)
    try {
      await api.respondApproval(state.pending.approvalId, approve ? { behavior: 'approve' } : { behavior: 'reject', reason: 'The user rejected this action.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="overlay" role="dialog" aria-label="Clippy is using your computer">
      <div className="overlay-head">
        <span className="overlay-dot" aria-hidden />
        <strong>Clippy is using your computer</strong>
      </div>
      <div className="overlay-status">{state.pending ? state.pending.label : state.status || 'Working…'}</div>
      <div className="overlay-actions">
        {state.pending && (
          <>
            <button className="approve" disabled={busy} onClick={() => void answer(true)}>
              Approve
            </button>
            <button disabled={busy} onClick={() => void answer(false)}>
              Reject
            </button>
          </>
        )}
        <button className="stop" onClick={() => void api.stop()} title="Esc also stops it">
          Stop (Esc)
        </button>
      </div>
    </div>
  )
}

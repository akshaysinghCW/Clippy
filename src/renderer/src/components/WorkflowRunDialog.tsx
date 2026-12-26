import { useEffect, useRef } from 'react'
import type { WorkflowInfo } from '@shared/workflows'
import { WorkflowInputsForm } from './WorkflowsPanel'
import { CloseButton } from './CloseButton'

/** Before a workflow runs (Stage 35): its inputs. */
export function WorkflowRunDialog({ w, onRun, onClose }: { w: WorkflowInfo; onRun: (inputs: Record<string, string>) => void; onClose: () => void }): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className="skills-dialog" onClose={onClose} aria-labelledby="run-workflow-title">
      <div className="dialog-head">
        <h2 id="run-workflow-title">Run “{w.def.name}”</h2>
        <CloseButton onClick={() => ref.current?.close()} />
      </div>
      {w.def.description && <p className="dialog-intro">{w.def.description}</p>}
      <p className="dialog-intro">
        It runs in a new chat: {w.def.steps.length} step{w.def.steps.length === 1 ? '' : 's'} ({w.def.steps.map((s) => s.name).join(' → ')}), each asking
        for approval as usual.
      </p>
      <WorkflowInputsForm
        w={w}
        busy={false}
        onCancel={() => ref.current?.close()}
        onRun={(inputs) => {
          onRun(inputs)
          ref.current?.close()
        }}
      />
    </dialog>
  )
}

import { useEffect, useRef, useState } from 'react'
import { acceleratorFromKey, DEFAULT_CAPTURE_SHORTCUT, displayAccelerator } from '@shared/accelerator'
import type { AppState, CaptureState } from '@shared/types'
import { errorMessage } from '../errors'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  capture: CaptureState
  onState: (state: AppState) => void
  onClose: () => void
}

const PERMISSION_TEXT: Record<CaptureState['permission'], string> = {
  granted: 'Screen Recording is allowed.',
  'not-determined': 'macOS asks for Screen Recording permission the first time you capture.',
  denied: 'Screen Recording is turned off for this app. Turn it on in System Settings, then quit and reopen the app.',
  restricted: 'Screen Recording is blocked on this Mac (for example by a device management profile).',
  unknown: 'The app couldn’t check Screen Recording permission.'
}

export function CaptureSettings({ capture, onState, onClose }: Props): React.JSX.Element {
  const [recording, setRecording] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const setShortcut = async (accelerator: string): Promise<void> => {
    setError(null)
    try {
      onState(await api.setCaptureShortcut(accelerator))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <dialog ref={dialogRef} className="skills-dialog capture-dialog" onClose={onClose} aria-labelledby="capture-title">
      <div className="dialog-head">
        <h2 id="capture-title">Screen capture</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>
      <p className="dialog-intro">
        A capture takes a screenshot of the display your pointer is on, without this window in it, and attaches it to
        your next message. Nothing is sent until you press Send.
      </p>

      <section className="capture-section">
        <div className="step-heading">Global shortcut</div>
        <p>
          Press it in any app to capture the screen and come back here with the screenshot attached.
          {!capture.shortcutActive && capture.shortcut && (
            <span className="warn"> It isn&apos;t working right now: another app may be using it. Choose a different one.</span>
          )}
        </p>
        <div className="capture-row">
          <button
            className={`shortcut-box${recording ? ' recording' : ''}`}
            onClick={() => {
              setRecording(true)
              setProblem(null)
            }}
            onKeyDown={(e) => {
              if (!recording) return
              e.preventDefault()
              if (e.key === 'Escape') {
                setRecording(false)
                return
              }
              const r = acceleratorFromKey(e.nativeEvent)
              if ('problem' in r) {
                // Bare modifier presses are part of building the shortcut, not a mistake.
                if (!['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) setProblem(r.problem)
                return
              }
              setRecording(false)
              setProblem(null)
              void setShortcut(r.accelerator)
            }}
            onBlur={() => setRecording(false)}
            aria-label="Capture shortcut. Click, then press the keys."
          >
            {recording ? 'Press the keys…' : displayAccelerator(capture.shortcut)}
          </button>
          <button onClick={() => void setShortcut(DEFAULT_CAPTURE_SHORTCUT)} disabled={capture.shortcut === DEFAULT_CAPTURE_SHORTCUT}>
            Use default ({displayAccelerator(DEFAULT_CAPTURE_SHORTCUT)})
          </button>
          <button onClick={() => void setShortcut('')} disabled={!capture.shortcut}>
            Turn off
          </button>
        </div>
        {recording && !problem && <p className="panel-empty">Press Escape to cancel.</p>}
        {problem && <p className="warn">{problem}</p>}
        {error && (
          <p className="approval-error" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="capture-section">
        <div className="step-heading">Permission</div>
        <p className={capture.permission === 'granted' ? undefined : 'warn'}>{PERMISSION_TEXT[capture.permission]}</p>
        {capture.permission !== 'granted' && (
          <button onClick={() => void api.openScreenRecordingSettings()}>Open Screen Recording settings</button>
        )}
        <p className="panel-empty">
          While you run the app with <code>npm run dev</code>, macOS lists it as &ldquo;Electron&rdquo;.
        </p>
      </section>
    </dialog>
  )
}

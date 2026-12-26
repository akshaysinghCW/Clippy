import { useEffect, useRef, useState } from 'react'
import type { SkillInfo, TeamSkillInfo } from '@shared/types'
import { errorMessage } from '../errors'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  onClose: () => void
  /** Called after any change, so the header's count stays right. */
  onChanged: () => void
  /** Skills the current team publishes (always on). */
  teamSkills: TeamSkillInfo[]
  teamName: string | null
}

export function SkillsDialog({ onClose, onChanged, teamSkills, teamName }: Props): React.JSX.Element {
  const [skills, setSkills] = useState<SkillInfo[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
    void api.listSkills().then(setSkills, (err) => setError(errorMessage(err)))
  }, [])

  const act = async (label: string, fn: () => Promise<SkillInfo[]>): Promise<void> => {
    setBusy(label)
    setError(null)
    setMessage(null)
    try {
      setSkills(await fn())
      onChanged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <dialog ref={dialogRef} className="skills-dialog" onClose={onClose} aria-labelledby="skills-title">
      <div className="dialog-head">
        <h2 id="skills-title">Skills</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>
      <p className="dialog-intro">
        Skills give the agent instructions and scripts for particular jobs, such as making Word documents. Only skills
        that are on are offered to the agent, from your next message. They run with the same folder guard, approvals and
        sandbox as everything else.
      </p>
      <div className="dialog-actions">
        <button
          className="approve"
          disabled={busy !== null}
          onClick={() =>
            void act('download', async () => {
              const { added, skills } = await api.getPublicSkills()
              if (added.length) setMessage(`Added ${added.length} skills, switched off. Turn on the ones you want.`)
              return skills
            })
          }
        >
          {busy === 'download' ? 'Downloading…' : 'Get Anthropic’s public skills'}
        </button>
        <button disabled={busy !== null} onClick={() => void act('reveal', async () => (await api.revealSkillsFolder(), api.listSkills()))}>
          Show skills folder
        </button>
        <button disabled={busy !== null} onClick={() => void act('refresh', () => api.listSkills())}>
          Refresh
        </button>
      </div>
      {message && <p className="dialog-message">{message}</p>}
      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}
      {teamSkills.length > 0 && (
        <>
          <div className="step-heading team-skills-head">From {teamName ?? 'your team'} (always on)</div>
          <ul className="skills">
            {teamSkills.map((s) => (
              <li key={s.skillId} className="on">
                <span className="skill-name">{s.name}</span>
                <p className="skill-desc">{s.description || 'No description.'}</p>
                {!s.installed && <p className="skill-desc">Downloading…</p>}
              </li>
            ))}
          </ul>
          <div className="step-heading team-skills-head">Your skills</div>
        </>
      )}
      {skills === null ? (
        <p className="panel-empty">Loading…</p>
      ) : skills.length === 0 ? (
        <p className="panel-empty">
          No skills yet. Get Anthropic&apos;s public skills, or put a skill folder (one containing a SKILL.md) in the skills
          folder and press Refresh.
        </p>
      ) : (
        <ul className="skills">
          {skills.map((s) => (
            <li key={s.id} className={s.enabled ? 'on' : undefined}>
              <label className="skill-toggle">
                <input
                  type="checkbox"
                  checked={s.enabled}
                  disabled={busy !== null}
                  onChange={(e) => void act(s.id, () => api.setSkillEnabled(s.id, e.target.checked))}
                />
                <span className="skill-name">{s.name}</span>
              </label>
              <p className="skill-desc" title={s.description}>
                {s.description || 'No description.'}
              </p>
              <div className="skill-meta">
                {s.license && <span className="skill-license">License: {s.license}</span>}
                <button className="link danger" disabled={busy !== null} onClick={() => void act(s.id, () => api.removeSkill(s.id))}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </dialog>
  )
}

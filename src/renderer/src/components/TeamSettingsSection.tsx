import { useEffect, useState } from 'react'
import { GUARDABLE_TOOLS, type GuardableTool, type Guardrails } from '@shared/guardrails'
import type { AppState, SkillInfo } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
}

const lines = (list: string[]): string => list.join('\n')
const parseLines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Team instructions, guardrails and team skills. Owners and admins edit; members see what applies to them. */
export function TeamSettingsSection({ app, onState }: Props): React.JSX.Element | null {
  const settings = app.teamSettings
  const [instructions, setInstructions] = useState('')
  const [blockedTools, setBlockedTools] = useState<GuardableTool[]>([])
  const [alwaysAsk, setAlwaysAsk] = useState<GuardableTool[]>([])
  const [commands, setCommands] = useState('')
  const [paths, setPaths] = useState('')
  const [hosts, setHosts] = useState('')
  const [webSites, setWebSites] = useState('')
  const [mySkills, setMySkills] = useState<SkillInfo[]>([])
  const [publish, setPublish] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  // Load the saved settings into the form (again whenever they change elsewhere).
  useEffect(() => {
    if (!settings) return
    setInstructions(settings.instructions)
    setBlockedTools(settings.guardrails.blockedTools)
    setAlwaysAsk(settings.guardrails.alwaysAsk)
    setCommands(lines(settings.guardrails.blockedCommands))
    setPaths(lines(settings.guardrails.blockedPaths))
    setHosts(lines(settings.guardrails.blockedHosts))
    setWebSites(lines(settings.guardrails.webAllowedSites))
  }, [settings])

  useEffect(() => {
    if (settings?.canEdit) void api.listSkills().then(setMySkills, () => {})
  }, [settings?.canEdit])

  if (!settings) return null
  const canEdit = settings.canEdit

  const act = async (fn: () => Promise<AppState>, after?: () => void): Promise<void> => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      onState(await fn())
      after?.()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const guardrails = (): Guardrails => ({
    blockedTools,
    alwaysAsk,
    blockedCommands: parseLines(commands),
    blockedPaths: parseLines(paths),
    blockedHosts: parseLines(hosts),
    webAllowedSites: parseLines(webSites)
  })

  const toggle = (list: GuardableTool[], set: (l: GuardableTool[]) => void, tool: GuardableTool, on: boolean): void =>
    set(on ? [...list, tool] : list.filter((t) => t !== tool))

  const toolBoxes = (label: string, list: GuardableTool[], set: (l: GuardableTool[]) => void, hint: string): React.JSX.Element => (
    <fieldset className="guard-tools" disabled={!canEdit}>
      <legend>
        {label} <small>{hint}</small>
      </legend>
      {GUARDABLE_TOOLS.map((tool) => (
        <label key={tool}>
          <input type="checkbox" checked={list.includes(tool)} onChange={(e) => toggle(list, set, tool, e.target.checked)} />
          {tool}
        </label>
      ))}
    </fieldset>
  )

  const unpublished = mySkills.filter((s) => !app.teamSkills.some((t) => t.skillId === s.id))

  return (
    <>
      <section className="settings-section">
        <h3>Team settings</h3>
        <p className="account-note">
          {canEdit
            ? 'These apply to everyone in the team, on their own Mac, from their next new chat (guardrails apply straight away).'
            : 'Set by the team’s owner and admins. They apply to your chats in this team.'}
        </p>
        <label className="team-field">
          <span>Instructions for everyone&apos;s agent</span>
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            readOnly={!canEdit}
            rows={3}
            maxLength={8000}
            placeholder={canEdit ? 'For example: Write in British English. Never email clients directly.' : 'None'}
          />
        </label>
        <div className="step-heading">Live shared chats</div>
        {app.live.status === 'not-set-up' ? (
          <p className="panel-empty">Not set up: live shared chats need the Stage 42 database update (see docs/SUPABASE.md).</p>
        ) : (
          <label className="team-field live-switch">
            <span>
              <input
                type="checkbox"
                checked={app.live.status === 'on'}
                disabled={!canEdit}
                onChange={(e) => void act(() => api.setLiveChats(e.target.checked))}
              />{' '}
              Let people make their shared chats live, so teammates can take part. Their messages run on the host&apos;s Mac, with the host&apos;s key; the
              host approves anything that changes things.
            </span>
          </label>
        )}
        <div className="step-heading">Guardrails</div>
        {toolBoxes('Turn off', blockedTools, setBlockedTools, 'these tools can’t be used at all')}
        {toolBoxes('Always ask before', alwaysAsk, setAlwaysAsk, 'even when approvals are off or “always allow” was chosen')}
        <div className="guard-lists">
          <label className="team-field">
            <span>Blocked command words</span>
            <textarea value={commands} onChange={(e) => setCommands(e.target.value)} readOnly={!canEdit} rows={3} placeholder={canEdit ? 'curl\ngit push' : 'None'} />
          </label>
          <label className="team-field">
            <span>Off-limits files</span>
            <textarea value={paths} onChange={(e) => setPaths(e.target.value)} readOnly={!canEdit} rows={3} placeholder={canEdit ? '*.env\nsecrets/' : 'None'} />
          </label>
          <label className="team-field">
            <span>Blocked hosts (commands and web tools)</span>
            <textarea value={hosts} onChange={(e) => setHosts(e.target.value)} readOnly={!canEdit} rows={3} placeholder={canEdit ? 'example.com\n*.internal' : 'None'} />
          </label>
          <label className="team-field">
            <span>Web tools may only use (empty: any site)</span>
            <textarea value={webSites} onChange={(e) => setWebSites(e.target.value)} readOnly={!canEdit} rows={3} placeholder={canEdit ? 'developer.mozilla.org\nnodejs.org' : 'Any site'} />
          </label>
        </div>
        <p className="panel-empty">
          One per line. Command words match whole words. A file pattern without &ldquo;/&rdquo; matches that name in any
          folder; &ldquo;dir/&rdquo; covers a whole folder. A site covers its subdomains. &ldquo;Web&rdquo; above covers web search
          and reading web pages. Guardrails are a safety net, not a wall: the agent could still
          reach a host from a script, and searches can show lines from off-limits files. Keep network access off for real
          protection.
        </p>
        {canEdit && (
          <div className="team-inline">
            <button className="approve" disabled={busy} onClick={() => void act(() => api.saveTeamSettings(instructions, guardrails()), () => setSaved(true))}>
              Save team settings
            </button>
            {saved && <span className="dialog-message inline">Saved.</span>}
          </div>
        )}
      </section>

      <section className="settings-section">
        <h3>Team skills</h3>
        <p className="account-note">Skills the team publishes are downloaded to every member&apos;s app and switched on.</p>
        {app.teamSkills.length === 0 ? (
          <p className="panel-empty">The team doesn&apos;t publish any skills yet.</p>
        ) : (
          <ul className="invites">
            {app.teamSkills.map((s) => (
              <li key={s.skillId}>
                <span>
                  <strong>{s.name}</strong> · {formatSize(s.sizeBytes)} · {s.installed ? 'on this Mac' : 'downloading…'}
                </span>
                {canEdit && (
                  <button className="link danger" disabled={busy} onClick={() => void act(() => api.removeTeamSkill(s.skillId))}>
                    Stop publishing
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <div className="team-inline">
            <select value={publish} onChange={(e) => setPublish(e.target.value)} aria-label="One of your skills">
              <option value="">Choose one of your skills…</option>
              {unpublished.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button disabled={busy || !publish} onClick={() => void act(() => api.publishTeamSkill(publish), () => setPublish(''))}>
              Publish to the team…
            </button>
          </div>
        )}
        {error && (
          <p className="approval-error" role="alert">
            {error}
          </p>
        )}
      </section>
    </>
  )
}

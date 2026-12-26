import {
  BookOpenCheck,
  Brain,
  CalendarClock,
  ChevronDown,
  Folder,
  PanelRight,
  Plug,
  Settings,
  Sparkles,
  UserRound,
  Users
} from 'lucide-react'
import type { AppState, GitState } from '@shared/types'
import { Icon } from './Icon'

export type MainView = 'chat' | 'today' | 'data'

interface Props {
  app: AppState
  /** Git in the working folder, if it's a repository: the branch is shown next to the folder. */
  git: GitState | null
  running: boolean
  onChooseFolder: () => void
  onSkills: () => void
  onMemory: () => void
  onSettings: () => void
  onTeam: () => void
  onConnectors: () => void
  onTasks: () => void
  /** The main column's view (Chat, Today, Data); hidden until there's an API key. */
  view: MainView
  onView: (view: MainView) => void
  showViews: boolean
  /** The files panel on the right, which can be hidden. */
  filesOpen: boolean
  onToggleFiles: () => void
}

const VIEWS: { id: MainView; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'today', label: 'Today' },
  { id: 'data', label: 'Data' }
]

function lastPart(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path
}

/**
 * The window's toolbar (Round 2): the folder as the title, the view switcher in
 * the middle, and quiet icon buttons on the right, as in Apple's own apps. The
 * empty parts of the bar drag the window.
 */
export function Header(props: Props): React.JSX.Element {
  const { app, git, running } = props
  const project = app.currentProjectId ? app.projects.find((p) => p.id === app.currentProjectId)?.name : null
  const connectorsOn = app.connectors.filter((c) => c.enabled).length
  const team = app.account.signedIn ? (app.account.teams.find((t) => t.id === app.account.currentTeamId)?.name ?? 'Team') : null
  const tasksRunning = app.backgroundChatIds.length > 0
  return (
    <header className="header">
      <div className="toolbar-title">
        <button
          className="toolbar-folder"
          onClick={props.onChooseFolder}
          disabled={running}
          title={app.folder ? `${app.folder}\nClick to choose another folder (⌘O)` : 'Choose the folder the agent works in (⌘O)'}
        >
          <Icon icon={Folder} />
          <span className="toolbar-folder-name">{app.folder ? lastPart(app.folder) : 'Choose a folder'}</span>
          <Icon icon={ChevronDown} size={12} className="toolbar-chevron" />
        </button>
        {project && <span className="toolbar-sub" title="This folder is a project">{project}</span>}
        {git?.kind === 'repo' && (
          <span
            className="git-branch"
            title={`Git: ${git.info.detached ? 'not on a branch' : `branch ${git.info.branch}`}, ${git.info.files.length} changed file${git.info.files.length === 1 ? '' : 's'}${git.info.truncated ? ' or more' : ''}`}
          >
            {git.info.detached ? `@${git.info.branch}` : git.info.branch}
            {git.info.files.length > 0 && ` \u00b7 ${git.info.files.length}${git.info.truncated ? '+' : ''} changed`}
          </span>
        )}
      </div>

      {props.showViews && (
        <div className="segmented toolbar-views" role="tablist" aria-label="Main view">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              aria-selected={props.view === v.id}
              className={props.view === v.id ? 'active' : ''}
              onClick={() => props.onView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}

      <div className="header-actions">
        {app.alwaysAllowed.length > 0 && (
          <span className="always-allowed" title="Allowed without asking until you start a new chat">
            <Icon icon={BookOpenCheck} size={14} /> {app.alwaysAllowed.join(', ')}
          </span>
        )}
        <ToolbarButton icon={Brain} label="Memory" hint="What the agent remembers in every chat" onClick={props.onMemory} />
        <ToolbarButton
          icon={CalendarClock}
          label="Tasks"
          hint={tasksRunning ? 'Tasks that run on a schedule (one is running now)' : 'Tasks that run on a schedule'}
          dot={tasksRunning}
          onClick={props.onTasks}
        />
        <ToolbarButton
          icon={Plug}
          label="Connectors"
          hint={`Tools from other services${connectorsOn ? ` (${connectorsOn} on)` : ''}`}
          count={connectorsOn}
          onClick={props.onConnectors}
        />
        <ToolbarButton
          icon={Sparkles}
          label="Skills"
          hint={`Choose which skills the agent can use${app.skillsOn ? ` (${app.skillsOn} on)` : ''}`}
          count={app.skillsOn}
          onClick={props.onSkills}
        />
        {app.account.configured && (
          <ToolbarButton
            icon={team ? Users : UserRound}
            label={team ?? 'Sign in'}
            hint={team ? `Your team, ${team}, and your partners` : 'Sign in to work with your partners'}
            onClick={props.onTeam}
          />
        )}
        <ToolbarButton icon={Settings} label="Settings" hint="Settings (⌘,)" onClick={props.onSettings} />
        {app.folder && (
          <ToolbarButton
            icon={PanelRight}
            label={props.filesOpen ? 'Hide files' : 'Show files'}
            hint={props.filesOpen ? 'Hide the files panel (\u2325\u23180)' : 'Show the files panel (\u2325\u23180)'}
            pressed={props.filesOpen}
            onClick={props.onToggleFiles}
          />
        )}
      </div>
    </header>
  )
}

function ToolbarButton(p: {
  icon: Parameters<typeof Icon>[0]['icon']
  label: string
  hint: string
  onClick: () => void
  count?: number
  dot?: boolean
  pressed?: boolean
}): React.JSX.Element {
  return (
    <button className="toolbar-button" onClick={p.onClick} title={p.hint} aria-label={p.label} aria-pressed={p.pressed}>
      <Icon icon={p.icon} size={17} />
      {p.count ? <span className="toolbar-count">{p.count}</span> : null}
      {p.dot && <span className="toolbar-dot" aria-hidden />}
    </button>
  )
}

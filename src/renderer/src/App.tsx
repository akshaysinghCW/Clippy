import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { AppState, Attachment, CaptureResult, GitState, MenuCommand, SendOptions } from '@shared/types'
import type { NamedSkill, SlashAction } from '@shared/slashCommands'
import type { WidgetKind } from '@shared/widgets'
import { DEFAULT_VOICE, HOLD_KEYS } from '@shared/voice'
import { useSpeech, useVoice } from './voice/useVoice'
import { useLiveVoice } from './voice/useLiveVoice'
import { parseVoiceAnswer, spokenSummary, voiceApprovable } from '@shared/liveVoice'
import { chatReducer, initialChat } from '@shared/chatState'
import { errorMessage } from './errors'
import { Header } from './components/Header'
import { KeyPrompt } from './components/KeyPrompt'
import { ChatView } from './components/ChatView'
import { Composer } from './components/Composer'
import { ChatList } from './components/ChatList'
import { FilesPanel } from './components/FilesPanel'
import { Palette, type PaletteActions } from './components/Palette'
import { ProfilesDialog } from './components/ProfilesDialog'
import { WorkflowRunDialog } from './components/WorkflowRunDialog'
import { DataStudioView } from './components/DataStudioView'
import { LiveHostBar } from './components/LiveChat'
import { matchRun, type WorkflowInfo } from '@shared/workflows'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { WhatsNewDialog } from './components/WhatsNewDialog'
import { ReportProblemDialog } from './components/ReportProblemDialog'
import type { ReportDraft } from '@shared/problemReport'
import { RELEASE_NOTES } from './releaseNotes'
import { notesSince, type ReleaseNote } from '@shared/releaseNotes'
import { isNewer } from '@shared/version'
import { adjacentChat, EMPTY_HISTORY, forget, step, visit, type NavHistory, type Place } from '@shared/navHistory'
import { TodayView } from './components/TodayView'
import { SkillsDialog } from './components/SkillsDialog'
import { MemoryDialog } from './components/MemoryDialog'
import { CaptureSettings } from './components/CaptureSettings'
import { SettingsDialog } from './components/SettingsDialog'
import { FindBar, type FindBarHandle } from './components/FindBar'
import { FirstRun } from './components/FirstRun'
import { TeamDialog } from './components/TeamDialog'
import { MentionsInbox } from './components/Discussion'
import { SharedChatView } from './components/SharedChatView'
import { ShareDialog } from './components/ShareDialog'
import { UsageDialog } from './components/UsageDialog'
import { ConnectorsDialog } from './components/ConnectorsDialog'
import { TasksDialog } from './components/TasksDialog'
import type { DeepLink } from '@shared/deepLink'

const api = window.clippy

export function App(): React.JSX.Element {
  const [app, setApp] = useState<AppState | null>(null)
  const [chat, dispatch] = useReducer(chatReducer, initialChat)
  const [editingKey, setEditingKey] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  /** A neutral message, such as the one-off note about moving data across the rename. */
  const [info, setInfo] = useState<string | null>(null)
  const [showSkills, setShowSkills] = useState(false)
  const [showMemory, setShowMemory] = useState(false)
  const [showCapture, setShowCapture] = useState(false)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [capturing, setCapturing] = useState(false)
  /** Bumped when a run ends, so the memory panel picks up the agent's edits. */
  const [runsEnded, setRunsEnded] = useState(0)
  /** Bumped when the open chat's file changes may differ (an edit, an undo, a run ending, files changing). */
  const [changesKey, setChangesKey] = useState(0)
  const [git, setGit] = useState<GitState | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showFind, setShowFind] = useState(false)
  const findRef = useRef<FindBarHandle>(null)
  /** The latest menu-command handler (it needs the current state), for the one subscription below. */
  const onMenu = useRef<(command: MenuCommand) => void>(() => {})
  const onLink = useRef<(link: DeepLink) => void>(() => {})
  const [draft, setDraft] = useState<{ text: string; key: number } | undefined>(undefined)
  const [showTeam, setShowTeam] = useState(false)
  const [joinCode, setJoinCode] = useState<string | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState<string | null>(null)
  /** The shared chat open in the middle column, instead of a local chat. */
  const [viewingShared, setViewingShared] = useState<string | null>(null)
  // Stage 43: the message to show in it (from a mention).
  const [sharedFocus, setSharedFocus] = useState<string | null>(null)
  /** The local chat being shared (the share dialog is open). */
  const [sharing, setSharing] = useState<string | null>(null)
  const [showUsage, setShowUsage] = useState(false)
  const [showConnectors, setShowConnectors] = useState(false)
  const [showTasks, setShowTasks] = useState(false)
  /** A task to fill in when the tasks dialog opens (from /task). */
  const [taskDraft, setTaskDraft] = useState<{ name: string; prompt: string; widget?: WidgetKind | null } | null>(null)
  const [showPalette, setShowPalette] = useState(false)
  const [showProfiles, setShowProfiles] = useState(false)
  /** Agent Studio's tab when it opens, and the workflow waiting for its inputs (Stage 35). */
  const [studioTab, setStudioTab] = useState<'profiles' | 'workflows'>('profiles')
  const [runningFor, setRunningFor] = useState<WorkflowInfo | null>(null)
  /** What you said (Stage 26), added to the message box. */
  const [append, setAppend] = useState<{ text: string; key: number } | undefined>(undefined)
  /** The latest Back/Forward function, for the mouse buttons. */
  const goByRef = useRef<(by: -1 | 1) => void>(() => {})
  useEffect(() => {
    const onMouse = (e: MouseEvent): void => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault()
        goByRef.current(e.button === 3 ? -1 : 1)
      }
    }
    window.addEventListener('mouseup', onMouse)
    return () => window.removeEventListener('mouseup', onMouse)
  }, [])
  /** Back and forward (Stage 29), the shortcuts sheet, and focusing the message box. */
  const [history, setHistory] = useState<NavHistory>(EMPTY_HISTORY)
  const navigatingTo = useRef<string | null>(null)
  const [showShortcuts, setShowShortcuts] = useState(false)
  /** Release notes (Stage 30): shown once after an update, or all of them from Help. */
  const [whatsNew, setWhatsNew] = useState<{ notes: ReleaseNote[]; title: string; afterUpdate: boolean } | null>(null)
  // Stage 46: Report a problem (the draft is made first, so the screenshot shows the window as it was).
  const [reportDraft, setReportDraft] = useState<ReportDraft | null>(null)
  const whatsNewChecked = useRef(false)
  const [focusKey, setFocusKey] = useState(0)
  /** Talking started from the shortcut in another app: bring the window forward when it's done. */
  const fromShortcut = useRef(false)
  /** The main column: the chat, or the Today page (Stage 23). */
  const [view, setView] = useState<'chat' | 'today' | 'data'>('chat')
  // The see-through sidebar (Round 6): the page goes transparent where the window's material should show.
  const vibrancy = app?.desktop.vibrancy === true
  useEffect(() => {
    if (vibrancy) document.documentElement.dataset.vibrancy = ''
    else delete document.documentElement.dataset.vibrancy
  }, [vibrancy])
  /** The files panel on the right (Round 2): hidden or shown, remembered on this Mac. */
  const [filesOpen, setFilesOpen] = useState(() => {
    try {
      return localStorage.getItem('clippy.filesPanel') !== 'hidden'
    } catch {
      return true
    }
  })
  const toggleFiles = (): void =>
    setFilesOpen((open) => {
      try {
        localStorage.setItem('clippy.filesPanel', open ? 'hidden' : 'shown')
      } catch {
        // Not essential.
      }
      return !open
    })
  const [editTaskId, setEditTaskId] = useState<string | null>(null)
  /** Skills that are on, for /skill. */
  const [skillNames, setSkillNames] = useState<NamedSkill[]>([])
  /** The budget banner was dismissed (for this level: warning or blocked). */
  const [budgetDismissed, setBudgetDismissed] = useState<string | null>(null)

  // The team's shared chats changed: refresh the list.
  useEffect(() => api.onSharedChanged((id) => id === null && void api.getState().then(setApp)), [])

  // Sign-in finishing in the browser, or teams changing, updates the state.
  useEffect(() => api.onAccountChanged(() => void api.getState().then(setApp)), [])

  useEffect(() => api.onMenuCommand((command) => onMenu.current(command)), [])
  useEffect(() => api.onDeepLink((link) => onLink.current(link)), [])

  useEffect(() => {
    void api.getState().then((s) => {
      setApp(s)
      if (s.startupNotice) setInfo(s.startupNotice)
    })
    return api.onEvent((event) => {
      dispatch({ type: 'event', event })
      // "Always allow" changes the app state, and so does a run ending.
      if (event.kind === 'done' || event.kind === 'approval-resolved') void api.getState().then(setApp)
      if (event.kind === 'done') setRunsEnded((n) => n + 1)
      if (event.kind === 'file-changed' || event.kind === 'files-undone' || event.kind === 'done') setChangesKey((n) => n + 1)
    })
  }, [])

  // A workflow's steps (Stage 35) are sent by the app: show each like a message you sent.
  useEffect(
    () =>
      api.onTurnStarted((t) => {
        dispatch({ type: 'user-sent', turnId: t.turnId, prompt: t.prompt, modes: t.modes, ...(t.profile ? { profile: t.profile } : {}) })
        void api.getState().then(setApp)
      }),
    []
  )

  // Git's view of the working folder: on a new folder, and when files change.
  const folder = app?.folder ?? null
  useEffect(() => {
    setGit(null)
    if (!folder) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = (): void => void api.gitState().then((g) => live && setGit(g), () => live && setGit(null))
    load()
    const off = api.onFilesChanged(() => {
      setChangesKey((n) => n + 1)
      if (timer) clearTimeout(timer)
      timer = setTimeout(load, 300)
    })
    return () => {
      live = false
      if (timer) clearTimeout(timer)
      off()
    }
  }, [folder, runsEnded])

  const undoChanges = useCallback(async (turnId: string) => {
    setNotice(null)
    try {
      await api.undoChanges(turnId)
    } catch (err) {
      setNotice(errorMessage(err))
    }
  }, [])

  /** Show a capture's result: attach it, or explain what went wrong. */
  const onCaptured = useCallback((result: CaptureResult) => {
    if (result.ok) {
      setAttachments((prev) => [...prev, result.attachment])
      setNotice(null)
    } else if (result.reason === 'permission') {
      setNotice('The screen can\u2019t be captured until Screen Recording is allowed for this app.')
      setShowCapture(true)
    } else setNotice(result.message)
    void api.getState().then(setApp)
  }, [])

  useEffect(() => api.onCaptured(onCaptured), [onCaptured])

  const capture = useCallback(async () => {
    setCapturing(true)
    try {
      onCaptured(await api.capture())
    } catch (err) {
      setNotice(errorMessage(err))
    } finally {
      setCapturing(false)
    }
  }, [onCaptured])

  const run = useCallback(async (fn: () => Promise<AppState>) => {
    setNotice(null)
    try {
      setApp(await fn())
    } catch (err) {
      setNotice(errorMessage(err))
    }
  }, [])

  const running = chat.turns.some((t) => t.status === 'running')
  const modes = app?.modes

  /** A message sent while offline (Stage 31): it waits, and goes when the API can be reached again. */
  const [queued, setQueued] = useState<{ text: string; options: SendOptions } | null>(null)

  const send = useCallback(
    async (text: string, options: SendOptions = {}, force = false) => {
      if (!force && app && !app.network.online) {
        setQueued({ text, options })
        return undefined
      }
      const turnId = crypto.randomUUID()
      const sending = attachments
      dispatch({
        type: 'user-sent',
        turnId,
        prompt: text,
        modes: modes && { ...modes, ...(options.plan !== undefined ? { plan: options.plan } : {}), ...(options.safe !== undefined ? { safe: options.safe } : {}) },
        profile: app?.profiles.find((p) => p.ref === app.chatProfileRef)?.def.name,
        attachments: sending.map((a) => ({ name: a.name, thumbnail: a.thumbnail }))
      })
      try {
        await api.send(text, turnId, sending.map((a) => a.id), options)
        setAttachments((prev) => prev.filter((a) => !sending.includes(a)))
        // A new chat is saved when its first message is sent: show it in the list.
        setApp(await api.getState())
      } catch (err) {
        dispatch({ type: 'send-failed', turnId, message: errorMessage(err) })
      }
      return turnId
    },
    [modes, attachments, app]
  )

  // Skills that are on (yours and the team's), for /skill.
  const skillsOn = app?.skillsOn
  const teamSkills = app?.teamSkills
  useEffect(() => {
    let live = true
    void api.listSkills().then(
      (list) => {
        if (!live) return
        const mine = list.filter((s) => s.enabled).map((s) => ({ id: s.id, name: s.name }))
        const team = (teamSkills ?? []).filter((s) => s.installed).map((s) => ({ id: s.skillId, name: s.name }))
        setSkillNames([...mine, ...team])
      },
      () => {}
    )
    return () => {
      live = false
    }
  }, [skillsOn, teamSkills])

  // Voice (Stage 26): push-to-talk and reading answers aloud.
  const voiceSettings = app?.voice.settings ?? DEFAULT_VOICE
  const sendRef = useRef(send)
  sendRef.current = send
  const voice = useVoice(voiceSettings, app?.voice.status.state === 'ready', (text) => {
    if (fromShortcut.current) {
      fromShortcut.current = false
      void api.focusWindow()
    }
    if (voiceSettings.sendImmediately && !running && app?.folder && app.key.hasKey) void sendRef.current(text)
    else setAppend({ text, key: Date.now() })
  })
  const speech = useSpeech(voiceSettings)

  // Voice mode (Stage 38): talk back and forth without holding a key.
  const chatRef = useRef(chat)
  chatRef.current = chat
  const runningRef = useRef(false)
  const voiceTurns = useRef(new Set<string>())
  const voiceQueue = useRef<string[]>([])
  const live = useLiveVoice(voiceSettings, app?.voice.status.state === 'ready', (text) => {
    // A step waiting for approval: a spoken yes or no answers it, if it only reads or drafts.
    const pending = chatRef.current.turns
      .flatMap((t) => t.items)
      .find((i): i is Extract<(typeof chat.turns)[number]['items'][number], { type: 'step' }> => i.type === 'step' && i.approval?.state === 'pending')
    if (pending?.approval) {
      const answer = parseVoiceAnswer(text)
      if (answer && voiceApprovable(pending.name)) {
        void api
          .respondApproval(pending.approval.id, answer === 'approve' ? { behavior: 'approve', alwaysAllow: false } : { behavior: 'reject', reason: 'Rejected by voice.' })
          .then(() => liveRef.current.say(answer === 'approve' ? 'Approved.' : 'Rejected.'))
          .catch(() => liveRef.current.say('That didn’t work. Answer on the screen.'))
      } else if (answer) liveRef.current.say('That step needs a click on the screen.')
      else liveRef.current.say('A step is waiting for your approval. Say yes or no, or answer on the screen.')
      return
    }
    if (runningRef.current) {
      voiceQueue.current.push(text)
      liveRef.current.say('I’ll send that when this is done.')
      return
    }
    void sendRef.current(text, { voice: true }).then((id) => id && voiceTurns.current.add(id))
  })
  const liveRef = useRef(live)
  liveRef.current = live

  // The talk shortcut from another app starts and stops talking.
  const voiceRef = useRef(voice)
  voiceRef.current = voice
  useEffect(
    () =>
      api.onVoiceShortcut(() => {
        if (voiceRef.current.phase === 'idle') fromShortcut.current = true
        void voiceRef.current.toggle()
      }),
    []
  )

  // Hold the talk key in the window. Used with another key (Option+E for é, say), it doesn't count.
  const holdKey = voiceSettings.holdKey
  useEffect(() => {
    if (!holdKey) return
    let held = false
    const down = (e: KeyboardEvent): void => {
      if (e.code === holdKey) {
        if (!e.repeat && !held) {
          held = true
          void voiceRef.current.start()
        }
      } else if (held) {
        held = false
        voiceRef.current.cancel()
      }
    }
    const up = (e: KeyboardEvent): void => {
      if (e.code === holdKey && held) {
        held = false
        void voiceRef.current.stop()
      }
    }
    const blur = (): void => {
      if (held) {
        held = false
        voiceRef.current.cancel()
      }
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
    }
  }, [holdKey])

  // Read each answer aloud as it finishes, when that's on.
  const lastTurn = chat.turns[chat.turns.length - 1]
  const lastStatus = useRef<string | undefined>(undefined)
  useEffect(() => {
    const was = lastStatus.current
    lastStatus.current = lastTurn ? `${lastTurn.id}:${lastTurn.status}` : undefined
    if (!voiceSettings.readAloud || !lastTurn || lastTurn.status !== 'done' || was !== `${lastTurn.id}:running`) return
    const text = lastTurn.items.flatMap((i) => (i.type === 'text' ? [i.text] : [])).join('\n\n')
    if (text) speech.speak(lastTurn.id, text)
  }, [lastTurn, voiceSettings.readAloud, speech])

  // Voice mode: say the short summary of each spoken request's answer, ask about approvals, send what was said meanwhile.
  runningRef.current = running
  useEffect(() => {
    if (live.phase === 'off') return
    live.working(running)
  }, [running, live])
  useEffect(() => {
    if (live.phase === 'off' || !lastTurn || lastTurn.status === 'running' || !voiceTurns.current.has(lastTurn.id)) return
    voiceTurns.current.delete(lastTurn.id)
    const text = lastTurn.items.flatMap((i) => (i.type === 'text' && !i.key.startsWith('h:') ? [i.text] : [])).join('\n\n')
    const summary = lastTurn.status === 'done' ? spokenSummary(text) : lastTurn.status === 'stopped' ? 'Stopped.' : 'That finished with an error. The details are on screen.'
    live.say(summary || 'Done. The details are on screen.')
    const next = voiceQueue.current.shift()
    if (next) setTimeout(() => void sendRef.current(next, { voice: true }).then((id) => id && voiceTurns.current.add(id)), 300)
  }, [lastTurn, live])
  const askedApproval = useRef<string | null>(null)
  useEffect(() => {
    if (live.phase === 'off') return
    const step = lastTurn?.items.find((i) => i.type === 'step' && i.approval?.state === 'pending')
    if (!step || step.type !== 'step' || !step.approval || askedApproval.current === step.approval.id) return
    askedApproval.current = step.approval.id
    live.say(voiceApprovable(step.name) ? `It wants to ${step.label.charAt(0).toLowerCase()}${step.label.slice(1)}. Say yes or no.` : 'A step needs your approval on the screen.')
  }, [lastTurn, live])
  // Esc ends voice mode (unless a window is open, which Esc closes instead).
  useEffect(() => {
    if (live.phase === 'off') return
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) liveRef.current.stop()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [live.phase])

  // Where you are, for Back and Forward.
  const place: Place | null = !app?.folder
    ? null
    : viewingShared
      ? { kind: 'shared', sharedId: viewingShared }
      : view === 'today'
        ? { kind: 'today' }
        : app.chatId
          ? { kind: 'chat', chatId: app.chatId }
          : { kind: 'new', folder: app.folder }
  const placeKey = place ? JSON.stringify(place) : ''
  useEffect(() => {
    if (!place) return
    if (navigatingTo.current === placeKey) {
      navigatingTo.current = null
      return
    }
    setHistory((h) => visit(h, place))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey])

  // The summon shortcut: the window came forward; go to the message box.
  useEffect(
    () =>
      api.onFocusMessage(() => {
        setView('chat')
        setFocusKey((k) => k + 1)
      }),
    []
  )

  // After an update: the notes for the versions since the last ones you saw, once.
  useEffect(() => {
    if (!app || whatsNewChecked.current || app.firstRun) return
    whatsNewChecked.current = true
    const current = app.desktop.version
    if (app.lastSeenVersion === current) return
    const notes = notesSince(RELEASE_NOTES, app.lastSeenVersion, current)
    if (notes.length) setWhatsNew({ notes, title: `What\u2019s new in ${app.appName}`, afterUpdate: true })
    else void api.markWhatsNewSeen()
  }, [app])

  // Back online: send the message that was waiting.
  const sendForQueue = useRef(send)
  sendForQueue.current = send
  useEffect(() => {
    if (!queued || !app?.network.online || running) return
    const q = queued
    setQueued(null)
    void sendForQueue.current(q.text, q.options, true)
  }, [queued, app?.network.online, running])

  if (!app) return <div className="loading">Loading…</div>

  // A scheduled task's run doesn't lock the chat list: leaving its chat doesn't stop it.
  const lockChats = (running || app.workflowRunning !== null) && !(app.chatId !== null && app.backgroundChatIds.includes(app.chatId))

  const newChat = (): void =>
    void run(async () => {
      const next = await api.newChat()
      dispatch({ type: 'reset' })
      return next
    })
  /** Run a workflow (Stage 35) in a new chat; its steps arrive like messages. */
  const startWorkflow = (w: WorkflowInfo, inputs: Record<string, string>): void => {
    if (lockChats) {
      setNotice('Stop or wait for the current run, then start the workflow.')
      return
    }
    void run(async () => {
      setViewingShared(null)
      setView('chat')
      await api.newChat()
      dispatch({ type: 'reset' })
      return api.runWorkflow(w.ref, inputs)
    })
  }
  /** "/run <workflow> [text]": run it, filling its one text input with the text, or ask for the inputs. */
  const runCommand = (rest: string): void => {
    const m = matchRun(app.workflows, rest)
    if (!m) {
      setNotice(app.workflows.length ? `No workflow is called that. Workflows: ${app.workflows.map((w) => w.def.name).join(', ')}.` : 'There are no workflows yet. Make one in Agent Studio.')
      return
    }
    const required = m.workflow.def.inputs.filter((i) => i.required)
    const only = m.workflow.def.inputs.length === 1 && m.workflow.def.inputs[0]!.kind === 'text' ? m.workflow.def.inputs[0]! : null
    if (m.workflow.def.inputs.length === 0) startWorkflow(m.workflow, {})
    else if (only && m.text) startWorkflow(m.workflow, { [only.name]: m.text })
    else if (!required.length && !m.text) startWorkflow(m.workflow, {})
    else setRunningFor(m.workflow)
  }
  const chooseFolder = (): void =>
    void run(async () => {
      const next = await api.chooseFolder()
      if (next.folder !== app.folder) dispatch({ type: 'reset' })
      return next
    })

  onLink.current = (link) => {
    if (link.kind === 'join-team') {
      setJoinCode(link.code)
      setShowTeam(true)
      return
    }
    if (link.kind === 'auth-callback') return
    if (lockChats) {
      setNotice('A link tried to open a chat while the agent is running. Stop it or wait, then open the link again.')
      return
    }
    if (link.kind === 'open-chat') {
      void run(async () => {
        const opened = await api.openChat(link.chatId)
        dispatch({ type: 'load', turns: opened.turns })
        return opened.state
      })
      return
    }
    void run(async () => {
      const next = await api.newChat()
      dispatch({ type: 'reset' })
      return next
    }).then(() => {
      setDraft({ text: link.prompt, key: Date.now() })
      if (link.prompt) setInfo('A link started this chat and typed its message for you. Read it before you press Send.')
    })
  }

  if (app.firstRun) {
    return (
      <div className="app">
        <FirstRun app={app} onState={setApp} />
      </div>
    )
  }

  /** Save the chat, or one answer, as a PDF: lay the page out for printing, then ask the main process. */
  const exportPdf = async (turnId: string | null): Promise<void> => {
    const root = document.documentElement
    const title = app.chats.find((c) => c.id === app.chatId)?.title ?? (viewingShared ? app.shared.find((s) => s.id === viewingShared)?.title : null) ?? 'Chat'
    const turnEl = turnId ? document.querySelector(`[data-turn="${CSS.escape(turnId)}"]`) : null
    root.dataset.printing = turnId ? 'turn' : 'chat'
    turnEl?.classList.add('print-this')
    await new Promise<void>((r) => requestAnimationFrame(() => r()))
    try {
      await api.exportPdf(turnId ? `${title} (answer)` : title)
    } catch (err) {
      setNotice(errorMessage(err))
    } finally {
      delete root.dataset.printing
      turnEl?.classList.remove('print-this')
    }
  }

  const openChat = (chatId: string): void =>
    void run(async () => {
      setViewingShared(null)
      setView('chat')
      if (chatId === app.chatId) return app
      const opened = await api.openChat(chatId)
      dispatch({ type: 'load', turns: opened.turns })
      return opened.state
    })

  const canShare = app.account.signedIn && app.account.currentTeamId !== null
  const shareChat = (chatId: string): void => (app.projects.length ? setSharing(chatId) : void run(() => api.shareChat(chatId, null)))

  /** A slash command from the message box. */
  const onCommand = (action: Exclude<SlashAction, { kind: 'problem' }>): void => {
    switch (action.kind) {
      case 'send':
        void send(action.text, { ...(action.plan ? { plan: true } : {}), ...(action.safe ? { safe: true } : {}) })
        break
      case 'task': {
        const first = chat.turns[0]?.prompt ?? ''
        const prompt = action.prompt || first
        const title = app.chats.find((c) => c.id === app.chatId)?.title
        const name = (action.prompt ? action.prompt.split(/\s+/).slice(0, 6).join(' ') : title) || 'New task'
        setTaskDraft({ name: name.slice(0, 80), prompt })
        setShowTasks(true)
        break
      }
      case 'run':
        runCommand(action.text)
        break
      case 'share':
        if (!canShare) setNotice(app.account.configured ? 'Sign in and choose a team to share chats.' : 'Sharing needs a team, which this build doesn\u2019t have set up.')
        else if (!app.chatId) setNotice('Send a message first: a chat is saved, and can be shared, once it has one.')
        else if (app.chats.find((c) => c.id === app.chatId)?.shared) setInfo('This chat is already shared with your team.')
        else shareChat(app.chatId)
        break
      case 'new':
        setViewingShared(null)
        void run(async () => {
          const next = await api.newChat()
          dispatch({ type: 'reset' })
          return next
        }).then(() => {
          if (action.text) void send(action.text)
        })
        break
    }
  }

  const paletteActions: PaletteActions = {
    openChat,
    openShared: (id) => setViewingShared(id),
    newChat: () => {
      setViewingShared(null)
      setView('chat')
      newChat()
    },
    newChatIn: (folder) =>
      void run(async () => {
        setViewingShared(null)
        const next = await api.useFolder(folder)
        dispatch({ type: 'reset' })
        return next
      }),
    chooseFolder,
    openProject: (projectId) =>
      void run(async () => {
        const next = await api.openProject(projectId)
        if (next.folder !== app.folder) dispatch({ type: 'reset' })
        return next
      }),
    runTask: (taskId) => void run(() => api.runTaskNow(taskId)),
    runWorkflow: (ref) => {
      const w = app.workflows.find((x) => x.ref === ref)
      if (w) setRunningFor(w)
    },
    show: (what) => {
      if (what === 'settings') setShowSettings(true)
      else if (what === 'memory') setShowMemory(true)
      else if (what === 'skills') setShowSkills(true)
      else if (what === 'tasks') setShowTasks(true)
      else if (what === 'connectors') setShowConnectors(true)
      else if (what === 'usage') setShowUsage(true)
      else if (what === 'team') setShowTeam(true)
      else if (what === 'profiles') setShowProfiles(true)
      else if (what === 'workflows') {
        setStudioTab('workflows')
        setShowProfiles(true)
      }
      else if (what === 'today') setView('today')
      else if (what === 'data') setView('data')
      else setShowCapture(true)
    }
  }

  /** Go to a place from Back or Forward. */
  const goTo = (p: Place): void => {
    navigatingTo.current = JSON.stringify(p)
    if (p.kind === 'today') {
      setViewingShared(null)
      setView('today')
    } else if (p.kind === 'shared') {
      setView('chat')
      setViewingShared(p.sharedId)
    } else if (p.kind === 'chat') {
      if (p.chatId === app.chatId) {
        setViewingShared(null)
        setView('chat')
      } else openChat(p.chatId)
    } else {
      setViewingShared(null)
      setView('chat')
      void run(async () => {
        const next = p.folder === app.folder ? await api.newChat() : await api.useFolder(p.folder)
        dispatch({ type: 'reset' })
        return next
      })
    }
  }

  const goBy = (by: -1 | 1): void => {
    if (document.querySelector('dialog[open]')) return
    if (lockChats) {
      setNotice('Stop or wait for the agent, then go back or forward.')
      return
    }
    const r = step(history, by, (p) => p.kind !== 'shared' || app.shared.some((x) => x.id === p.sharedId))
    if (!r) return
    setHistory(r.history)
    goTo(r.place)
  }
  goByRef.current = goBy

  const togglePin = (chatId: string, pinned: boolean): void => void run(() => api.setChatPinned(chatId, pinned))

  onMenu.current = (command) => {
    switch (command) {
      case 'back':
        goBy(-1)
        break
      case 'forward':
        goBy(1)
        break
      case 'show-chat':
        setViewingShared(null)
        setView('chat')
        break
      case 'show-today':
        setView('today')
        break
      case 'focus-message':
        setView('chat')
        setViewingShared(null)
        setFocusKey((k) => k + 1)
        break
      case 'next-chat':
      case 'prev-chat': {
        if (lockChats || document.querySelector('dialog[open]')) break
        const next = adjacentChat(app.chats.map((c) => c.id), app.chatId, command === 'next-chat' ? 1 : -1)
        if (next) openChat(next)
        break
      }
      case 'shortcuts':
        setShowShortcuts(true)
        break
      case 'whats-new':
        setWhatsNew({ notes: RELEASE_NOTES.filter((n) => !isNewer(n.version, app.desktop.version)), title: 'What\u2019s new', afterUpdate: false })
        break
      case 'palette':
        setShowPalette(true)
        break
      case 'report-problem':
        void api.reportDraft().then(setReportDraft, (e) => setNotice(errorMessage(e)))
        break
      case 'export-pdf':
        void exportPdf(null)
        break
      case 'new-chat':
        if (!lockChats && app.folder) newChat()
        break
      case 'choose-folder':
        if (!lockChats) chooseFolder()
        break
      case 'settings':
        setShowSettings(true)
        break
      case 'memory':
        setShowMemory(true)
        break
      case 'skills':
        setShowSkills(true)
        break
      case 'toggle-files':
        toggleFiles()
        break
      case 'capture':
        void capture()
        break
      case 'find':
        if (showFind) findRef.current?.focus()
        else setShowFind(true)
        break
      case 'find-next':
      case 'find-prev':
        if (showFind) findRef.current?.step(command === 'find-next' ? 1 : -1)
        else setShowFind(true)
        break
    }
  }

  const needsKey = !app.key.hasKey || editingKey
  const blockedReason = !app.folder
    ? 'Choose a working folder to start.'
    : !app.key.hasKey
      ? 'Add your Anthropic API key to start.'
      : null

  return (
    <div className={`app app-main${app.folder ? ' has-sidebar' : ''}`}>
      {app.folder && (
        <ChatList
          chats={app.chats}
          activeId={app.chatId}
          running={lockChats}
          onNew={() => {
            setViewingShared(null)
            newChat()
          }}
          onOpen={openChat}
          shared={app.shared}
          teamName={app.account.teams.find((t) => t.id === app.account.currentTeamId)?.name ?? null}
          projectName={app.projects.find((p) => p.id === app.currentProjectId)?.name ?? null}
          viewingShared={viewingShared}
          canShare={canShare}
          onShare={shareChat}
          onUnshare={(chatId) => void run(() => api.unshareChat(chatId))}
          onOpenShared={(id, turnId) => {
            setViewingShared(id)
            setSharedFocus(turnId ?? null)
          }}
          mentions={app.mentions}
          renderInbox={(close) => (
            <MentionsInbox
              onClose={close}
              onState={setApp}
              onOpen={(sharedId, turnId) => {
                close()
                setViewingShared(sharedId)
                setSharedFocus(turnId)
              }}
            />
          )}
          pinned={app.pinnedChats}
          teamAsOf={!app.network.online ? app.teamLoadedAt : null}
          folder={app.folder}
          onPin={togglePin}
          onDelete={(chatId) => run(async () => {
            const wasOpen = app.chatId === chatId
            const next = await api.deleteChat(chatId)
            if (!next.chats.some((c) => c.id === chatId)) setHistory((h) => forget(h, (p) => p.kind === 'chat' && p.chatId === chatId))
            if (wasOpen && next.chatId === null) dispatch({ type: 'reset' })
            return next
          })}
        />
      )}
      <div className="content">
      <Header
        git={git}
        app={app}
        running={lockChats}
        onChooseFolder={chooseFolder}
        onSkills={() => setShowSkills(true)}
        onMemory={() => setShowMemory(true)}
        onSettings={() => setShowSettings(true)}
        onTeam={() => setShowTeam(true)}
        onConnectors={() => setShowConnectors(true)}
        onTasks={() => setShowTasks(true)}
        view={view}
        onView={setView}
        showViews={!needsKey}
        filesOpen={filesOpen}
        onToggleFiles={toggleFiles}
      />
      {whatsNew && (
        <WhatsNewDialog
          notes={whatsNew.notes}
          title={whatsNew.title}
          onClose={() => {
            if (whatsNew.afterUpdate) void api.markWhatsNewSeen().then(setApp)
            setWhatsNew(null)
          }}
        />
      )}
      {reportDraft && <ReportProblemDialog draft={reportDraft} onClose={() => setReportDraft(null)} />}
      {showShortcuts && (
        <ShortcutsDialog
          globals={[
            { keys: app.summon.shortcut, what: 'Bring Clippy forward' },
            { keys: app.capture.shortcut, what: 'Capture the screen' },
            { keys: app.voice.settings.shortcut, what: 'Talk' }
          ]}
          onClose={() => setShowShortcuts(false)}
        />
      )}
      {showProfiles && (
        <ProfilesDialog
          app={app}
          onState={setApp}
          skills={skillNames}
          onClose={() => {
            setShowProfiles(false)
            setStudioTab('profiles')
          }}
          initialRef={app.chatProfileRef}
          initialTab={studioTab}
          onRunWorkflow={(w) => setRunningFor(w)}
        />
      )}
      {runningFor && <WorkflowRunDialog w={runningFor} onClose={() => setRunningFor(null)} onRun={(inputs) => startWorkflow(runningFor, inputs)} />}
      {showPalette && <Palette app={app} locked={lockChats} actions={paletteActions} onClose={() => setShowPalette(false)} />}
      {showTasks && (
        <TasksDialog
          app={app}
          onState={setApp}
          initial={taskDraft}
          editTaskId={editTaskId}
          onClose={() => {
            setShowTasks(false)
            setTaskDraft(null)
            setEditTaskId(null)
          }}
          onOpenShared={(sharedId) => {
            setView('chat')
            setViewingShared(sharedId)
          }}
          onOpenChat={(chatId) =>
            void run(async () => {
              setViewingShared(null)
              const opened = await api.openChat(chatId)
              dispatch({ type: 'load', turns: opened.turns })
              return opened.state
            })
          }
        />
      )}
      {showConnectors && <ConnectorsDialog app={app} onState={setApp} onClose={() => setShowConnectors(false)} />}
      {showUsage && <UsageDialog app={app} onState={setApp} onClose={() => setShowUsage(false)} />}
      {app.usage.budget !== null && app.usage.warning && budgetDismissed !== `${app.usage.blocked}` && (
        <div className={`notice${app.usage.blocked ? '' : ' info'}`} role="status">
          <span>
            {app.usage.blocked
              ? `You've reached your $${app.usage.budget.toFixed(2)} monthly budget in ${app.usage.teamName}. New runs are paused until a team owner or admin raises it, or the month ends.`
              : `You've used $${app.usage.monthSpend.toFixed(2)} of your $${app.usage.budget.toFixed(2)} monthly budget in ${app.usage.teamName}.`}
          </span>
          <span>
            <button className="link" onClick={() => setShowUsage(true)}>
              Usage
            </button>
            <button className="link" onClick={() => setBudgetDismissed(`${app.usage.blocked}`)}>
              Dismiss
            </button>
          </span>
        </div>
      )}
      {sharing && (
        <ShareDialog
          app={app}
          chatId={sharing}
          chatTitle={app.chats.find((c) => c.id === sharing)?.title ?? 'this chat'}
          onState={setApp}
          onClose={() => setSharing(null)}
        />
      )}
      {showTeam && (
        <TeamDialog
          app={app}
          onState={setApp}
          joinCode={joinCode}
          onClose={() => {
            setShowTeam(false)
            setJoinCode(null)
          }}
        />
      )}
      {app.update && updateDismissed !== app.update.version && (
        <div className="notice info" role="status">
          <span>
            {app.appName} {app.update.version} is available{app.update.notes ? `: ${app.update.notes}` : '.'}
          </span>
          <span>
            <button className="link" onClick={() => void api.downloadUpdate().catch((err) => setNotice(errorMessage(err)))}>
              Download
            </button>
            <button className="link" onClick={() => setUpdateDismissed(app.update?.version ?? null)}>
              Later
            </button>
          </span>
        </div>
      )}
      {showSettings && (
        <SettingsDialog
          app={app}
          running={running}
          onState={setApp}
          onChangeKey={() => setEditingKey(true)}
          onCaptureSettings={() => setShowCapture(true)}
          onUsage={() => setShowUsage(true)}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showCapture && (
        <CaptureSettings
          capture={app.capture}
          onState={setApp}
          onClose={() => {
            setShowCapture(false)
            void api.getState().then(setApp)
          }}
        />
      )}
      {showMemory && (
        <MemoryDialog
          refreshKey={runsEnded}
          askBlockedReason={running ? 'The agent is busy. Try again when it finishes.' : needsKey ? 'Add your API key first.' : blockedReason}
          onAsk={(message) => void send(message)}
          onClose={() => setShowMemory(false)}
        />
      )}
      {showSkills && (
        <SkillsDialog
          onClose={() => setShowSkills(false)}
          onChanged={() => void api.getState().then(setApp)}
          teamSkills={app.teamSkills}
          teamName={app.account.teams.find((t) => t.id === app.account.currentTeamId)?.name ?? null}
        />
      )}
      {!app.network.online && (
        <div className="notice info offline-banner" role="status">
          <span>
            You&apos;re offline{app.network.since ? ` since ${new Date(app.network.since).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''}. Files, saved
            chats, search, memory and settings still work. A message you send waits until you&apos;re back online.
          </span>
        </div>
      )}
      {voice.error && (
        <div className="notice" role="alert">
          {voice.error}
          <button className="link" onClick={voice.clearError}>Dismiss</button>
        </div>
      )}
      {live.error && (
        <div className="notice" role="alert">
          {live.error}
          <button className="link" onClick={live.clearError}>Dismiss</button>
        </div>
      )}
      {live.phase !== 'off' && (
        <div className={`voice-mode voice-${live.phase}`} role="status" aria-live="polite">
          <span className="voice-dot" aria-hidden />
          <span>
            {live.phase === 'listening'
              ? 'Voice mode: listening'
              : live.phase === 'hearing'
                ? 'Hearing you…'
                : live.phase === 'thinking'
                  ? 'Working on it…'
                  : 'Speaking (talk to interrupt)'}
          </span>
          <button className="link" onClick={live.stop}>
            End (Esc)
          </button>
        </div>
      )}
      {info && (
        <div className="notice info" role="status">
          {info}
          <button className="link" onClick={() => setInfo(null)}>Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="notice" role="alert">
          {notice}
          <button className="link" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}
      <div className="workspace">
        <div className="main-col">
          {!needsKey && view === 'data' ? (
            <DataStudioView app={app} />
          ) : !needsKey && view === 'today' ? (
            <TodayView
              app={app}
              onState={setApp}
              refreshKey={`${runsEnded}|${app.tasksWaiting.join()}|${app.backgroundChatIds.join()}|${app.tasks.map((t) => `${t.id}:${t.widget}:${t.lastRun?.id}:${t.lastRun?.status}`).join()}`}
              onOpenChat={openChat}
              onFollowUp={(folder, message) => {
                if (lockChats) {
                  setNotice('Stop or wait for the current run, then ask about it.')
                  return
                }
                void run(async () => {
                  setViewingShared(null)
                  const next = folder === app.folder ? await api.newChat() : await api.useFolder(folder)
                  dispatch({ type: 'reset' })
                  return next
                }).then(() => {
                  setView('chat')
                  setDraft({ text: message, key: Date.now() })
                })
              }}
              onOpenShared={(sharedId) => {
                setView('chat')
                setViewingShared(sharedId)
              }}
              onStart={(folder, message) => {
                if (lockChats) {
                  setNotice('Stop or wait for the current run, then try again.')
                  return
                }
                void run(async () => {
                  setViewingShared(null)
                  const next = folder === app.folder ? await api.newChat() : await api.useFolder(folder)
                  dispatch({ type: 'reset' })
                  return next
                }).then(() => {
                  setView('chat')
                  void send(message)
                })
              }}
              onAddWidget={() => {
                setTaskDraft({ name: '', prompt: '', widget: 'list' })
                setShowTasks(true)
              }}
              onEditTask={(id) => {
                setEditTaskId(id)
                setShowTasks(true)
              }}
            />
          ) : needsKey ? (
            <KeyPrompt
              app={app}
              onSave={(key) => run(async () => {
                const next = await api.setApiKey(key)
                setEditingKey(false)
                return next
              })}
              onClear={() => run(() => api.clearApiKey())}
              onCancel={app.key.hasKey ? () => setEditingKey(false) : undefined}
            />
          ) : viewingShared ? (
            <SharedChatView
              key={viewingShared}
              sharedId={viewingShared}
              focusTurn={sharedFocus}
              app={app}
              onState={setApp}
              onClose={() => setViewingShared(null)}
              onContinue={(message) => {
                setViewingShared(null)
                if (running) {
                  setNotice('Stop or wait for the current run, then continue the shared chat.')
                  return
                }
                void run(async () => {
                  const next = await api.newChat()
                  dispatch({ type: 'reset' })
                  return next
                }).then(() => setDraft({ text: message, key: Date.now() }))
              }}
            />
          ) : (
            <>
              {showFind && <FindBar ref={findRef} container=".chat" contentKey={chat.turns} onClose={() => setShowFind(false)} />}
              <LiveHostBar app={app} onState={setApp} />
              {app.chatForkedFrom && (
                <div className="fork-banner no-print">
                  Forked from{' '}
                  <button className="link" disabled={running} onClick={() => openChat(app.chatForkedFrom!.chatId)}>
                    “{app.chatForkedFrom.title}”
                  </button>{' '}
                  · changes made before the fork can only be undone there
                </div>
              )}
              <ChatView
                turns={chat.turns}
                folder={app.folder}
                onSuggest={(text) => setDraft({ text, key: Date.now() })}
                onChangeKey={running ? undefined : () => setEditingKey(true)}
                onRespond={api.respondApproval}
                onExport={(id) => void exportPdf(id)}
                onUndo={running ? undefined : (id) => void undoChanges(id)}
                onFork={
                  running || !app.chatId
                    ? undefined
                    : (id) =>
                        void api.forkChat(app.chatId!, id).then(
                          (r) => {
                            setApp(r.state)
                            openChat(r.chatId)
                            setInfo('This is a fork: a new chat with everything up to that message. The original is unchanged.')
                          },
                          (err) => setNotice(errorMessage(err))
                        )
                }
                speakingTurn={speech.speaking}
                onSpeak={(id) => {
                  if (speech.speaking === id) return speech.stop()
                  const t = chat.turns.find((x) => x.id === id)
                  const text = t ? t.items.flatMap((i) => (i.type === 'text' ? [i.text] : [])).join('\n\n') : ''
                  if (text) speech.speak(id, text)
                }}
              />
            </>
          )}
          {queued && !viewingShared && view === 'chat' && (
            <div className="queued-message" role="status">
              <span className="queued-text" title={queued.text}>
                Waiting to send when you&apos;re back online: “{queued.text}”
              </span>
              <span>
                <button className="link" onClick={() => {
                  const q = queued
                  setQueued(null)
                  void send(q.text, q.options, true)
                }}>
                  Send now
                </button>
                <button className="link danger" onClick={() => setQueued(null)}>
                  Cancel
                </button>
              </span>
            </div>
          )}
          {!viewingShared && (view === 'chat' || needsKey) && <Composer
            disabledReason={needsKey ? 'Add your API key above first.' : blockedReason}
            running={running}
            modes={app.modes}
            onModes={(next) => run(() => api.setChatModes(next))}
            onSend={(text) => void send(text)}
            onCommand={onCommand}
            skills={skillNames}
            profiles={app.profiles}
            profileRef={app.chatProfileRef}
            onProfile={(ref) => void run(() => api.setChatProfile(ref))}
            onManageProfiles={() => setShowProfiles(true)}
            model={app.chatModel}
            onModel={(m) => void run(() => api.setChatModel(m))}
            onStop={() => void api.stop()}
            attachments={attachments}
            capturing={capturing}
            shortcut={app.capture.shortcut}
            onCapture={() => void capture()}
            onRemoveAttachment={(id) => {
              setAttachments((prev) => prev.filter((a) => a.id !== id))
              void api.removeAttachment(id)
            }}
            onCaptureSettings={() => setShowCapture(true)}
            draft={draft}
            append={append}
            focusKey={focusKey}
            liveVoice={{ on: live.phase !== 'off', toggle: () => (live.phase === 'off' ? void live.start() : live.stop()) }}
            voice={{
              phase: voice.phase,
              holdKeyName: HOLD_KEYS.find((k) => k.code === voiceSettings.holdKey && k.code)?.name ?? '',
              onPress: () => void voice.start(),
              onRelease: () => void voice.stop()
            }}
          />}
        </div>
        {app.folder && (
          <div className="files-wrap" hidden={!filesOpen}>
          <FilesPanel
            folder={app.folder}
            chatId={app.chatId}
            git={git}
            changesKey={changesKey}
            turnOrder={chat.turns.map((t) => t.id)}
            gitTools={app.gitTools}
            onSendComments={async (message) => {
              if (running) {
                setNotice('The agent is busy. Send your comments when it finishes.')
                return false
              }
              setView('chat')
              await send(message)
              return true
            }}
          />
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

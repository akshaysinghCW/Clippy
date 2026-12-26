// Exposes exactly the typed API in @shared/types to the UI, nothing more.
// There is deliberately no generic "send to any channel" function.

import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { DeepLink } from '@shared/deepLink'
import { IPC, type ClippyApi, type AgentEvent, type CaptureResult, type MenuCommand, type ComputerOverlayState } from '@shared/types'

const api: ClippyApi = {
  getState: () => ipcRenderer.invoke(IPC.getState),
  chooseFolder: () => ipcRenderer.invoke(IPC.chooseFolder),
  setApiKey: (key) => ipcRenderer.invoke(IPC.setApiKey, key),
  clearApiKey: () => ipcRenderer.invoke(IPC.clearApiKey),
  send: (text, turnId, attachmentIds = [], options = {}) => ipcRenderer.invoke(IPC.send, text, turnId, attachmentIds, options),
  stop: () => ipcRenderer.invoke(IPC.stop),
  newChat: () => ipcRenderer.invoke(IPC.newChat),
  respondApproval: (approvalId, decision) => ipcRenderer.invoke(IPC.respondApproval, approvalId, decision),
  setApprovalMode: (mode) => ipcRenderer.invoke(IPC.setApprovalMode, mode),
  setChatModes: (modes) => ipcRenderer.invoke(IPC.setChatModes, modes),
  setShellSettings: (shell) => ipcRenderer.invoke(IPC.setShellSettings, shell),
  setWebSettings: (web) => ipcRenderer.invoke(IPC.setWebSettings, web),
  setComputerSettings: (next) => ipcRenderer.invoke(IPC.setComputerSettings, next),
  computerShot: () => ipcRenderer.invoke(IPC.computerShot),
  requestAccessibility: () => ipcRenderer.invoke(IPC.requestAccessibility),
  openPrivacySettings: (pane) => ipcRenderer.invoke(IPC.openPrivacySettings, pane),
  computerOverlayState: () => ipcRenderer.invoke(IPC.computerOverlayState),
  setVoiceSettings: (next) => ipcRenderer.invoke(IPC.setVoiceSettings, next),
  downloadVoiceModel: () => ipcRenderer.invoke(IPC.downloadVoiceModel),
  cancelVoiceDownload: () => ipcRenderer.invoke(IPC.cancelVoiceDownload),
  removeVoiceModel: () => ipcRenderer.invoke(IPC.removeVoiceModel),
  onVoiceShortcut: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on(IPC.voiceShortcut, handler)
    return () => ipcRenderer.removeListener(IPC.voiceShortcut, handler)
  },
  focusWindow: () => ipcRenderer.invoke(IPC.focusWindow),
  markWhatsNewSeen: () => ipcRenderer.invoke(IPC.markWhatsNewSeen),
  installGit: () => ipcRenderer.invoke(IPC.installGit),
  restoreBackup: (name) => ipcRenderer.invoke(IPC.restoreBackup, name),
  startupProblems: () => ipcRenderer.invoke(IPC.startupProblems),
  startupRestore: (name) => ipcRenderer.invoke(IPC.startupRestore, name),
  startupContinue: () => ipcRenderer.invoke(IPC.startupContinue),
  startupRetry: () => ipcRenderer.invoke(IPC.startupRetry),
  startupRevealData: () => ipcRenderer.invoke(IPC.startupRevealData),
  startupQuit: () => ipcRenderer.invoke(IPC.startupQuit),
  setChatPinned: (chatId, pinned) => ipcRenderer.invoke(IPC.setChatPinned, chatId, pinned),
  setSummonShortcut: (accelerator) => ipcRenderer.invoke(IPC.setSummonShortcut, accelerator),
  onFocusMessage: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on(IPC.focusMessage, handler)
    return () => ipcRenderer.removeListener(IPC.focusMessage, handler)
  },
  onComputerOverlay: (listener) => {
    const handler = (_e: unknown, state: ComputerOverlayState): void => listener(state)
    ipcRenderer.on(IPC.computerOverlay, handler)
    return () => ipcRenderer.removeListener(IPC.computerOverlay, handler)
  },
  openChat: (chatId) => ipcRenderer.invoke(IPC.openChat, chatId),
  deleteChat: (chatId) => ipcRenderer.invoke(IPC.deleteChat, chatId),
  listFiles: (dir) => ipcRenderer.invoke(IPC.listFiles, dir),
  chatChanges: () => ipcRenderer.invoke(IPC.chatChanges),
  readTextFile: (path) => ipcRenderer.invoke(IPC.readTextFile, path),
  saveTextFile: (path, text, baseHash) => ipcRenderer.invoke(IPC.saveTextFile, path, text, baseHash),
  userEdits: () => ipcRenderer.invoke(IPC.userEdits),
  undoUserEdit: (id) => ipcRenderer.invoke(IPC.undoUserEdit, id),
  todayPage: () => ipcRenderer.invoke(IPC.todayPage),
  saveTodayLayout: (items) => ipcRenderer.invoke(IPC.saveTodayLayout, items),
  refreshWidget: (taskId) => ipcRenderer.invoke(IPC.refreshWidget, taskId),
  refreshAllWidgets: () => ipcRenderer.invoke(IPC.refreshAllWidgets),
  addBuiltinWidget: (id) => ipcRenderer.invoke(IPC.addBuiltinWidget, id),
  removeWidget: (key) => ipcRenderer.invoke(IPC.removeWidget, key),
  publishTodayPage: (name) => ipcRenderer.invoke(IPC.publishTodayPage, name),
  unpublishTodayPage: (id) => ipcRenderer.invoke(IPC.unpublishTodayPage, id),
  applyTodayPage: (id) => ipcRenderer.invoke(IPC.applyTodayPage, id),
  searchChats: (query) => ipcRenderer.invoke(IPC.searchChats, query),
  chatFolders: () => ipcRenderer.invoke(IPC.chatFolders),
  useFolder: (folder) => ipcRenderer.invoke(IPC.useFolder, folder),
  undoChanges: (turnId) => ipcRenderer.invoke(IPC.undoChanges, turnId),
  gitState: () => ipcRenderer.invoke(IPC.gitState),
  setChatProfile: (ref) => ipcRenderer.invoke(IPC.setChatProfile, ref),
  setChatModel: (model) => ipcRenderer.invoke(IPC.setChatModel, model),
  testBackend: (url, key) => ipcRenderer.invoke(IPC.testBackend, url, key),
  setBackend: (url, key) => ipcRenderer.invoke(IPC.setBackend, url, key),
  useBuiltInBackend: () => ipcRenderer.invoke(IPC.useBuiltInBackend),
  saveProfile: (id, def) => ipcRenderer.invoke(IPC.saveProfile, id, def),
  deleteProfile: (id) => ipcRenderer.invoke(IPC.deleteProfile, id),
  copyProfile: (ref) => ipcRenderer.invoke(IPC.copyProfile, ref),
  publishProfile: (id, version) => ipcRenderer.invoke(IPC.publishProfile, id, version),
  listVersions: (kind, id) => ipcRenderer.invoke(IPC.listVersions, kind, id),
  compareVersions: (kind, id, from, to) => ipcRenderer.invoke(IPC.compareVersions, kind, id, from, to),
  restoreVersion: (kind, id, version) => ipcRenderer.invoke(IPC.restoreVersion, kind, id, version),
  useLatestTeamVersion: (kind, id) => ipcRenderer.invoke(IPC.useLatestTeamVersion, kind, id),
  followTeamLatest: (kind, id, on) => ipcRenderer.invoke(IPC.followTeamLatest, kind, id, on),
  runExperiment: (kind, id, variant) => ipcRenderer.invoke(IPC.runExperiment, kind, id, variant),
  listExperiments: (kind, id) => ipcRenderer.invoke(IPC.listExperiments, kind, id),
  deleteExperiment: (id) => ipcRenderer.invoke(IPC.deleteExperiment, id),
  onExperimentProgress: (listener) => {
    const handler = (_e: unknown, p: Parameters<typeof listener>[0]): void => listener(p)
    ipcRenderer.on(IPC.experimentProgress, handler)
    return () => {
      ipcRenderer.removeListener(IPC.experimentProgress, handler)
    }
  },
  playground: (def, message) => ipcRenderer.invoke(IPC.playground, def, message),
  unpublishProfile: (id) => ipcRenderer.invoke(IPC.unpublishProfile, id),
  refreshProfiles: () => ipcRenderer.invoke(IPC.refreshProfiles),
  runProfileTests: (ref) => ipcRenderer.invoke(IPC.runProfileTests, ref),
  onProfileTestProgress: (listener) => {
    const handler = (_e: unknown, p: { ref: string; done: number; total: number }): void => listener(p)
    ipcRenderer.on(IPC.profileTestProgress, handler)
    return () => ipcRenderer.removeListener(IPC.profileTestProgress, handler)
  },
  revealProfileTests: (ref) => ipcRenderer.invoke(IPC.revealProfileTests, ref),
  gitDiff: (path, from) => ipcRenderer.invoke(IPC.gitDiff, path, from),
  previewFile: (path) => ipcRenderer.invoke(IPC.previewFile, path),
  openFile: (path) => ipcRenderer.invoke(IPC.openFile, path),
  revealFile: (path) => ipcRenderer.invoke(IPC.revealFile, path),
  trashFile: (path) => ipcRenderer.invoke(IPC.trashFile, path),
  addDroppedFiles: (files, dir) => {
    // Only files the user really dropped have a path; a File made in the page has none.
    const paths = Array.from(files, (f) => webUtils.getPathForFile(f)).filter(Boolean)
    return paths.length ? ipcRenderer.invoke(IPC.addFiles, paths, dir) : Promise.resolve([])
  },
  listSkills: () => ipcRenderer.invoke(IPC.listSkills),
  setSkillEnabled: (id, enabled) => ipcRenderer.invoke(IPC.setSkillEnabled, id, enabled),
  getPublicSkills: () => ipcRenderer.invoke(IPC.getPublicSkills),
  removeSkill: (id) => ipcRenderer.invoke(IPC.removeSkill, id),
  revealSkillsFolder: () => ipcRenderer.invoke(IPC.revealSkillsFolder),
  capture: () => ipcRenderer.invoke(IPC.capture),
  removeAttachment: (id) => ipcRenderer.invoke(IPC.removeAttachment, id),
  onCaptured: (listener) => {
    const handler = (_e: IpcRendererEvent, result: CaptureResult): void => listener(result)
    ipcRenderer.on(IPC.captured, handler)
    return () => {
      ipcRenderer.removeListener(IPC.captured, handler)
    }
  },
  setCaptureShortcut: (accelerator) => ipcRenderer.invoke(IPC.setCaptureShortcut, accelerator),
  openScreenRecordingSettings: () => ipcRenderer.invoke(IPC.openScreenRecordingSettings),
  setDesktopSettings: (settings) => ipcRenderer.invoke(IPC.setDesktopSettings, settings),
  revealDataFolder: () => ipcRenderer.invoke(IPC.revealDataFolder),
  onMenuCommand: (listener) => {
    const handler = (_e: IpcRendererEvent, command: MenuCommand): void => listener(command)
    ipcRenderer.on(IPC.menuCommand, handler)
    return () => {
      ipcRenderer.removeListener(IPC.menuCommand, handler)
    }
  },
  onDeepLink: (listener) => {
    const handler = (_e: IpcRendererEvent, link: DeepLink): void => listener(link)
    ipcRenderer.on(IPC.deepLink, handler)
    return () => {
      ipcRenderer.removeListener(IPC.deepLink, handler)
    }
  },
  finishFirstRun: () => ipcRenderer.invoke(IPC.finishFirstRun),
  signInWithEmail: (email) => ipcRenderer.invoke(IPC.signInWithEmail, email),
  signInWithGoogle: () => ipcRenderer.invoke(IPC.signInWithGoogle),
  signInWithCompany: (email) => ipcRenderer.invoke(IPC.signInWithCompany, email),
  cancelSignIn: () => ipcRenderer.invoke(IPC.cancelSignIn),
  signOut: () => ipcRenderer.invoke(IPC.signOut),
  onAccountChanged: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on(IPC.accountChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC.accountChanged, handler)
    }
  },
  onTurnStarted: (listener) => {
    const handler = (_e: unknown, t: Parameters<typeof listener>[0]): void => listener(t)
    ipcRenderer.on(IPC.turnStarted, handler)
    return () => {
      ipcRenderer.removeListener(IPC.turnStarted, handler)
    }
  },
  createTeam: (name) => ipcRenderer.invoke(IPC.createTeam, name),
  renameTeam: (teamId, name) => ipcRenderer.invoke(IPC.renameTeam, teamId, name),
  selectTeam: (teamId) => ipcRenderer.invoke(IPC.selectTeam, teamId),
  listMembers: (teamId) => ipcRenderer.invoke(IPC.listMembers, teamId),
  listInvites: (teamId) => ipcRenderer.invoke(IPC.listInvites, teamId),
  createInvite: (teamId, role, maxUses) => ipcRenderer.invoke(IPC.createInvite, teamId, role, maxUses),
  revokeInvite: (inviteId) => ipcRenderer.invoke(IPC.revokeInvite, inviteId),
  previewInvite: (code) => ipcRenderer.invoke(IPC.previewInvite, code),
  acceptInvite: (code) => ipcRenderer.invoke(IPC.acceptInvite, code),
  setMemberRole: (teamId, userId, role) => ipcRenderer.invoke(IPC.setMemberRole, teamId, userId, role),
  removeMember: (teamId, userId) => ipcRenderer.invoke(IPC.removeMember, teamId, userId),
  deleteTeam: (teamId) => ipcRenderer.invoke(IPC.deleteTeam, teamId),
  downloadUpdate: () => ipcRenderer.invoke(IPC.downloadUpdate),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  createProject: (name, instructions) => ipcRenderer.invoke(IPC.createProject, name, instructions),
  updateProject: (projectId, name, instructions) => ipcRenderer.invoke(IPC.updateProject, projectId, name, instructions),
  deleteProject: (projectId) => ipcRenderer.invoke(IPC.deleteProject, projectId),
  linkProjectFolder: (projectId) => ipcRenderer.invoke(IPC.linkProjectFolder, projectId),
  unlinkProjectFolder: (projectId) => ipcRenderer.invoke(IPC.unlinkProjectFolder, projectId),
  openProject: (projectId) => ipcRenderer.invoke(IPC.openProject, projectId),
  shareChat: (chatId, projectId) => ipcRenderer.invoke(IPC.shareChat, chatId, projectId),
  unshareChat: (chatId) => ipcRenderer.invoke(IPC.unshareChat, chatId),
  getSharedChat: (sharedId) => ipcRenderer.invoke(IPC.getSharedChat, sharedId),
  removeSharedChat: (sharedId) => ipcRenderer.invoke(IPC.removeSharedChat, sharedId),
  watchSharedChat: (sharedId) => ipcRenderer.invoke(IPC.watchSharedChat, sharedId),
  saveTeamSettings: (instructions, guardrails) => ipcRenderer.invoke(IPC.saveTeamSettings, instructions, guardrails),
  publishTeamSkill: (skillId) => ipcRenderer.invoke(IPC.publishTeamSkill, skillId),
  removeTeamSkill: (skillId) => ipcRenderer.invoke(IPC.removeTeamSkill, skillId),
  getUsage: () => ipcRenderer.invoke(IPC.getUsage),
  getTeamUsage: () => ipcRenderer.invoke(IPC.getTeamUsage),
  setMemberBudget: (userId, monthlyUsd) => ipcRenderer.invoke(IPC.setMemberBudget, userId, monthlyUsd),
  saveConnector: (def, secrets) => ipcRenderer.invoke(IPC.saveConnector, def, secrets),
  testConnector: (id) => ipcRenderer.invoke(IPC.testConnector, id),
  setConnectorEnabled: (id, enabled) => ipcRenderer.invoke(IPC.setConnectorEnabled, id, enabled),
  signInConnector: (id) => ipcRenderer.invoke(IPC.signInConnector, id),
  signOutConnector: (id) => ipcRenderer.invoke(IPC.signOutConnector, id),
  removeConnector: (id) => ipcRenderer.invoke(IPC.removeConnector, id),
  publishConnector: (id) => ipcRenderer.invoke(IPC.publishConnector, id),
  unpublishConnector: (id) => ipcRenderer.invoke(IPC.unpublishConnector, id),
  addTeamConnector: (id) => ipcRenderer.invoke(IPC.addTeamConnector, id),
  acceptTeamConnectorChange: (id) => ipcRenderer.invoke(IPC.acceptTeamConnectorChange, id),
  connectMail: (provider) => ipcRenderer.invoke(IPC.connectMail, provider),
  cancelMailSignIn: () => ipcRenderer.invoke(IPC.cancelMailSignIn),
  disconnectMail: () => ipcRenderer.invoke(IPC.disconnectMail),
  setMailAccess: (access) => ipcRenderer.invoke(IPC.setMailAccess, access),
  setProactiveSettings: (settings) => ipcRenderer.invoke(IPC.setProactiveSettings, settings),
  checkWatcherNow: (taskId) => ipcRenderer.invoke(IPC.checkWatcherNow, taskId),
  acceptSuggestion: (id) => ipcRenderer.invoke(IPC.acceptSuggestion, id),
  dismissSuggestion: (id) => ipcRenderer.invoke(IPC.dismissSuggestion, id),
  publishTeamTask: (localTaskId, sharing) => ipcRenderer.invoke(IPC.publishTeamTask, localTaskId, sharing),
  updateTeamTaskSharing: (teamTaskId, sharing) => ipcRenderer.invoke(IPC.updateTeamTaskSharing, teamTaskId, sharing),
  unpublishTeamTask: (teamTaskId) => ipcRenderer.invoke(IPC.unpublishTeamTask, teamTaskId),
  subscribeTeamTask: (teamTaskId, on) => ipcRenderer.invoke(IPC.subscribeTeamTask, teamTaskId, on),
  copyTeamTask: (teamTaskId) => ipcRenderer.invoke(IPC.copyTeamTask, teamTaskId),
  teamTaskHistory: (teamTaskId) => ipcRenderer.invoke(IPC.teamTaskHistory, teamTaskId),
  saveWorkflow: (id, def) => ipcRenderer.invoke(IPC.saveWorkflow, id, def),
  deleteWorkflow: (id) => ipcRenderer.invoke(IPC.deleteWorkflow, id),
  publishWorkflow: (id, version) => ipcRenderer.invoke(IPC.publishWorkflow, id, version),
  unpublishWorkflow: (id) => ipcRenderer.invoke(IPC.unpublishWorkflow, id),
  runWorkflow: (ref, inputs) => ipcRenderer.invoke(IPC.runWorkflow, ref, inputs),
  chooseWorkflowFile: () => ipcRenderer.invoke(IPC.chooseWorkflowFile),
  dataFiles: () => ipcRenderer.invoke(IPC.dataFiles),
  dataOpen: (files) => ipcRenderer.invoke(IPC.dataOpen, files),
  dataAsk: (question, previous) => ipcRenderer.invoke(IPC.dataAsk, question, previous),
  dataQuery: (sql) => ipcRenderer.invoke(IPC.dataQuery, sql),
  dataStop: () => ipcRenderer.invoke(IPC.dataStop),
  dataExport: (sql, format) => ipcRenderer.invoke(IPC.dataExport, sql, format),
  savedQueries: () => ipcRenderer.invoke(IPC.savedQueries),
  saveQuery: (id, name, sql) => ipcRenderer.invoke(IPC.saveQuery, id, name, sql),
  deleteQuery: (id) => ipcRenderer.invoke(IPC.deleteQuery, id),
  setQueryWidget: (id, kind) => ipcRenderer.invoke(IPC.setQueryWidget, id, kind),
  refreshQueryWidget: (id) => ipcRenderer.invoke(IPC.refreshQueryWidget, id),
  forkChat: (chatId, turnId) => ipcRenderer.invoke(IPC.forkChat, chatId, turnId),
  teamActivity: () => ipcRenderer.invoke(IPC.teamActivity),
  exportTeamActivity: (entries) => ipcRenderer.invoke(IPC.exportTeamActivity, entries),
  setLiveChats: (on) => ipcRenderer.invoke(IPC.setLiveChats, on),
  startLiveChat: () => ipcRenderer.invoke(IPC.startLiveChat),
  endLiveChat: () => ipcRenderer.invoke(IPC.endLiveChat),
  pauseLiveChat: (paused) => ipcRenderer.invoke(IPC.pauseLiveChat, paused),
  inviteToLiveChat: (userId, canApprove) => ipcRenderer.invoke(IPC.inviteToLiveChat, userId, canApprove),
  setLiveApprover: (userId, canApprove) => ipcRenderer.invoke(IPC.setLiveApprover, userId, canApprove),
  removeFromLiveChat: (userId) => ipcRenderer.invoke(IPC.removeFromLiveChat, userId),
  liveChat: (sharedId) => ipcRenderer.invoke(IPC.liveChat, sharedId),
  watchLiveChat: (sharedId) => ipcRenderer.invoke(IPC.watchLiveChat, sharedId),
  sendToLiveChat: (sharedId, text) => ipcRenderer.invoke(IPC.sendToLiveChat, sharedId, text),
  cancelLiveMessage: (messageId) => ipcRenderer.invoke(IPC.cancelLiveMessage, messageId),
  answerLiveApproval: (approvalId, decision, reason) => ipcRenderer.invoke(IPC.answerLiveApproval, approvalId, decision, reason),
  leaveLiveChat: (sharedId) => ipcRenderer.invoke(IPC.leaveLiveChat, sharedId),
  liveTyping: (typing) => ipcRenderer.invoke(IPC.liveTyping, typing),
  discussion: (sharedId) => ipcRenderer.invoke(IPC.discussion, sharedId),
  startThread: (sharedId, turnId, body) => ipcRenderer.invoke(IPC.startThread, sharedId, turnId, body),
  replyToThread: (sharedId, threadId, body) => ipcRenderer.invoke(IPC.replyToThread, sharedId, threadId, body),
  resolveThread: (sharedId, threadId, resolved) => ipcRenderer.invoke(IPC.resolveThread, sharedId, threadId, resolved),
  removeThread: (sharedId, threadId) => ipcRenderer.invoke(IPC.removeThread, sharedId, threadId),
  editComment: (sharedId, commentId, body) => ipcRenderer.invoke(IPC.editComment, sharedId, commentId, body),
  removeComment: (sharedId, commentId) => ipcRenderer.invoke(IPC.removeComment, sharedId, commentId),
  saveNote: (sharedId, turnId, body) => ipcRenderer.invoke(IPC.saveNote, sharedId, turnId, body),
  notifications: () => ipcRenderer.invoke(IPC.notifications),
  markNotificationsRead: (ids) => ipcRenderer.invoke(IPC.markNotificationsRead, ids),
  mentionable: () => ipcRenderer.invoke(IPC.mentionable),
  dataImports: () => ipcRenderer.invoke(IPC.dataImports),
  saveDataImport: (id, def, secret) => ipcRenderer.invoke(IPC.saveDataImport, id, def, secret),
  deleteDataImport: (id) => ipcRenderer.invoke(IPC.deleteDataImport, id),
  runDataImport: (id) => ipcRenderer.invoke(IPC.runDataImport, id),
  dataImportRuns: (id) => ipcRenderer.invoke(IPC.dataImportRuns, id),
  chooseImportFile: () => ipcRenderer.invoke(IPC.chooseImportFile),
  importConnectorTools: () => ipcRenderer.invoke(IPC.importConnectorTools),
  dataTools: () => ipcRenderer.invoke(IPC.dataTools),
  setDataTools: (on) => ipcRenderer.invoke(IPC.setDataTools, on),
  reportDraft: () => ipcRenderer.invoke(IPC.reportDraft),
  sendReport: (report) => ipcRenderer.invoke(IPC.sendReport, report),
  problemReports: () => ipcRenderer.invoke(IPC.problemReports),
  setReportStatus: (id, status) => ipcRenderer.invoke(IPC.setReportStatus, id, status),
  removeReport: (id) => ipcRenderer.invoke(IPC.removeReport, id),
  companySetup: () => ipcRenderer.invoke(IPC.companySetup),
  addCompanyDomain: (domain) => ipcRenderer.invoke(IPC.addCompanyDomain, domain),
  removeCompanyDomain: (domain) => ipcRenderer.invoke(IPC.removeCompanyDomain, domain),
  connectDirectory: () => ipcRenderer.invoke(IPC.connectDirectory),
  setDirectoryEnabled: (enabled) => ipcRenderer.invoke(IPC.setDirectoryEnabled, enabled),
  disconnectDirectory: () => ipcRenderer.invoke(IPC.disconnectDirectory),
  onLiveChanged: (listener) => {
    const handler = (_e: unknown, p: Parameters<typeof listener>[0]): void => listener(p)
    ipcRenderer.on(IPC.liveChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC.liveChanged, handler)
    }
  },
  saveTask: (task) => ipcRenderer.invoke(IPC.saveTask, task),
  deleteTask: (id) => ipcRenderer.invoke(IPC.deleteTask, id),
  setTaskPaused: (id, paused) => ipcRenderer.invoke(IPC.setTaskPaused, id, paused),
  runTaskNow: (id) => ipcRenderer.invoke(IPC.runTaskNow, id),
  taskRuns: (id) => ipcRenderer.invoke(IPC.taskRuns, id),
  chooseTaskFolder: () => ipcRenderer.invoke(IPC.chooseTaskFolder),
  exportPdf: (suggestedName) => ipcRenderer.invoke(IPC.exportPdf, suggestedName),
  onSharedChanged: (listener) => {
    const handler = (_e: IpcRendererEvent, sharedId: string | null): void => listener(sharedId)
    ipcRenderer.on(IPC.sharedChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC.sharedChanged, handler)
    }
  },
  getMemory: () => ipcRenderer.invoke(IPC.getMemory),
  saveMemory: (text, baseUpdatedAt) => ipcRenderer.invoke(IPC.saveMemory, text, baseUpdatedAt),
  onFilesChanged: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on(IPC.filesChanged, handler)
    return () => {
      ipcRenderer.removeListener(IPC.filesChanged, handler)
    }
  },
  onEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, event: AgentEvent): void => listener(event)
    ipcRenderer.on(IPC.event, handler)
    return () => {
      ipcRenderer.removeListener(IPC.event, handler)
    }
  }
}

contextBridge.exposeInMainWorld('clippy', api)

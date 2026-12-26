// Small JSON settings file in the app's user-data folder, plus the API key.
// The key is kept encrypted with Electron safeStorage (backed by the macOS
// keychain) and only ever decrypted in the main process.

import { parseWebSettings, type WebSettings } from '@shared/web'
import { parseComputerSettings, type ComputerSettings } from '@shared/computerUse'
import { parseVoiceSettings, type VoiceSettings } from '@shared/voice'
import { parseMailSettings, type MailSettings } from '@shared/mail'
import { parseProactiveSettings, type ProactiveSettings } from '@shared/proactive'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, safeStorage } from 'electron'
import { DEFAULT_CAPTURE_SHORTCUT, isValidAccelerator } from '@shared/accelerator'
import type { ApprovalMode, KeySource, NetworkMode, ShellSettings, ThemeSetting } from '@shared/types'

interface Settings {
  /** Web tools (Stage 24). */
  web?: unknown
  /** Computer use (Stage 25). */
  computer?: unknown
  /** Voice (Stage 26). */
  voice?: unknown
  /** Email and calendars (Stage 32): the access level. The sign-in is kept elsewhere, encrypted. */
  mail?: unknown
  /** Proactive help (Stage 33): the daily limit and quiet hours. */
  proactive?: unknown
  /** The summon shortcut (Stage 29). */
  summonShortcut?: string
  /** The last version whose release notes were shown (Stage 30). */
  lastSeenVersion?: string
  /** The Today page's layout (Stage 23). */
  todayLayout?: unknown
  workingFolder?: string
  apiKeyEncrypted?: string
  approvalMode?: ApprovalMode
  shell?: Partial<ShellSettings>
  /** Ids of the skills that are switched on. */
  enabledSkills?: string[]
  /** The global capture shortcut ("" = off). */
  captureShortcut?: string
  theme?: ThemeSetting
  notifications?: boolean
  /** Round 6 (UI): the see-through sidebar (macOS vibrancy). Off unless turned on. */
  vibrancy?: boolean
  windowBounds?: WindowBounds
  /** First-run setup has been finished (or wasn't needed). */
  onboarded?: boolean
  /** The team shown in the Team panel. */
  currentTeamId?: string | null
  /** Dec 2026: a Supabase project chosen in Settings instead of the built-in one. Its key is the publishable (public) one. */
  backendOverride?: { url: string; key: string }
  /** Which folder on this Mac each team project is linked to. */
  projectFolders?: Record<string, string>
  /** The SHA-256 of each installed team skill ("<team id>/<skill id>"), to know when to download again. */
  teamSkillShas?: Record<string, string>
}

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

const APPROVAL_MODES: readonly ApprovalMode[] = ['writes', 'all', 'off']

export function isApprovalMode(v: unknown): v is ApprovalMode {
  return typeof v === 'string' && (APPROVAL_MODES as readonly string[]).includes(v)
}

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function read(): Settings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), 'utf8')) as unknown
    return raw && typeof raw === 'object' ? (raw as Settings) : {}
  } catch {
    return {}
  }
}

function write(next: Settings): void {
  const file = settingsPath()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 })
  renameSync(tmp, file)
}

/** The saved working folder, if it still exists and is a directory. */
export function getWorkingFolder(): string | null {
  const folder = read().workingFolder
  if (!folder) return null
  try {
    return existsSync(folder) && statSync(folder).isDirectory() ? folder : null
  } catch {
    return null
  }
}

export function setWorkingFolder(folder: string): void {
  write({ ...read(), workingFolder: folder })
}

/** Which tool calls wait for approval. Defaults to file writes. */
export function getApprovalMode(): ApprovalMode {
  const mode = read().approvalMode
  return isApprovalMode(mode) ? mode : 'writes'
}

export function setApprovalMode(mode: ApprovalMode): void {
  write({ ...read(), approvalMode: mode })
}

export function isNetworkMode(v: unknown): v is NetworkMode {
  return v === 'off' || v === 'ask'
}

/** Shell commands are on (sandboxed) by default, with no network access. */
export function getShellSettings(): ShellSettings {
  const saved = read().shell ?? {}
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : true,
    network: isNetworkMode(saved.network) ? saved.network : 'off'
  }
}

export function setShellSettings(next: Partial<ShellSettings>): ShellSettings {
  const shell = { ...getShellSettings(), ...next }
  write({ ...read(), shell })
  return shell
}

export function getEnabledSkills(): string[] {
  const ids = read().enabledSkills
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
}

export function setEnabledSkills(ids: string[]): void {
  write({ ...read(), enabledSkills: [...new Set(ids)] })
}

export function getCaptureShortcut(): string {
  const s = read().captureShortcut
  return isValidAccelerator(s) ? s : DEFAULT_CAPTURE_SHORTCUT
}

export function setCaptureShortcut(accelerator: string): void {
  write({ ...read(), captureShortcut: accelerator })
}

export function isThemeSetting(v: unknown): v is ThemeSetting {
  return v === 'system' || v === 'light' || v === 'dark'
}

export function getTheme(): ThemeSetting {
  const t = read().theme
  return isThemeSetting(t) ? t : 'system'
}

export function setTheme(theme: ThemeSetting): void {
  write({ ...read(), theme })
}

/** Notifications are on unless turned off. */
export function getNotificationsEnabled(): boolean {
  return read().notifications !== false
}

export function setNotificationsEnabled(on: boolean): void {
  write({ ...read(), notifications: on })
}

/** The see-through sidebar (macOS vibrancy): off unless turned on in Settings. */
export function getVibrancy(): boolean {
  return read().vibrancy === true
}

export function setVibrancy(on: boolean): void {
  write({ ...read(), vibrancy: on })
}

export function getWindowBounds(): WindowBounds | null {
  const b = read().windowBounds
  const ok =
    b && [b.x, b.y, b.width, b.height].every((n) => typeof n === 'number' && Number.isFinite(n)) && typeof b.maximized === 'boolean'
  return ok ? b : null
}

export function setWindowBounds(bounds: WindowBounds): void {
  write({ ...read(), windowBounds: bounds })
}

export function isOnboarded(): boolean {
  return read().onboarded === true
}

export function setOnboarded(): void {
  write({ ...read(), onboarded: true })
}

/** The Supabase project chosen in Settings, or null for the built-in one. */
export function getBackendOverride(): { url: string; key: string } | null {
  const o = read().backendOverride
  return o && typeof o.url === 'string' && typeof o.key === 'string' ? { url: o.url, key: o.key } : null
}

export function setBackendOverride(o: { url: string; key: string } | null): void {
  const { backendOverride: _drop, ...rest } = read()
  write(o ? { ...rest, backendOverride: o } : rest)
}

export function getCurrentTeamId(): string | null {
  const t = read().currentTeamId
  return typeof t === 'string' ? t : null
}

export function setCurrentTeamId(teamId: string | null): void {
  write({ ...read(), currentTeamId: teamId })
}

export function getProjectFolders(): Record<string, string> {
  const f = read().projectFolders
  if (!f || typeof f !== 'object') return {}
  return Object.fromEntries(Object.entries(f).filter(([k, v]) => typeof k === 'string' && typeof v === 'string'))
}

export function setProjectFolder(projectId: string, folder: string | null): void {
  const folders = getProjectFolders()
  if (folder) folders[projectId] = folder
  else delete folders[projectId]
  write({ ...read(), projectFolders: folders })
}

export function getLastSeenVersion(): string | null {
  const v = read().lastSeenVersion
  return typeof v === 'string' ? v : null
}

export function setLastSeenVersion(version: string): void {
  write({ ...read(), lastSeenVersion: version })
}

export function getSummonShortcut(): string {
  const s = read().summonShortcut
  return typeof s === 'string' ? s : ''
}

export function setSummonShortcut(accelerator: string): void {
  write({ ...read(), summonShortcut: accelerator })
}

export function getVoiceSettings(): VoiceSettings {
  return parseVoiceSettings(read().voice)
}

export function setVoiceSettings(next: Partial<VoiceSettings>): VoiceSettings {
  const voice = parseVoiceSettings({ ...getVoiceSettings(), ...next })
  write({ ...read(), voice })
  return voice
}

export function getComputerSettings(): ComputerSettings {
  return parseComputerSettings(read().computer)
}

export function setComputerSettings(next: Partial<ComputerSettings>): ComputerSettings {
  const computer = parseComputerSettings({ ...getComputerSettings(), ...next })
  write({ ...read(), computer })
  return computer
}

export function getMailSettings(): MailSettings {
  return parseMailSettings(read().mail)
}

export function setMailSettings(next: Partial<MailSettings>): MailSettings {
  const mail = parseMailSettings({ ...getMailSettings(), ...next })
  write({ ...read(), mail })
  return mail
}

export function getProactiveSettings(): ProactiveSettings {
  return parseProactiveSettings(read().proactive)
}

export function setProactiveSettings(next: Partial<ProactiveSettings>): ProactiveSettings {
  const proactive = parseProactiveSettings({ ...getProactiveSettings(), ...next })
  write({ ...read(), proactive })
  return proactive
}

export function getWebSettings(): WebSettings {
  return parseWebSettings(read().web)
}

export function setWebSettings(next: Partial<WebSettings>): WebSettings {
  const web = parseWebSettings({ ...getWebSettings(), ...next })
  write({ ...read(), web })
  return web
}

/** Stage 45: Data Studio's read-only data tools in chats (off by default). */
export function getDataTools(): boolean {
  return (read() as { dataTools?: unknown }).dataTools === true
}

export function setDataTools(on: boolean): boolean {
  write({ ...read(), dataTools: on } as ReturnType<typeof read>)
  return on
}

/** The Today page's layout (Stage 23): widget order and widths. */
export function getTodayLayout(): unknown {
  return read().todayLayout ?? []
}

export function setTodayLayout(layout: unknown): void {
  write({ ...read(), todayLayout: layout })
}

export function getTeamSkillShas(): Record<string, string> {
  const s = read().teamSkillShas
  return s && typeof s === 'object' ? { ...s } : {}
}

export function setTeamSkillShas(shas: Record<string, string>): void {
  write({ ...read(), teamSkillShas: shas })
}

export function canStoreKey(): boolean {
  return safeStorage.isEncryptionAvailable()
}

export function getApiKey(): { key: string | null; source: KeySource } {
  const fromEnv = process.env.ANTHROPIC_API_KEY?.trim()
  if (fromEnv) return { key: fromEnv, source: 'env' }
  const enc = read().apiKeyEncrypted
  if (enc && canStoreKey()) {
    try {
      return { key: safeStorage.decryptString(Buffer.from(enc, 'base64')), source: 'stored' }
    } catch {
      return { key: null, source: null }
    }
  }
  return { key: null, source: null }
}

export function storeApiKey(key: string): void {
  const trimmed = key.trim()
  if (!/^sk-ant-[A-Za-z0-9_-]{10,}$/.test(trimmed)) {
    throw new Error('That doesn\'t look like an Anthropic API key (it should start with "sk-ant-").')
  }
  if (!canStoreKey()) throw new Error('Secure storage isn\'t available on this system, so the key can\'t be saved.')
  const enc = safeStorage.encryptString(trimmed).toString('base64')
  write({ ...read(), apiKeyEncrypted: enc })
}

export function clearStoredApiKey(): void {
  const { apiKeyEncrypted: _drop, ...rest } = read()
  write(rest)
}

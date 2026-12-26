// Slash commands in the message box (Stage 20). Kept free of the DOM so they
// can be unit-tested. Each command either sends an ordinary, visible message
// or does something in the app; nothing is sent to the agent hidden.

import { memoryRequest } from './memoryRequest'

export interface SlashCommandHelp {
  name: string
  /** What goes after the name, e.g. "<message>". */
  args: string
  description: string
}

export const SLASH_COMMANDS: readonly SlashCommandHelp[] = [
  { name: 'plan', args: '<task>', description: 'Plan mode for this message: the agent proposes a plan and changes nothing until you approve it.' },
  { name: 'safe', args: '<question>', description: 'Safe mode for this message: the agent can read and search, but not change anything.' },
  { name: 'remember', args: '<note>', description: 'Ask the agent to add something to its memory (you approve the change).' },
  { name: 'skill', args: '<name> <message>', description: 'Ask the agent to use one of your skills that is on.' },
  { name: 'task', args: '[what to do]', description: 'Make a scheduled task from this request, or from this chat.' },
  { name: 'share', args: '', description: 'Share this chat with your team.' },
  { name: 'new', args: '[message]', description: 'Start a new chat (and send the message, if you give one).' },
  { name: 'run', args: '<workflow> [input]', description: 'Run a workflow in a new chat (made in Agent Studio).' }
]

/** What a slash command does. */
export type SlashAction =
  /** Send this message, optionally in plan or safe mode just for it. */
  | { kind: 'send'; text: string; plan?: boolean; safe?: boolean }
  | { kind: 'task'; prompt: string }
  | { kind: 'share' }
  | { kind: 'new'; text: string }
  /** Run a workflow named at the start of `text` (Stage 35). */
  | { kind: 'run'; text: string }
  /** Not a usable command: say why, and keep the text in the box. */
  | { kind: 'problem'; message: string }

/** A skill the user can name: its id and display name. */
export interface NamedSkill {
  id: string
  name: string
}

/** The skill `word` names (by id or name, ignoring case and spaces/dashes). */
export function findSkill(skills: readonly NamedSkill[], word: string): NamedSkill | undefined {
  const norm = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '')
  const w = norm(word)
  return skills.find((s) => norm(s.id) === w) ?? skills.find((s) => norm(s.name) === w)
}

/**
 * What the message box text does, or null if it isn't a slash command (so
 * it's sent as it is). A message starting with "//" is sent as it is,
 * without the first slash.
 */
export function parseSlash(input: string, skills: readonly NamedSkill[]): SlashAction | null {
  const text = input.trim()
  if (!text.startsWith('/')) return null
  if (text.startsWith('//')) return { kind: 'send', text: text.slice(1) }
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text)
  if (!m) return null
  const name = m[1]!.toLowerCase()
  const rest = (m[2] ?? '').trim()
  switch (name) {
    case 'plan':
      return rest ? { kind: 'send', text: rest, plan: true } : { kind: 'problem', message: 'Type the task after /plan.' }
    case 'safe':
      return rest ? { kind: 'send', text: rest, safe: true } : { kind: 'problem', message: 'Type your question after /safe.' }
    case 'remember':
      return { kind: 'send', text: memoryRequest(rest) }
    case 'skill': {
      const [word = '', ...more] = rest.split(/\s+/)
      if (!word) return { kind: 'problem', message: skills.length ? `Name a skill: ${skills.map((s) => s.name).join(', ')}.` : 'No skills are on. Turn one on in Skills.' }
      const skill = findSkill(skills, word)
      if (!skill) {
        return {
          kind: 'problem',
          message: skills.length
            ? `No skill called “${word}” is on. Skills that are on: ${skills.map((s) => s.name).join(', ')}.`
            : 'No skills are on. Turn one on in Skills.'
        }
      }
      const message = more.join(' ').trim()
      return { kind: 'send', text: message ? `Use the “${skill.name}” skill: ${message}` : `Use the “${skill.name}” skill.` }
    }
    case 'task':
      return { kind: 'task', prompt: rest }
    case 'share':
      return { kind: 'share' }
    case 'new':
      return { kind: 'new', text: rest }
    case 'run':
      return rest ? { kind: 'run', text: rest } : { kind: 'problem', message: 'Name the workflow after /run.' }
    default:
      return { kind: 'problem', message: `There's no /${name} command. Type / to see the commands, or start with // to send a message that begins with /.` }
  }
}

/** Commands to suggest while the user is typing the command's name (text is "/" plus letters). */
export function suggestCommands(input: string): SlashCommandHelp[] {
  const m = /^\/([a-z]*)$/i.exec(input)
  if (!m) return []
  const typed = m[1]!.toLowerCase()
  return SLASH_COMMANDS.filter((c) => c.name.startsWith(typed))
}

/** Skills to suggest while typing "/skill <name>". */
export function suggestSkills(input: string, skills: readonly NamedSkill[]): NamedSkill[] {
  const m = /^\/skill\s+(\S*)$/i.exec(input)
  if (!m) return []
  const typed = m[1]!.toLowerCase()
  return skills.filter((s) => s.id.toLowerCase().startsWith(typed) || s.name.toLowerCase().startsWith(typed))
}

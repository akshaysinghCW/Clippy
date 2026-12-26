// One icon per kind of step the agent takes (Round 4), shared by the chat and
// the approval cards. Thin line icons, like SF Symbols.

import {
  Bot,
  ClipboardList,
  FilePen,
  FilePlus,
  FileText,
  FolderSearch,
  Globe,
  ListChecks,
  Mail,
  MousePointerClick,
  Plug,
  Search,
  Sparkles,
  Terminal,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import { computerAction } from '@shared/computerUse'
import { emailTool } from '@shared/mail'

export function toolIcon(name: string): LucideIcon {
  if (computerAction(name)) return MousePointerClick
  if (emailTool(name)) return Mail
  switch (name) {
    case 'Read':
      return FileText
    case 'Write':
      return FilePlus
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return FilePen
    case 'Bash':
    case 'BashOutput':
    case 'KillShell':
      return Terminal
    case 'Grep':
      return Search
    case 'Glob':
    case 'LS':
      return FolderSearch
    case 'WebSearch':
    case 'WebFetch':
      return Globe
    case 'ExitPlanMode':
      return ClipboardList
    case 'Skill':
      return Sparkles
    case 'Agent':
      return Bot
  }
  if (name.startsWith('Task') || name === 'TodoWrite') return ListChecks
  if (name.startsWith('mcp__')) return Plug
  return Wrench
}

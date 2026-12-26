// Importing memory from another assistant (Stage 30): a prompt to paste
// there, and the answer turned into a section of the memory file, with lines
// that look private flagged so they can be removed first. Kept free of the
// DOM so it can be unit-tested.

export const IMPORT_SOURCES = ['ChatGPT', 'Claude.ai', 'Gemini', 'Copilot', 'Another assistant'] as const

/** What to paste into the other assistant. */
export const IMPORT_PROMPT = [
  'I’m moving to another AI assistant and want it to know me as well as you do.',
  'Please list what you know or remember about me from our conversations and your memory: my name and role, where and how I work, my projects, the tools I use, and my preferences for how answers are written (tone, length, language, format).',
  'Write it as short bullet points under a few headings. Only include things I’d be happy to share.',
  'Leave out passwords, account or card numbers, ID numbers, keys and anything else secret, and anything about other people I wouldn’t want shared.'
].join('\n\n')

/** Longest answer that can be imported. */
export const MAX_IMPORT_CHARS = 20_000

/** The pasted answer as a memory section: tidied, under a heading saying where it came from. */
export function importedSection(answer: string, source: string, date: Date): string {
  const text = answer
    .replace(/\r\n?/g, '\n')
    // Stray HTML from a copied web page.
    .replace(/<\/?[a-z][^>]*>/gi, '')
    // Bullets as "-", and no runs of blank lines.
    .replace(/^\s*[•●▪◦*]\s+/gm, '- ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_IMPORT_CHARS)
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  // Headings inside the answer go one level down, under this section's heading.
  const body = text.replace(/^(#{1,5})\s/gm, '#$1 ')
  return `## Imported from ${source.trim() || 'another assistant'} (${day})\n\n${body}`
}

/** The memory with an imported section added at the end. */
export function withImport(memory: string, section: string): string {
  const base = memory.replace(/\s+$/, '')
  return base ? `${base}\n\n${section}\n` : `${section}\n`
}

/** A line that looks private, and why. */
export interface FlaggedLine {
  line: number
  text: string
  reason: string
}

function luhn(digits: string): boolean {
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i])
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}

const CHECKS: { reason: string; test: (line: string) => boolean }[] = [
  { reason: 'an email address', test: (l) => /[\w.+-]+@[\w-]+\.[\w.-]+/.test(l) },
  {
    reason: 'what looks like a card number',
    test: (l) => [...l.matchAll(/\b(?:\d[ -]?){13,19}\b/g)].some((m) => luhn(m[0].replace(/\D/g, '')))
  },
  { reason: 'a phone number', test: (l) => /(?:\+\d[\d\s().-]{8,}\d|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b|\b0\d{2,4}[\s.-]?\d{3}[\s.-]?\d{3,4}\b)/.test(l) },
  {
    reason: 'what looks like a key or token',
    test: (l) => /\b(?:sk|pk|rk|ghp|gho|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{12,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|\b[A-Fa-f0-9]{32,}\b|\b[A-Za-z0-9+/_-]{40,}\b/.test(l)
  },
  { reason: 'a password', test: (l) => /\b(password|passcode|passphrase|pin code|pwd)\b\s*[:=]/i.test(l) },
  { reason: 'an ID number', test: (l) => /\b\d{3}-\d{2}-\d{4}\b|\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b|\b(ssn|social security|passport|national insurance|iban|account number|sort code|routing number)\b/i.test(l) }
]

/** Lines that look private (contact details, numbers, keys, passwords). A prompt to check, not a guarantee. */
export function flagPrivate(text: string): FlaggedLine[] {
  const out: FlaggedLine[] = []
  text.split('\n').forEach((t, i) => {
    const hit = CHECKS.find((c) => c.test(t))
    if (hit) out.push({ line: i, text: t, reason: hit.reason })
  })
  return out
}

/** The text without these lines. */
export function withoutLines(text: string, lines: number[]): string {
  const drop = new Set(lines)
  return text
    .split('\n')
    .filter((_, i) => !drop.has(i))
    .join('\n')
}

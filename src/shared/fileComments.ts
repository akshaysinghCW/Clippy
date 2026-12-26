// Comments on parts of a file, sent to the agent as one message (Stage 28).
// Kept free of the DOM so it can be unit-tested.

export interface FileComment {
  /** The text the comment is about, as selected. */
  quote: string
  note: string
}

const MAX_QUOTE = 160

/** One message for the agent: each comment with the text it's about. */
export function commentsMessage(path: string, comments: FileComment[]): string {
  const quote = (q: string): string => {
    const one = q.replace(/\s+/g, ' ').trim()
    return one.length > MAX_QUOTE ? `${one.slice(0, MAX_QUOTE)}…` : one
  }
  return [
    `I have ${comments.length === 1 ? 'a comment' : `${comments.length} comments`} on ${path}:`,
    ...comments.map((c, i) => `${i + 1}. Near “${quote(c.quote)}”: ${c.note.trim()}`),
    '',
    comments.length === 1 ? 'Please address it in the file.' : 'Please address each of them in the file.'
  ].join('\n')
}

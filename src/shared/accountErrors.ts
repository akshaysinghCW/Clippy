/**
 * Problems with the Anthropic account itself (not the task): the key was turned
 * down, or the account can't pay. The agent reports these on an assistant
 * message (its `error` field); the chat shows one of these lines instead of the
 * CLI's own wording ("Invalid API key · Fix external API key").
 */
export const KEY_REJECTED =
  'Your Anthropic API key was rejected. It may have expired or been deleted. Make a new key in the Claude Console, then paste it in Settings.'

export const BILLING_PROBLEM =
  'Your Anthropic account can\u2019t pay for this (for example, it has no credit left). Check Billing in the Claude Console, then send your message again.'

/** The line to show for an account problem the agent reported, or null for anything else. */
export function accountProblem(error: unknown): string | null {
  if (error === 'authentication_failed') return KEY_REJECTED
  if (error === 'billing_error') return BILLING_PROBLEM
  return null
}

/** Whether a turn's error line is the rejected key (so the chat offers Change key). */
export function isKeyRejected(message: string): boolean {
  return message === KEY_REJECTED
}

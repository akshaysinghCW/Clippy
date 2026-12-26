export function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  // Electron prefixes errors thrown in main-process handlers.
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

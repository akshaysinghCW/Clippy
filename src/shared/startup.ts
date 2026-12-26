// What can stop the app starting properly, and how to fix it (Stage 31).
// Shared by the startup checks and the configuration-error screen.

export type StartupProblem =
  | { kind: 'data-folder'; path: string; message: string }
  | { kind: 'database'; path: string; message: string }
  | { kind: 'supabase-secret' }
  | { kind: 'supabase-invalid'; message: string }

/** The screen's words for a problem: a title, what it means, and what to do. */
export function explainProblem(p: StartupProblem): { title: string; detail: string; fix: string[] } {
  switch (p.kind) {
    case 'data-folder':
      return {
        title: 'Clippy can’t save its data',
        detail: `Its data folder can’t be written to: ${p.path} (${p.message}).`,
        fix: [
          'Check that your Mac’s disk isn’t full.',
          'In Finder, select the folder, choose File → Get Info, and under Sharing & Permissions make sure you can Read & Write.',
          'Then press Try Again.'
        ]
      }
    case 'database':
      return {
        title: 'Clippy’s chat database is damaged',
        detail: `The file ${p.path} didn’t pass SQLite’s check: ${p.message}`,
        fix: [
          'Restore the most recent backup below. Chats from after that backup are lost; everything else (settings, memory, skills, your key) is kept.',
          'The damaged file is kept beside it, renamed, in case you need it.'
        ]
      }
    case 'supabase-secret':
      return {
        title: 'This build contains a secret Supabase key',
        detail:
          'The Supabase key in the build is a secret (service-role) key, which would let anyone with the app bypass your database’s security rules. Clippy never uses one.',
        fix: [
          'In the project’s .env, set MAIN_VITE_SUPABASE_ANON_KEY to the publishable key (sb_publishable_…) from Supabase → Project Settings → API keys, and rebuild.',
          'If this build was shared, rotate the secret key in Supabase now.',
          'You can continue without accounts and teams in the meantime.'
        ]
      }
    case 'supabase-invalid':
      return {
        title: 'The build’s Supabase settings don’t work',
        detail: p.message,
        fix: [
          'Check MAIN_VITE_SUPABASE_URL (https://…supabase.co) and MAIN_VITE_SUPABASE_ANON_KEY (the publishable key) in the project’s .env, then rebuild. See docs/SUPABASE.md.',
          'You can continue without accounts and teams in the meantime.'
        ]
      }
  }
}

/** Whether the app can still start without fixing these (Supabase problems only turn accounts off). */
export function canContinue(problems: StartupProblem[]): boolean {
  return problems.every((p) => p.kind === 'supabase-secret' || p.kind === 'supabase-invalid')
}

/** For testing the screen in development: CLIPPY_SIMULATE_PROBLEM=data-folder|database|supabase-secret|supabase-invalid. */
export const SIMULATE_ENV = 'CLIPPY_SIMULATE_PROBLEM'

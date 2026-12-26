// Build-time settings electron-vite reads from .env (see .env.example and docs/SUPABASE.md).
interface ImportMetaEnv {
  readonly MAIN_VITE_SUPABASE_URL?: string
  readonly MAIN_VITE_SUPABASE_ANON_KEY?: string
  /** Stage 32: the app registrations for email and calendars (see docs/EMAIL-CALENDAR.md). */
  readonly MAIN_VITE_GOOGLE_CLIENT_ID?: string
  readonly MAIN_VITE_GOOGLE_CLIENT_SECRET?: string
  readonly MAIN_VITE_MICROSOFT_CLIENT_ID?: string
  readonly MAIN_VITE_MICROSOFT_TENANT?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

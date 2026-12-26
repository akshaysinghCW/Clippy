/// <reference types="vite/client" />

import type { ClippyApi } from '@shared/types'

declare global {
  interface Window {
    clippy: ClippyApi
  }
}

export {}

import type { FloatNotesApi } from '../shared/types'

declare global {
  interface Window {
    floatNotes: FloatNotesApi
  }
}

export {}

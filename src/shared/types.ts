/**
 * Types shared across main / preload / both renderers.
 */
export interface VerseResult {
  bookIndex: number
  bookName: string
  chapter: number
  verse: number
  endVerse?: number
  text: string
  translationCode: string
  translationName: string
}

export interface TranslationInfo {
  code: string
  name: string
}

export interface DisplayInfo {
  id: number
  label: string
  bounds: { x: number; y: number; width: number; height: number }
  isPrimary: boolean
}

export interface ProjectorState {
  visible: boolean // false = black screen
  verse: VerseResult | null
}

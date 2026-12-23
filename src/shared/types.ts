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
  selected?: boolean // true = this row is the exact verse/range the search matched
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
  fontScale: number // 1 = 100%, adjusted via -5/+5 buttons (0.5 - 2.0)
  theme: 'dark' | 'light'
}

export interface PhraseResult extends VerseResult {
  score: number // 0-100, local token-overlap match percentage (no cloud AI)
}

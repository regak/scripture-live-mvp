import { ipcMain, BrowserWindow } from 'electron'
import { join } from 'path'
import { app } from 'electron'
import { BibleStore, VerseRef } from './bible/store'
import { PatternEngine } from './bible/pattern-engine'
import { ContextCarry } from './bible/context-carry'
import { createProjectorWindow, listDisplays } from './windows'
import { loadSettings, saveSettings, settingsStatus } from './settings'
import { GeminiLiveClient, type SttStatus } from './stt/gemini-live-client'
import type { ProjectorState, VerseResult } from '../shared/types'

// Resources are copied next to the app at build time (electron-builder
// "extraResources" / dev reads straight from the repo's resources/ dir).
const resourcesDir = app.isPackaged
  ? join(process.resourcesPath, 'bible-data')
  : join(__dirname, '..', '..', 'resources')

const store = new BibleStore(resourcesDir)
const engine = new PatternEngine(store.books)
const contextCarry = new ContextCarry()

let projectorWindow: BrowserWindow | null = null
let activeTranslation = 'kjv'
const state: ProjectorState = { visible: true, verse: null, fontScale: 1, theme: 'dark' }
let sttClient: GeminiLiveClient | null = null

function toVerseResult(ref: VerseRef, translationCode: string): VerseResult | null {
  const text = store.getVerseText(translationCode, ref)
  if (text === null) return null
  const translation = store.availableTranslations().find((t) => t.code === translationCode)
  return {
    bookIndex: ref.bookIndex,
    bookName: ref.bookName,
    chapter: ref.chapter,
    verse: ref.verse,
    endVerse: ref.endVerse,
    text,
    translationCode,
    translationName: translation?.name ?? translationCode
  }
}

/** Shared by the manual transcript test box and the live-STT final-segment feed. */
function detectReferences(text: string, translationCode: string): VerseResult[] {
  const matches = engine.detect(text, contextCarry.get())
  const results = matches
    .map((m) =>
      toVerseResult(
        { bookIndex: m.bookIndex, bookName: m.bookName, chapter: m.chapter, verse: m.verse, endVerse: m.endVerse },
        translationCode
      )
    )
    .filter((r): r is VerseResult => r !== null)
  if (matches[0]) contextCarry.set(matches[0].bookIndex, matches[0].chapter)
  return results
}

function broadcastState(): void {
  projectorWindow?.webContents.send('projector:state', state)
  BrowserWindow.getAllWindows().forEach((w) => {
    if (w !== projectorWindow) w.webContents.send('operator:projector-state', state)
  })
}

/** Send an event to every operator window (i.e. every window that isn't the projector). */
function broadcastToOperators(channel: string, payload: unknown): void {
  BrowserWindow.getAllWindows().forEach((w) => {
    if (w !== projectorWindow) w.webContents.send(channel, payload)
  })
}

/** One single-verse step, wrapping across chapter AND book boundaries. Pure, no side effects. */
function stepOnce(
  bookIndex: number,
  chapter: number,
  verse: number,
  direction: 'next' | 'prev',
  translationCode: string
): { bookIndex: number; chapter: number; verse: number } {
  const delta = direction === 'next' ? 1 : -1
  let newVerse = verse + delta
  let newChapter = chapter
  let newBookIndex = bookIndex
  const maxVerse = store.verseCount(translationCode, bookIndex, chapter)

  if (newVerse < 1) {
    newChapter = chapter - 1
    if (newChapter < 1) {
      // Crossed below chapter 1 -- move into the previous book's last chapter
      // (clamp at the very first book/chapter if there is no previous book).
      newBookIndex = Math.max(0, bookIndex - 1)
      newChapter = newBookIndex === bookIndex ? 1 : store.chapterCount(newBookIndex)
    }
    newVerse = store.verseCount(translationCode, newBookIndex, newChapter) || 1
  } else if (newVerse > maxVerse) {
    const maxChapter = store.chapterCount(bookIndex)
    newChapter = chapter + 1
    if (newChapter > maxChapter) {
      // Crossed past the last chapter -- move into the next book's chapter 1
      // (clamp at the very last book/chapter if there is no next book).
      newBookIndex = Math.min(store.books.length - 1, bookIndex + 1)
      newChapter = newBookIndex === bookIndex ? maxChapter : 1
    }
    newVerse = 1
  }
  return { bookIndex: newBookIndex, chapter: newChapter, verse: newVerse }
}

export function registerIpcHandlers(): void {
  ipcMain.handle('bible:listTranslations', () => store.availableTranslations())

  ipcMain.handle('bible:listBooks', () =>
    store.books.map((b) => ({ index: b.index, name: b.name, chapterCount: b.chapterCount }))
  )

  // Reference search: "John 3:16", "Psalm 23", "1 Cor 13:4-7" -- reuses the
  // same pattern engine as live detection, since the grammar is identical.
  // Returns the WHOLE matched chapter (for autocomplete-style browsing),
  // with the exact verse/range the user typed flagged via `selected`.
  ipcMain.handle('bible:searchReference', (_e, query: string, translationCode: string) => {
    const matches = engine.detect(query, contextCarry.get())
    if (matches.length === 0) return []
    const m = matches[0]
    const translation = store.availableTranslations().find((t) => t.code === translationCode)
    const chapterVerses = store.getChapterVerses(translationCode, m.bookIndex, m.chapter)
    const selStart = m.verse
    const selEnd = m.endVerse ?? m.verse
    return chapterVerses.map((cv) => ({
      bookIndex: m.bookIndex,
      bookName: m.bookName,
      chapter: m.chapter,
      verse: cv.verse,
      text: `${cv.verse} ${cv.text}`,
      translationCode,
      translationName: translation?.name ?? translationCode,
      selected: cv.verse >= selStart && cv.verse <= selEnd
    }))
  })

  // Live-detection entry point (also used by the live-STT final-segment feed).
  ipcMain.handle('bible:detectFromTranscript', (_e, text: string, translationCode: string) =>
    detectReferences(text, translationCode)
  )

  ipcMain.handle('bible:resetContextCarry', () => {
    contextCarry.reset()
  })

  // Local fuzzy "paraphrase" search (token-overlap scoring, no cloud AI).
  ipcMain.handle('bible:searchPhrase', (_e, query: string, translationCode: string) => {
    const translation = store.availableTranslations().find((t) => t.code === translationCode)
    return store.searchPhrase(translationCode, query, 12).map((r) => ({
      ...r,
      translationCode,
      translationName: translation?.name ?? translationCode
    }))
  })

  ipcMain.handle('projector:listDisplays', () => listDisplays())

  ipcMain.handle('projector:open', (_e, displayId?: number) => {
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.focus()
      return
    }
    projectorWindow = createProjectorWindow(displayId)
    projectorWindow.on('closed', () => {
      projectorWindow = null
    })
    projectorWindow.webContents.once('did-finish-load', () => broadcastState())
  })

  ipcMain.handle('projector:close', () => {
    projectorWindow?.close()
    projectorWindow = null
  })

  ipcMain.handle('projector:display', (_e, ref: VerseRef, translationCode: string) => {
    activeTranslation = translationCode
    const result = toVerseResult(ref, translationCode)
    state.verse = result
    state.visible = true
    broadcastState()
    return result
  })

  ipcMain.handle('projector:toggleBlack', () => {
    state.visible = !state.visible
    broadcastState()
    return state.visible
  })

  ipcMain.handle('projector:setTranslation', (_e, translationCode: string) => {
    activeTranslation = translationCode
    if (state.verse) {
      const result = toVerseResult(
        {
          bookIndex: state.verse.bookIndex,
          bookName: state.verse.bookName,
          chapter: state.verse.chapter,
          verse: state.verse.verse,
          endVerse: state.verse.endVerse
        },
        translationCode
      )
      state.verse = result
      broadcastState()
    }
    return activeTranslation
  })

  ipcMain.handle('projector:navigate', (_e, direction: 'next' | 'prev', steps = 1) => {
    if (!state.verse) return null
    let bookIndex = state.verse.bookIndex
    let chapter = state.verse.chapter
    let verse = state.verse.verse
    const count = Math.max(1, Math.min(50, Math.floor(steps)))
    for (let i = 0; i < count; i++) {
      const next = stepOnce(bookIndex, chapter, verse, direction, activeTranslation)
      bookIndex = next.bookIndex
      chapter = next.chapter
      verse = next.verse
    }
    const bookName = store.books[bookIndex]?.name ?? state.verse.bookName
    const result = toVerseResult({ bookIndex, bookName, chapter, verse }, activeTranslation)
    state.verse = result
    broadcastState()
    return result
  })

  ipcMain.handle('projector:getState', () => state)

  ipcMain.handle('projector:setFontScale', (_e, scale: number) => {
    state.fontScale = Math.min(2, Math.max(0.5, scale))
    broadcastState()
    return state.fontScale
  })

  ipcMain.handle('projector:setTheme', (_e, theme: 'dark' | 'light') => {
    state.theme = theme
    broadcastState()
    return state.theme
  })

  // --- Settings (STT API key etc). The raw key is never sent to the renderer. ---
  ipcMain.handle('settings:status', () => settingsStatus())

  ipcMain.handle('settings:setApiKey', (_e, apiKey: string) => {
    saveSettings({ geminiApiKey: apiKey })
    return settingsStatus()
  })

  ipcMain.handle('settings:setSttModel', (_e, sttModel: string) => {
    saveSettings({ sttModel })
    return settingsStatus()
  })

  // --- Live STT (Gemini Live, gemini-transcribe-live-1). Runs entirely in
  // main; the renderer only ever sends audio chunks and receives transcript
  // text + detected-candidate events, never the API key. ---
  ipcMain.handle('stt:start', () => {
    const settings = loadSettings()
    if (!settings.geminiApiKey) {
      broadcastToOperators('stt:error', 'No Gemini API key configured in Settings.')
      return { ok: false }
    }
    sttClient?.stop()
    sttClient = new GeminiLiveClient(settings.geminiApiKey, settings.sttModel)
    sttClient.on('status', (status: SttStatus) => broadcastToOperators('stt:status', status))
    sttClient.on('interim', (text: string) => broadcastToOperators('stt:interim', text))
    sttClient.on('error', (message: string) => broadcastToOperators('stt:error', message))
    sttClient.on('final', (text: string) => {
      broadcastToOperators('stt:final', text)
      const detected = detectReferences(text, activeTranslation)
      if (detected.length > 0) broadcastToOperators('stt:detected', detected)
    })
    sttClient.start()
    return { ok: true }
  })

  ipcMain.handle('stt:stop', () => {
    sttClient?.stop()
    sttClient = null
    broadcastToOperators('stt:status', 'closed' satisfies SttStatus)
  })

  ipcMain.handle('stt:audioChunk', (_e, base64Pcm: string, sampleRate: number) => {
    sttClient?.sendAudio(base64Pcm, sampleRate)
  })
}

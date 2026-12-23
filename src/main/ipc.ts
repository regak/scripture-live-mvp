import { ipcMain, BrowserWindow } from 'electron'
import { join } from 'path'
import { app } from 'electron'
import { BibleStore, VerseRef } from './bible/store'
import { PatternEngine } from './bible/pattern-engine'
import { ContextCarry } from './bible/context-carry'
import { createProjectorWindow, listDisplays } from './windows'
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
const state: ProjectorState = { visible: true, verse: null }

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

function broadcastState(): void {
  projectorWindow?.webContents.send('projector:state', state)
  BrowserWindow.getAllWindows().forEach((w) => {
    if (w !== projectorWindow) w.webContents.send('operator:projector-state', state)
  })
}

export function registerIpcHandlers(): void {
  ipcMain.handle('bible:listTranslations', () => store.availableTranslations())

  ipcMain.handle('bible:listBooks', () =>
    store.books.map((b) => ({ index: b.index, name: b.name, chapterCount: b.chapterCount }))
  )

  // Reference search: "John 3:16", "Psalm 23", "1 Cor 13:4-7" -- reuses the
  // same pattern engine as live detection, since the grammar is identical.
  ipcMain.handle('bible:searchReference', (_e, query: string, translationCode: string) => {
    const matches = engine.detect(query, contextCarry.get())
    return matches
      .map((m) =>
        toVerseResult(
          { bookIndex: m.bookIndex, bookName: m.bookName, chapter: m.chapter, verse: m.verse, endVerse: m.endVerse },
          translationCode
        )
      )
      .filter((r): r is VerseResult => r !== null)
  })

  // Live-detection entry point (Phase 2 will feed this from STT transcript
  // segments; for now the operator can paste/type a transcript line to test).
  ipcMain.handle('bible:detectFromTranscript', (_e, text: string, translationCode: string) => {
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
  })

  ipcMain.handle('bible:resetContextCarry', () => {
    contextCarry.reset()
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

  ipcMain.handle('projector:navigate', (_e, direction: 'next' | 'prev') => {
    if (!state.verse) return null
    const { bookIndex, chapter, verse } = state.verse
    const delta = direction === 'next' ? 1 : -1
    let newVerse = verse + delta
    let newChapter = chapter
    const maxVerse = store.verseCount(activeTranslation, bookIndex, chapter)
    if (newVerse < 1) {
      newChapter = Math.max(1, chapter - 1)
      newVerse = store.verseCount(activeTranslation, bookIndex, newChapter) || 1
    } else if (newVerse > maxVerse) {
      const maxChapter = store.chapterCount(bookIndex)
      newChapter = Math.min(maxChapter, chapter + 1)
      newVerse = 1
    }
    const result = toVerseResult(
      { bookIndex, bookName: state.verse.bookName, chapter: newChapter, verse: newVerse },
      activeTranslation
    )
    state.verse = result
    broadcastState()
    return result
  })

  ipcMain.handle('projector:getState', () => state)
}

import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { VerseRef } from '../main/bible/store'
import type { ProjectorState, PhraseResult } from '../shared/types'

const api = {
  listTranslations: () => ipcRenderer.invoke('bible:listTranslations'),
  listBooks: () => ipcRenderer.invoke('bible:listBooks'),
  searchReference: (query: string, translationCode: string) =>
    ipcRenderer.invoke('bible:searchReference', query, translationCode),
  searchPhrase: (query: string, translationCode: string): Promise<PhraseResult[]> =>
    ipcRenderer.invoke('bible:searchPhrase', query, translationCode),
  detectFromTranscript: (text: string, translationCode: string) =>
    ipcRenderer.invoke('bible:detectFromTranscript', text, translationCode),
  resetContextCarry: () => ipcRenderer.invoke('bible:resetContextCarry'),

  listDisplays: () => ipcRenderer.invoke('projector:listDisplays'),
  openProjector: (displayId?: number) => ipcRenderer.invoke('projector:open', displayId),
  closeProjector: () => ipcRenderer.invoke('projector:close'),
  displayVerse: (ref: VerseRef, translationCode: string) =>
    ipcRenderer.invoke('projector:display', ref, translationCode),
  toggleBlack: () => ipcRenderer.invoke('projector:toggleBlack'),
  setTranslation: (translationCode: string) =>
    ipcRenderer.invoke('projector:setTranslation', translationCode),
  navigate: (direction: 'next' | 'prev', steps?: number) =>
    ipcRenderer.invoke('projector:navigate', direction, steps),
  getProjectorState: () => ipcRenderer.invoke('projector:getState'),
  setFontScale: (scale: number) => ipcRenderer.invoke('projector:setFontScale', scale),
  setProjectorTheme: (theme: 'dark' | 'light') => ipcRenderer.invoke('projector:setTheme', theme),

  onProjectorState: (callback: (state: ProjectorState) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: ProjectorState): void => callback(state)
    ipcRenderer.on('projector:state', listener)
    return () => ipcRenderer.removeListener('projector:state', listener)
  },
  onOperatorProjectorState: (callback: (state: ProjectorState) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: ProjectorState): void => callback(state)
    ipcRenderer.on('operator:projector-state', listener)
    return () => ipcRenderer.removeListener('operator:projector-state', listener)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}

export type ScriptureLiveApi = typeof api

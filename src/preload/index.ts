import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { VerseRef } from '../main/bible/store'
import type { ProjectorState, PhraseResult, VerseResult } from '../shared/types'

export interface SettingsStatus {
  sttModel: string
  hasApiKey: boolean
}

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

  // Settings -- the raw API key is write-only from the renderer's POV; it
  // never comes back out, only a hasApiKey boolean status.
  getSettingsStatus: (): Promise<SettingsStatus> => ipcRenderer.invoke('settings:status'),
  setApiKey: (apiKey: string): Promise<SettingsStatus> => ipcRenderer.invoke('settings:setApiKey', apiKey),
  setSttModel: (model: string): Promise<SettingsStatus> => ipcRenderer.invoke('settings:setSttModel', model),

  // Live STT (Gemini Live). The renderer captures mic audio and streams
  // base64 PCM chunks in; it only ever receives transcript text + detected
  // verse candidates back, never the API key.
  sttStart: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('stt:start'),
  sttStop: () => ipcRenderer.invoke('stt:stop'),
  sttSendAudioChunk: (base64Pcm: string, sampleRate: number) =>
    ipcRenderer.invoke('stt:audioChunk', base64Pcm, sampleRate),
  onSttStatus: (callback: (status: string) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, status: string): void => callback(status)
    ipcRenderer.on('stt:status', listener)
    return () => ipcRenderer.removeListener('stt:status', listener)
  },
  onSttInterim: (callback: (text: string) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, text: string): void => callback(text)
    ipcRenderer.on('stt:interim', listener)
    return () => ipcRenderer.removeListener('stt:interim', listener)
  },
  onSttFinal: (callback: (text: string) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, text: string): void => callback(text)
    ipcRenderer.on('stt:final', listener)
    return () => ipcRenderer.removeListener('stt:final', listener)
  },
  onSttDetected: (callback: (results: VerseResult[]) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, results: VerseResult[]): void => callback(results)
    ipcRenderer.on('stt:detected', listener)
    return () => ipcRenderer.removeListener('stt:detected', listener)
  },
  onSttError: (callback: (message: string) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, message: string): void => callback(message)
    ipcRenderer.on('stt:error', listener)
    return () => ipcRenderer.removeListener('stt:error', listener)
  },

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

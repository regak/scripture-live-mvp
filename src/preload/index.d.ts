import { ElectronAPI } from '@electron-toolkit/preload'
import type { ScriptureLiveApi } from './index'

declare global {
  interface Window {
    electron: ElectronAPI
    api: ScriptureLiveApi
  }
}

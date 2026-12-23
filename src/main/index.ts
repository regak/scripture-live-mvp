import { app, BrowserWindow } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { createOperatorWindow } from './windows'
import { registerIpcHandlers } from './ipc'

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.scripturelive.mvp')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcHandlers()
  createOperatorWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createOperatorWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

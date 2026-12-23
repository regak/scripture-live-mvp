import { BrowserWindow, screen, shell } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'

export function createOperatorWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 760,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  win.on('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

export function createProjectorWindow(displayId?: number): BrowserWindow {
  const displays = screen.getAllDisplays()
  const primaryId = screen.getPrimaryDisplay().id
  const secondary = displays.find((d) => d.id !== primaryId)
  const target = displays.find((d) => d.id === displayId) ?? secondary ?? screen.getPrimaryDisplay()

  // On a single-monitor machine (common in dev), a fullscreen borderless
  // window on the only display would completely cover the operator window.
  // Fall back to a normal movable/resizable preview window instead, so the
  // operator stays usable. Real multi-monitor setups keep the intended
  // fullscreen-on-secondary-display behavior.
  const singleMonitor = displays.length === 1 && displayId === undefined

  const win = new BrowserWindow(
    singleMonitor
      ? {
          width: 900,
          height: 560,
          frame: true,
          fullscreen: false,
          skipTaskbar: false,
          autoHideMenuBar: true,
          backgroundColor: '#000000',
          title: 'Scripture Live — Projector preview (no second monitor detected)',
          webPreferences: {
            preload: join(__dirname, '../preload/index.js'),
            sandbox: false
          }
        }
      : {
          x: target.bounds.x,
          y: target.bounds.y,
          width: target.bounds.width,
          height: target.bounds.height,
          frame: false,
          fullscreen: true,
          skipTaskbar: true,
          backgroundColor: '#000000',
          webPreferences: {
            preload: join(__dirname, '../preload/index.js'),
            sandbox: false
          }
        }
  )

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/projector.html`)
  } else {
    win.loadFile(join(__dirname, '../renderer/projector.html'))
  }

  return win
}

export function listDisplays(): {
  id: number
  label: string
  bounds: { x: number; y: number; width: number; height: number }
  isPrimary: boolean
}[] {
  const primaryId = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `Display ${i + 1}${d.id === primaryId ? ' (primary)' : ''} — ${d.size.width}x${d.size.height}`,
    bounds: d.bounds,
    isPrimary: d.id === primaryId
  }))
}

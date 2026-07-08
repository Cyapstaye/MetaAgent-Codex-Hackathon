import { BrowserWindow, screen } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'

export interface OverlayConfig {
  /** steps to collect, in order */
  steps: ('composer' | 'send' | 'output')[]
  displayBounds: { x: number; y: number; width: number; height: number }
}

let overlayWindow: BrowserWindow | null = null

export function createOverlayWindow(displayId: number, config: OverlayConfig): BrowserWindow {
  closeOverlayWindow()
  const display =
    screen.getAllDisplays().find((d) => d.id === displayId) ?? screen.getPrimaryDisplay()
  const { bounds } = display

  overlayWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    hasShadow: false,
    skipTaskbar: true,
    fullscreenable: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  overlayWindow.setAlwaysOnTop(true, 'screen-saver')

  const hash = encodeURIComponent(JSON.stringify({ ...config, displayBounds: bounds }))
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    overlayWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/overlay.html#${hash}`)
  } else {
    overlayWindow.loadFile(join(__dirname, '../renderer/overlay.html'), { hash })
  }

  overlayWindow.once('ready-to-show', () => overlayWindow?.show())
  overlayWindow.on('closed', () => {
    overlayWindow = null
  })
  return overlayWindow
}

export function closeOverlayWindow(): void {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close()
  }
  overlayWindow = null
}

export function getOverlayWindow(): BrowserWindow | null {
  return overlayWindow
}

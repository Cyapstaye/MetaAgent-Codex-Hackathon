import { app, BrowserWindow, screen } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { createMainWindow, pushToRenderer } from './windows/mainWindow'
import { registerIpc, appState } from './ipc'
import { IPC } from '../shared/ipcChannels'

// Dev builds get their own userData so a packaged (or other) instance sharing
// the app name can't collide on Chromium's singleton lock.
if (is.dev) {
  app.setPath('userData', join(app.getPath('appData'), 'looppilot-dev'))
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.looppilot')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpc()
  createMainWindow()

  // §Ch10 hardening: display layout changes invalidate the mapping — stored
  // coordinates no longer point at the same pixels. Pause any active run.
  const onDisplayChange = (): void => {
    if (!appState.currentMapping) return
    appState.currentMapping = null
    pushToRenderer(IPC.MAPPING_DONE, null)
    void import('./runController').then(({ isRunning, pauseRun }) => {
      if (isRunning()) pauseRun()
    })
  }
  screen.on('display-removed', onDisplayChange)
  screen.on('display-added', onDisplayChange)
  screen.on('display-metrics-changed', (_e, _display, changedMetrics) => {
    // workArea-only changes (dock/menu-bar auto-hide) don't move global pixels
    if (changedMetrics.some((m) => m === 'bounds' || m === 'scaleFactor' || m === 'rotation')) {
      onDisplayChange()
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

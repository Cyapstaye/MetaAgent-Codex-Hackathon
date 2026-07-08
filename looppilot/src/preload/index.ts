import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipcChannels'
import type { LoopSpec, SavedLoop } from '../shared/schemas'
import type {
  AutomationTestRequest,
  AutomationTestResult,
  ChatDeltaPayload,
  ChatDonePayload,
  DisplayInfo,
  MappingDonePayload,
  MappingStepPayload,
  PreflightStatus,
  RunEventPayload,
  RunStartOptions,
  SettingsView
} from '../shared/types'

type Unsubscribe = () => void

function on<T>(channel: string, cb: (payload: T) => void): Unsubscribe {
  const listener = (_e: Electron.IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  // settings
  getSettings: (): Promise<SettingsView> => ipcRenderer.invoke(IPC.SETTINGS_GET),
  setSettings: (patch: {
    apiKey?: string
    model?: string
    redactLogs?: boolean
  }): Promise<SettingsView> => ipcRenderer.invoke(IPC.SETTINGS_SET, patch),
  testApiKey: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.SETTINGS_SET, { __ping: true }),

  // preflight
  preflightCheck: (): Promise<PreflightStatus> => ipcRenderer.invoke(IPC.PREFLIGHT_CHECK),

  // chat / spec
  chatSend: (text: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.CHAT_SEND, text),
  chatReset: (spec?: LoopSpec): Promise<void> => ipcRenderer.invoke(IPC.CHAT_RESET, spec),
  onChatDelta: (cb: (p: ChatDeltaPayload) => void): Unsubscribe => on(IPC.CHAT_DELTA, cb),
  onChatDone: (cb: (p: ChatDonePayload) => void): Unsubscribe => on(IPC.CHAT_DONE, cb),
  onSpecUpdated: (cb: (spec: LoopSpec) => void): Unsubscribe => on(IPC.SPEC_UPDATED, cb),
  specConfirm: (): Promise<{ spec: LoopSpec; displays: DisplayInfo[] }> =>
    ipcRenderer.invoke(IPC.SPEC_CONFIRM),

  // mapping
  mappingStart: (displayId: number, only?: 'composer' | 'send' | 'output'): Promise<void> =>
    ipcRenderer.invoke(IPC.MAPPING_START, displayId, only),
  mappingCancel: (): Promise<void> => ipcRenderer.invoke(IPC.MAPPING_CANCEL),
  mappingStep: (payload: MappingStepPayload): void => ipcRenderer.send(IPC.MAPPING_STEP, payload),
  onMappingStep: (cb: (p: { step: string; sendMethod: string }) => void): Unsubscribe =>
    on(IPC.MAPPING_STEP, cb),
  onMappingDone: (cb: (p: MappingDonePayload | null) => void): Unsubscribe =>
    on(IPC.MAPPING_DONE, cb),

  // automation (DevBench)
  automationTest: (req: AutomationTestRequest): Promise<AutomationTestResult> =>
    ipcRenderer.invoke(IPC.AUTOMATION_TEST, req),

  // run engine
  runStart: (opts: RunStartOptions): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.RUN_START, opts),
  runPause: (): Promise<void> => ipcRenderer.invoke(IPC.RUN_PAUSE),
  runResume: (withMessage?: string): Promise<void> =>
    ipcRenderer.invoke(IPC.RUN_RESUME, withMessage),
  runStop: (): Promise<void> => ipcRenderer.invoke(IPC.RUN_STOP),
  runApprove: (message: string): Promise<void> => ipcRenderer.invoke(IPC.RUN_APPROVE, message),
  onRunEvent: (cb: (p: RunEventPayload) => void): Unsubscribe => on(IPC.RUN_EVENT, cb),

  // loop library
  loopsList: (): Promise<SavedLoop[]> => ipcRenderer.invoke(IPC.LOOPS_LIST),
  loopsSave: (loop: SavedLoop): Promise<SavedLoop[]> => ipcRenderer.invoke(IPC.LOOPS_SAVE, loop),
  loopsLoad: (
    id: string
  ): Promise<{ loop: SavedLoop; verifyCrops: MappingDonePayload['verifyCrops'] | null } | null> =>
    ipcRenderer.invoke(IPC.LOOPS_LOAD, id),
  loopsDelete: (id: string): Promise<SavedLoop[]> => ipcRenderer.invoke(IPC.LOOPS_DELETE, id),

  // misc
  readImage: (path: string): Promise<string | null> => ipcRenderer.invoke('image:read', path)
}

export type RendererApi = typeof api

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.api = api
}

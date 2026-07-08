import { IPC } from '../shared/ipcChannels'
import type { Mapping, Point, Rect } from '../shared/schemas'
import type { MappingDonePayload, MappingStepPayload } from '../shared/types'
import { macAdapter } from './automation/adapter'
import { getMainWindow, pushToRenderer } from './windows/mainWindow'
import { closeOverlayWindow, createOverlayWindow } from './windows/overlayWindow'
import { appState, persistCurrentLoop } from './ipc'

type StepKind = 'composer' | 'send' | 'output'

interface Session {
  displayId: number
  steps: StepKind[]
  collected: Partial<{ composer: Point; send: Point; output: Rect }>
}

let session: Session | null = null

const ANCHOR = 60 // pt, drift-detection crop (§4.2)
const VERIFY_W = 240
const VERIFY_H = 160 // pt, human verify crop (§Ch5)

function centeredRect(pt: Point, w: number, h: number): Rect {
  return { x: Math.round(pt.x - w / 2), y: Math.round(pt.y - h / 2), w, h }
}

/**
 * Start (or restart) a mapping session. `only` limits collection to a single
 * step for the individual re-map buttons on the verify card.
 */
export function startMapping(displayId: number, only?: StepKind): void {
  const sendMethod = appState.currentSpec.harness.sendMethod
  const allSteps: StepKind[] =
    sendMethod === 'click' ? ['composer', 'send', 'output'] : ['composer', 'output']
  const steps = only ? [only] : allSteps

  session = { displayId, steps, collected: {} }
  getMainWindow()?.hide()
  createOverlayWindow(displayId, {
    steps,
    displayBounds: { x: 0, y: 0, width: 0, height: 0 } // filled by overlayWindow from real display
  })
}

export function cancelMapping(): void {
  session = null
  closeOverlayWindow()
  getMainWindow()?.show()
  pushToRenderer(IPC.MAPPING_DONE, null)
}

export async function handleStep(payload: MappingStepPayload): Promise<void> {
  if (!session) return
  if (payload.kind === 'composer') session.collected.composer = { x: payload.x, y: payload.y }
  if (payload.kind === 'send') session.collected.send = { x: payload.x, y: payload.y }
  if (payload.kind === 'output')
    session.collected.output = { x: payload.x, y: payload.y, w: payload.w, h: payload.h }

  const done = session.steps.every((s) => session!.collected[s] !== undefined)
  if (!done) return

  // all steps collected — close overlay FIRST so crops capture the real screen,
  // not the dimmed overlay
  const { collected } = session
  const displayId = session.displayId
  session = null
  closeOverlayWindow()
  // give the compositor a beat to remove the overlay before capturing
  await new Promise((r) => setTimeout(r, 350))

  try {
    const prev = appState.currentMapping
    const composerPoint = collected.composer ?? prev?.composerPoint
    const sendPoint = collected.send ?? prev?.sendPoint ?? null
    const outputRegion = collected.output ?? prev?.outputRegion
    if (!composerPoint || !outputRegion) {
      throw new Error('mapping incomplete: missing composer point or output region')
    }

    const composerAnchor = (
      await macAdapter.captureRegion(centeredRect(composerPoint, ANCHOR, ANCHOR))
    ).toString('base64')
    const sendAnchor = sendPoint
      ? (await macAdapter.captureRegion(centeredRect(sendPoint, ANCHOR, ANCHOR))).toString('base64')
      : null

    const mapping: Mapping = {
      displayId,
      composerPoint,
      sendPoint,
      outputRegion,
      anchors: { composer: composerAnchor, send: sendAnchor },
      clearComposerBeforePaste: prev?.clearComposerBeforePaste ?? true
    }

    const verifyCrops: MappingDonePayload['verifyCrops'] = {
      composer: (
        await macAdapter.captureRegion(centeredRect(composerPoint, VERIFY_W, VERIFY_H))
      ).toString('base64'),
      send: sendPoint
        ? (await macAdapter.captureRegion(centeredRect(sendPoint, VERIFY_W, VERIFY_H))).toString(
            'base64'
          )
        : null,
      output: (await macAdapter.captureRegion(outputRegion)).toString('base64')
    }

    // commit only when everything (anchors + verify crops) succeeded, so a
    // failure can't leave main-state and UI disagreeing about the mapping
    appState.currentMapping = mapping
    getMainWindow()?.show()
    persistCurrentLoop() // §Ch9: auto-save on mapping confirm
    pushToRenderer(IPC.MAPPING_DONE, { mapping, verifyCrops } satisfies MappingDonePayload)
  } catch (err) {
    getMainWindow()?.show()
    console.error('[mapping] crop capture failed:', err)
    pushToRenderer(IPC.MAPPING_DONE, null)
  }
}

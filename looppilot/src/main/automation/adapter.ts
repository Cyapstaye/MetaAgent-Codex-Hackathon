import { cliclickClick, cliclickCursorPos, cliclickDoubleClick } from './cliclick'
import { osaPaste, osaPressReturn, osaSelectAllAndDelete } from './keystrokes'
import { writeClipboard } from './clipboard'
import { captureRegion as screenCaptureRegion } from './screen'
import type { Point, Rect } from '../../shared/schemas'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The automation adapter (§Ch4) — every primitive the loop engine touches. */
export interface AutomationAdapter {
  click(pt: Point): Promise<void>
  doubleClick(pt: Point): Promise<void>
  /** Stage the outgoing message on the clipboard, ahead of the ⌘V in the harness. */
  copyToClipboard(text: string): Promise<void>
  /** ⌘V — pastes whatever copyToClipboard staged into the focused harness field. */
  paste(): Promise<void>
  pressEnter(): Promise<void>
  selectAllAndDelete(): Promise<void>
  captureRegion(rect: Rect): Promise<Buffer>
  cursorPos(): Promise<Point>
}

export const macAdapter: AutomationAdapter = {
  async click(pt) {
    await cliclickClick(pt.x, pt.y)
  },
  async doubleClick(pt) {
    await cliclickDoubleClick(pt.x, pt.y)
  },
  async copyToClipboard(text) {
    writeClipboard(text)
    // settle so the pasteboard is committed before the harness ⌘V
    await sleep(80)
  },
  async paste() {
    await osaPaste()
  },
  async pressEnter() {
    await osaPressReturn()
  },
  async selectAllAndDelete() {
    await osaSelectAllAndDelete()
  },
  async captureRegion(rect) {
    return screenCaptureRegion(rect)
  },
  async cursorPos() {
    return cliclickCursorPos()
  }
}

import { app } from 'electron'
import { mkdirSync, writeFileSync, rmSync } from 'fs'
import { join } from 'path'

export function runsDir(): string {
  return join(app.getPath('userData'), 'runs')
}

export function saveIterationCapture(runId: string, iteration: number, png: Buffer): string {
  const dir = join(runsDir(), runId)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `iter${iteration}.png`)
  writeFileSync(path, png)
  return path
}

export function deleteRunArtifacts(runId: string): void {
  try {
    rmSync(join(runsDir(), runId), { recursive: true, force: true })
  } catch {
    // best-effort cleanup
  }
}

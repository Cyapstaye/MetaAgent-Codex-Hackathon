import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { z } from 'zod'
import { SavedLoopSchema, type SavedLoop } from '../../shared/schemas'
import { deleteRunArtifacts } from './runArtifacts'

let cache: SavedLoop[] | null = null

function loopsPath(): string {
  return join(app.getPath('userData'), 'loops.json')
}

export function listLoops(): SavedLoop[] {
  if (cache) return cache
  try {
    if (existsSync(loopsPath())) {
      const raw = JSON.parse(readFileSync(loopsPath(), 'utf-8'))
      const parsed = z.array(SavedLoopSchema).safeParse(raw)
      cache = parsed.success ? parsed.data : []
      return cache
    }
  } catch {
    // corrupt file — start fresh rather than crash
  }
  cache = []
  return cache
}

function persist(): void {
  const p = loopsPath()
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, JSON.stringify(listLoops(), null, 2))
}

/** Insert or update by id; newest first. */
export function saveLoop(loop: SavedLoop): SavedLoop[] {
  const loops = listLoops()
  const idx = loops.findIndex((l) => l.id === loop.id)
  if (idx >= 0) loops[idx] = loop
  else loops.unshift(loop)
  persist()
  return loops
}

export function getLoop(id: string): SavedLoop | null {
  return listLoops().find((l) => l.id === id) ?? null
}

export function deleteLoop(id: string): SavedLoop[] {
  const loops = listLoops()
  const target = loops.find((l) => l.id === id)
  cache = loops.filter((l) => l.id !== id)
  persist()
  // clean up run artifacts belonging to this loop (§Ch9)
  if (target?.lastRun) deleteRunArtifacts(target.lastRun.runId)
  return cache
}

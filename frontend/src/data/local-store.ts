import { SEED_ROWS, PHOTO_WORKFLOW_SEED } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'field-sampler:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

// 主模块行（SEED_ROWS）与照片工作流分区（照片组计划、凭据、补角请求等）共用一个 blob，
// 这样清掉 field-sampler:entries 或重置模块时，场景种子会一起回到初始状态。
const SEED_BLOB: Record<string, unknown> = {
  ...clone(SEED_ROWS),
  ...clone(PHOTO_WORKFLOW_SEED),
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function readStorage(): Record<string, unknown> {
  const fallback = clone(SEED_BLOB)
  if (!hasLocalStorage()) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, unknown> | null = null

export function readBlob(): Record<string, unknown> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

function persist(blob: Record<string, unknown>): void {
  cache = blob
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(blob))
    } catch {
      // 配额超限（例如附带大图预览）时保留内存态，调用方应避免写入超大附件。
    }
  }
}

export function allRows(): Record<string, EntryRow[]> {
  return readBlob() as Record<string, EntryRow[]>
}

export function listRows(key: string): EntryRow[] {
  return (allRows()[key] as EntryRow[] | undefined) ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  persist({ ...readBlob(), [key]: rows })
}

/** 读取工作流分区（照片组 / 凭据台账 / 请求 / 同步状态）。 */
export function readSection<T>(key: string, fallback: T): T {
  const value = readBlob()[key]
  return (value === undefined || value === null ? fallback : (value as T))
}

/** 写入工作流分区。 */
export function writeSection<T>(key: string, value: T): void {
  persist({ ...readBlob(), [key]: value })
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

/** 回到 P20 照片协同场景的初始种子（照片行、地质素描行与全部工作流分区）。 */
export function resetPhotoWorkflowSeed(): void {
  persist(clone(SEED_BLOB))
}

export function storageKey(): string {
  return STORAGE_KEY
}

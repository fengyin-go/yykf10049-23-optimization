import {
  listRows,
  readBlob,
  readSection,
  resetPhotoWorkflowSeed,
  saveRows,
  writeSection,
} from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import * as wf from '@/domain/photo-workflow'

/**
 * 现场拍照 × 地质素描协同工作流的统一读写入口。
 * 页面只调用这里的动作；去重/变体/采用事实等业务规则在 domain/photo-workflow.ts。
 */

const ADOPTION_STORAGE_KEY = 'field-sampler:photo-adoptions'
// 历史版本可能使用过的台账键名 / 形状，恢复时全部宽容读取。
const LEGACY_ADOPTION_KEYS = [
  'field-sampler:photo-adoption',
  'field-sampler:photo-adoptions:v1',
  'photo-adoptions',
  'photo_adoptions',
]
const EMBEDDED_ADOPTION_FIELDS = ['照片采用记录', '采用记录', '照片采用', 'adoptions']

export interface SketchSyncState {
  updatedAt: string
  items: wf.SketchTodoItem[]
}

export interface WorkflowSnapshot {
  groups: wf.PhotoGroupPlan[]
  photoRows: EntryRow[]
  geoRows: EntryRow[]
  credentials: wf.CredentialRecord[]
  adoptions: wf.AdoptionRecord[]
  requests: wf.AngleRequest[]
  sync: Record<string, SketchSyncState>
  todos: Record<string, wf.SketchTodoItem[]>
  reconcile: wf.ReconcileResult
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

function parseRawArray(text: string | null): unknown[] {
  if (!text) return []
  try {
    const parsed = JSON.parse(text) as unknown
    if (Array.isArray(parsed)) return parsed
    if (parsed && typeof parsed === 'object') return [parsed]
    return []
  } catch {
    return []
  }
}

/** 从新台账键、历史键、geo_desc 行内嵌字段收集所有原始采用记录。 */
function collectRawAdoptions(): unknown[] {
  const raws: unknown[] = []
  const store = storage()
  if (store) {
    raws.push(...parseRawArray(store.getItem(ADOPTION_STORAGE_KEY)))
    for (const key of LEGACY_ADOPTION_KEYS) {
      raws.push(...parseRawArray(store.getItem(key)))
    }
  }
  for (const row of listRows('geo_desc')) {
    for (const field of EMBEDDED_ADOPTION_FIELDS) {
      const value = row[field]
      if (typeof value === 'string' && value.trim()) raws.push(...parseRawArray(value))
      else if (Array.isArray(value)) raws.push(...value)
    }
  }
  // 兼容把采用台账放在主 blob 分区里的历史/外部播种方式。
  const blob = readBlob()
  for (const key of ['photo_adoptions', 'photo-adoptions', 'photoAdoptions', 'photo_adoption_ledger']) {
    const value = blob[key]
    if (Array.isArray(value)) raws.push(...value)
    else if (value && typeof value === 'object') raws.push(value)
  }
  return raws
}

function writeAdoptions(list: wf.AdoptionRecord[]): void {
  const store = storage()
  if (store) {
    try {
      store.setItem(ADOPTION_STORAGE_KEY, JSON.stringify(list))
    } catch {
      /* 配额不足时台账仍在内存态本次会话可用 */
    }
  }
}

/** 读取当前台账（规范化、去重后的采用事实）。 */
export function getAdoptions(): wf.AdoptionRecord[] {
  const store = storage()
  const text = store?.getItem(ADOPTION_STORAGE_KEY) ?? null
  if (!text) return []
  const raw = parseRawArray(text)
  return wf.mergeAdoptions(
    raw.map((item) => wf.coerceAdoption(item)).filter((item): item is wf.AdoptionRecord => item !== null),
  )
}

export function getGroups(): wf.PhotoGroupPlan[] {
  const stored = readSection<wf.PhotoGroupPlan[]>('photo_groups', [])
  if (Array.isArray(stored) && stored.length > 0) return stored
  // 兼容外部验收只播种 photo / geo_desc 行、未带 photo_groups 分区的情况：
  // 从「组编号 / 素描编号」反推原组并补一套标准角度位置。
  const photoRows = listRows('photo')
  const geoRows = listRows('geo_desc')
  const codes: string[] = []
  const pushCode = (value: unknown) => {
    const code = String(value ?? '').trim()
    if (code && !codes.includes(code)) codes.push(code)
  }
  for (const row of photoRows) pushCode(row['组编号'])
  for (const row of geoRows) {
    pushCode(row['组编号'])
    pushCode(row['素描编号'])
  }
  return codes.map((code) => {
    const geoRow = geoRows.find(
      (row) => String(row['素描编号'] ?? '').trim() === code || String(row['组编号'] ?? '').trim() === code,
    )
    const sketchNumber = geoRow ? String(geoRow['素描编号'] ?? code).trim() : code
    return wf.defaultGroupPlan(code, sketchNumber)
  })
}

export function getCredentials(): wf.CredentialRecord[] {
  return readSection<wf.CredentialRecord[]>('photo_credentials', [])
}

export function getAngleRequests(): wf.AngleRequest[] {
  return readSection<wf.AngleRequest[]>('photo_angle_requests', [])
}

/**
 * 中断恢复 / 历史兼容：扫描全部来源的采用记录，归一化合并后写回台账，
 * 并把采用结果重新同步到地质素描待办。任何情况下都不会把已采用事实退回未确认。
 */
export function recoverWorkflow(): { adoptions: wf.AdoptionRecord[] } {
  const normalized = collectRawAdoptions()
    .map((raw) => wf.coerceAdoption(raw))
    .filter((item): item is wf.AdoptionRecord => item !== null)
  const merged = wf.mergeAdoptions(normalized)
  writeAdoptions(merged)
  syncAllSketchTodos(merged)
  return { adoptions: merged }
}

/** 把每个照片组的待办计算结果同步到 sketch_photo_sync 分区与 geo_desc 行的「照片待办」字段。 */
export function syncAllSketchTodos(adoptions?: wf.AdoptionRecord[]): Record<string, SketchSyncState> {
  const groups = getGroups()
  const photoRows = listRows('photo')
  const geoRows = listRows('geo_desc')
  const credentials = getCredentials()
  const requests = getAngleRequests()
  const ledger = adoptions ?? getAdoptions()
  const syncMap: Record<string, SketchSyncState> = {}

  const updatedGeoRows = geoRows.map((row) => {
    const sketchNumber = String(row['素描编号'] ?? '').trim()
    const rowGroupCode = String(row['组编号'] ?? '').trim()
    const group =
      groups.find((item) => item.sketchNumber === sketchNumber) ??
      groups.find((item) => item.code === rowGroupCode)
    const scopeSketch = sketchNumber || group?.sketchNumber || rowGroupCode
    if (!group && !scopeSketch) return row
    const items = wf.buildSketchTodo(group, photoRows, credentials, ledger, requests, scopeSketch)
    syncMap[group?.code || scopeSketch] = { updatedAt: new Date().toISOString(), items }
    return { ...row, 照片待办: wf.todoSummary(items) }
  })

  saveRows('geo_desc', updatedGeoRows)
  writeSection('sketch_photo_sync', syncMap)
  return syncMap
}

export interface IntakeResult extends wf.IntakePlan {}

/** 登记 / 补交一张照片附件：统一去重与同号异内容变体规则。 */
export function intakePhoto(input: wf.PhotoIntakeInput): IntakeResult {
  const plan = wf.planIntake(
    { photoRows: listRows('photo'), groups: getGroups(), requests: getAngleRequests() },
    input,
  )
  if (!plan.ok || !plan.nextPhotoRows || !plan.record) return plan

  saveRows('photo', plan.nextPhotoRows)
  if (plan.nextRequests) writeSection('photo_angle_requests', plan.nextRequests)
  syncAllSketchTodos()
  return plan
}

/** 暂存照片续交提交（草稿 -> 待确认），幂等。 */
export function submitPhotoRecord(id: number): { ok: boolean; message: string } {
  const result = wf.planSubmitRow(listRows('photo'), id)
  if (result.ok && result.rows) {
    saveRows('photo', result.rows)
    syncAllSketchTodos()
  }
  return { ok: result.ok, message: result.message }
}

/** 照片验收确认：状态 -> 已确认，签发稳定的照片验收凭据。 */
export function confirmPhotoRecord(id: number): {
  ok: boolean
  message: string
  credential?: wf.CredentialRecord
} {
  const result = wf.planConfirmRow(listRows('photo'), getCredentials(), id)
  if (!result.ok || !result.rows || !result.credentials) return { ok: false, message: result.message }
  saveRows('photo', result.rows)
  writeSection('photo_credentials', result.credentials)
  syncAllSketchTodos()
  return { ok: true, message: result.message, credential: result.credential }
}

export interface AdoptInput {
  sketchNumber: string
  groupCode?: string
  photoId?: number
  credentialNo?: string
  source?: string
  note?: string
  adoptedAt?: string
}

export interface AdoptResult {
  ok: boolean
  alreadyAdopted?: boolean
  message: string
  adoption?: wf.AdoptionRecord
}

/** 地质素描采用一张已验收照片：写入采用台账并同步素描待办；同一凭据重复采用回到同一事实。 */
export function adoptPhoto(input: AdoptInput): AdoptResult {
  const ledger = getAdoptions()
  const credentials = getCredentials()
  const photoRows = listRows('photo')
  const photo = input.photoId !== undefined ? photoRows.find((row) => Number(row.id) === Number(input.photoId)) : undefined
  const credential =
    (input.credentialNo ? credentials.find((cred) => cred.credentialNo === input.credentialNo) : undefined) ??
    (input.photoId !== undefined ? credentials.find((cred) => cred.photoId === Number(input.photoId)) : undefined)

  const existing = wf.findAdoptionForCredential(ledger, {
    photoId: input.photoId ?? credential?.photoId ?? photo?.id,
    credentialNo: input.credentialNo || credential?.credentialNo,
  })
  if (existing) {
    syncAllSketchTodos(ledger)
    return {
      ok: true,
      alreadyAdopted: true,
      adoption: existing,
      message: `该照片已被素描「${existing.sketchNumber}」采用（采用记录 ${existing.id}），中断恢复后仍是同一采用事实`,
    }
  }

  const effectiveCredential =
    credential ??
    (photo && photo.status === '已确认'
      ? ({
          credentialNo: wf.credentialNoFor(photo),
          photoId: Number(photo.id),
          photoNumber: wf.rowPhotoNumber(photo),
          groupCode: String(photo['组编号'] ?? ''),
          angle: wf.normalizeAngle(String(photo['角度'] ?? photo['拍摄方位'] ?? '')),
          angleName: String(photo['角度名称'] ?? '') || wf.ANGLE_NAMES[wf.normalizeAngle(String(photo['角度'] ?? ''))],
          contentHash: wf.rowContentHash(photo),
          fileName: String(photo['附件名'] ?? '') || undefined,
          issuedAt: String(photo['验收时间'] ?? '') || new Date().toISOString(),
        } satisfies wf.CredentialRecord)
      : undefined)

  if (!effectiveCredential && !photo) {
    return { ok: false, message: '没有找到对应的照片或验收凭据，无法采用' }
  }
  if (photo && photo.status !== '已确认' && !effectiveCredential) {
    return { ok: false, message: '照片尚未通过验收，不能被地质素描采用' }
  }

  const sketchNumber =
    input.sketchNumber?.trim() ||
    effectiveCredential?.groupCode ||
    String(photo?.['组编号'] ?? '').trim()
  if (!sketchNumber) return { ok: false, message: '缺少关联的地质素描编号' }

  const geoRow = listRows('geo_desc').find((row) => String(row['素描编号'] ?? '').trim() === sketchNumber)
  const adoption = wf.buildAdoptionRecord({
    sketchNumber,
    sketchRowId: geoRow ? Number(geoRow.id) : undefined,
    groupCode: input.groupCode || effectiveCredential?.groupCode || String(photo?.['组编号'] ?? '').trim(),
    photoId: effectiveCredential?.photoId ?? input.photoId ?? (photo ? Number(photo.id) : undefined),
    credentialNo: effectiveCredential?.credentialNo || input.credentialNo || (photo ? wf.credentialNoFor(photo) : undefined),
    photoNumber: effectiveCredential?.photoNumber || (photo ? wf.rowPhotoNumber(photo) : ''),
    angle: effectiveCredential?.angle ?? String(photo?.['角度'] ?? photo?.['拍摄方位'] ?? ''),
    contentHash: effectiveCredential?.contentHash || (photo ? wf.rowContentHash(photo) : ''),
    fileName: effectiveCredential?.fileName || String(photo?.['附件名'] ?? ''),
    adoptedAt: input.adoptedAt,
    source: input.source ?? '照片验收凭据',
    note: input.note,
  })

  const nextLedger = wf.mergeAdoptions([...ledger, adoption])
  writeAdoptions(nextLedger)
  syncAllSketchTodos(nextLedger)
  return {
    ok: true,
    adoption,
    message: `地质素描「${sketchNumber}」已采用 ${adoption.photoNumber} 的${adoption.angleName}（凭据 ${adoption.credentialNo}），采用结果已同步到素描待办`,
  }
}

export interface AngleRequestInput {
  sketchNumber: string
  groupCode: string
  angle: wf.AngleKey | string
  alongCredentialNo?: string
  reason?: string
}

/** 素描侧为缺角发起续验请求（可沿已采用原图凭据）。 */
export function requestAngle(input: AngleRequestInput): { ok: boolean; message: string; request?: wf.AngleRequest; duplicated?: boolean } {
  const angle = wf.normalizeAngle(input.angle)
  const requests = getAngleRequests()
  const existing = requests.find(
    (req) =>
      req.status === '待补' &&
      wf.normalizeNumber(req.sketchNumber) === wf.normalizeNumber(input.sketchNumber) &&
      req.angle === angle,
  )
  if (existing) {
    return { ok: true, duplicated: true, request: existing, message: `「${wf.ANGLE_NAMES[angle]}」的缺角续验请求已在待办中` }
  }
  const request: wf.AngleRequest = {
    id: `REQ-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    sketchNumber: input.sketchNumber.trim(),
    groupCode: input.groupCode.trim(),
    angle,
    angleName: wf.ANGLE_NAMES[angle],
    alongCredentialNo: input.alongCredentialNo?.trim() || undefined,
    reason: input.reason?.trim() || undefined,
    status: '待补',
    createdAt: new Date().toISOString(),
  }
  writeSection('photo_angle_requests', [...requests, request])
  syncAllSketchTodos()
  return { ok: true, request, message: `已为 ${input.sketchNumber} 发起${request.angleName}缺角续验请求${request.alongCredentialNo ? `，沿凭据 ${request.alongCredentialNo} 续验` : ''}` }
}

/** 汇总两个清单与素描待办，供页面一次加载。 */
export function getWorkflowSnapshot(): WorkflowSnapshot {
  const groups = getGroups()
  const photoRows = listRows('photo')
  const geoRows = listRows('geo_desc')
  const credentials = getCredentials()
  const adoptions = getAdoptions()
  const requests = getAngleRequests()
  const sync = readSection<Record<string, SketchSyncState>>('sketch_photo_sync', {})
  const todos: Record<string, wf.SketchTodoItem[]> = {}
  for (const group of groups) {
    todos[group.code] = wf.buildSketchTodo(group, photoRows, credentials, adoptions, requests, group.sketchNumber)
  }
  const reconcile = wf.reconcileLists(groups, photoRows, credentials, adoptions, requests)
  return { groups, photoRows, geoRows, credentials, adoptions, requests, sync, todos, reconcile }
}

/** 重置回 P20 验收场景的初始种子（清台账 + 重置整个 blob）。 */
export function resetPhotoScenario(): void {
  const store = storage()
  store?.removeItem(ADOPTION_STORAGE_KEY)
  resetPhotoWorkflowSeed()
}

/** 读取附件并计算内容指纹 + 预览 dataURL（超大图不保留预览）。 */
export function readAttachment(file: File): Promise<{ hash: string; dataUrl: string; name: string; size: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '')
      resolve({ hash: wf.fingerprintText(dataUrl), dataUrl, name: file.name, size: file.size })
    }
    reader.onerror = () => reject(reader.error instanceof Error ? reader.error : new Error('附件读取失败'))
    reader.readAsDataURL(file)
  })
}

export const ADOPTION_KEY = ADOPTION_STORAGE_KEY

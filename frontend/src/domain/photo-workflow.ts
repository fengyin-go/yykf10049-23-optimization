import type { EntryRow } from '@/data/types'

/**
 * 现场拍照 × 地质素描 协同工作流的纯领域逻辑。
 *
 * 关键不变量：
 * 1. 同一「照片编号 + 附件内容指纹」的重复提交只记一条（两处入口走同一 intake）。
 * 2. 同一照片编号但附件内容不同时，绝不覆盖旧记录，新内容作为独立变体单独待验。
 * 3. 暂存（草稿）角度永远不算已交付/已采用；只有验收凭据 + 素描采用台账才是采用事实。
 * 4. 采用台账是独立于照片行状态的持久事实，中断恢复后回到同一条采用记录。
 * 5. 历史采用记录（多种旧形状）可被归一化兼容，缺角请求可沿原凭据续验。
 */

export type AngleKey = 'overall' | 'side' | 'detail'

export interface AnglePlan {
  key: AngleKey
  /** 角度名称，如「整体照」 */
  name: string
  /** 计划拍摄方位，如「正面全景」 */
  orientation: string
  /** 计划拍摄对象 */
  subject: string
  /** 是否为必交角度（整体/侧向） */
  required: boolean
  /** 是否可多张（局部/细节照） */
  repeatable?: boolean
  hint?: string
}

export interface PhotoGroupPlan {
  code: string
  name: string
  /** 关联的地质素描编号（geo_desc.素描编号） */
  sketchNumber: string
  subject?: string
  angles: AnglePlan[]
  createdAt: string
  updatedAt: string
}

/** 照片验收凭据：照片通过「照片确认」后签发，是素描采用的依据。 */
export interface CredentialRecord {
  credentialNo: string
  photoId: number
  photoNumber: string
  groupCode: string
  angle: AngleKey
  angleName: string
  contentHash: string
  fileName?: string
  issuedAt: string
  issuedBy?: string
}

/** 素描对照片的采用事实（台账记录）。 */
export interface AdoptionRecord {
  id: string
  schema: 'photo-adoption:v2' | 'legacy'
  sketchNumber: string
  sketchRowId?: number
  groupCode: string
  photoId?: number | string
  credentialNo?: string
  photoNumber: string
  angle: AngleKey
  angleName: string
  contentHash?: string
  fileName?: string
  adoptedAt: string
  source: string
  note?: string
}

/** 素描侧发起的缺角续验请求。 */
export interface AngleRequest {
  id: string
  sketchNumber: string
  groupCode: string
  angle: AngleKey
  angleName: string
  /** 沿哪一张已采用的原图凭据续验 */
  alongCredentialNo?: string
  reason?: string
  status: '待补' | '已补录'
  createdAt: string
  resolvedAt?: string
  photoId?: number
}

export type TodoState =
  | '已采用'
  | '待采用'
  | '待验收'
  | '暂存未交'
  | '未交付'

export interface SketchTodoItem {
  key: string
  angle: AngleKey
  angleName: string
  plannedSubject: string
  plannedOrientation: string
  state: TodoState
  photoId?: number
  photoNumber?: string
  credentialNo?: string
  adoptionId?: string
  contentHash?: string
  requestId?: string
  requestAlongCredentialNo?: string
  message: string
}

export interface PhotoIntakeInput {
  photoNumber: string
  takenAt?: string
  subject?: string
  orientation?: string
  owner?: string
  note?: string
  groupCode?: string
  /** AngleKey 或中文角度名 */
  angle?: AngleKey | string
  fileName?: string
  /** 附件实际内容指纹（文件字节/dataURL 的稳定哈希）；缺省时用内容标识派生 */
  contentHash?: string
  contentLabel?: string
  imageDataUrl?: string
  /** true=提交验收（待确认）；false=保存暂存（草稿） */
  submit?: boolean
  /** 沿原图凭据续交时携带的依据凭据号 */
  alongCredentialNo?: string
  requestId?: string
  now?: string
}

export interface IntakePlan {
  ok: boolean
  duplicated: boolean
  variant: boolean
  message: string
  record?: EntryRow
  nextPhotoRows?: EntryRow[]
  nextRequests?: AngleRequest[]
  resolvedRequest?: AngleRequest
}

export interface IntakeContext {
  photoRows: EntryRow[]
  groups: PhotoGroupPlan[]
  requests: AngleRequest[]
}

/* ------------------------------------------------------------------ */
/* 哈希与角度归一化                                                     */
/* ------------------------------------------------------------------ */

/** 稳定的 64 位字符串哈希（cyrb53 变体），用于附件内容指纹。 */
export function fingerprintText(input: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

export function contentFingerprint(input: {
  contentHash?: string
  contentLabel?: string
  photoNumber?: string
  angle?: string
  fileName?: string
  takenAt?: string
}): string {
  const explicit = input.contentHash?.trim()
  if (explicit) return explicit
  const basis = [input.contentLabel, input.photoNumber, input.angle, input.fileName, input.takenAt]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join('|')
  return `fp:${fingerprintText(basis)}`
}

const ANGLE_EXACT: Record<string, AngleKey> = {
  overall: 'overall',
  '整体': 'overall',
  '整体照': 'overall',
  '全景': 'overall',
  '正面': 'overall',
  '正面全景': 'overall',
  '原片': 'overall',
  '总览': 'overall',
  side: 'side',
  '侧向': 'side',
  '侧向照': 'side',
  '侧面': 'side',
  '侧照': 'side',
  '东侧侧向': 'side',
  '西侧侧向': 'side',
  detail: 'detail',
  '局部': 'detail',
  '局部照': 'detail',
  '局部细节': 'detail',
  '细节': 'detail',
  '细节照': 'detail',
  '特写': 'detail',
}

const ANGLE_INCLUDE: Array<[string, AngleKey]> = [
  ['整体', 'overall'],
  ['侧向', 'side'],
  ['侧面', 'side'],
  ['局部', 'detail'],
  ['细节', 'detail'],
  ['特写', 'detail'],
  ['overall', 'overall'],
  ['side', 'side'],
  ['detail', 'detail'],
]

export function normalizeAngle(value?: string | null): AngleKey {
  if (!value) return 'detail'
  const trimmed = value.trim()
  const exact = ANGLE_EXACT[trimmed] ?? ANGLE_EXACT[trimmed.toLowerCase()]
  if (exact) return exact
  const lower = trimmed.toLowerCase()
  for (const [token, key] of ANGLE_INCLUDE) {
    if (trimmed.includes(token) || lower.includes(token.toLowerCase())) return key
  }
  return 'detail'
}

export const ANGLE_NAMES: Record<AngleKey, string> = {
  overall: '整体照',
  side: '侧向照',
  detail: '局部照',
}

export function angleDisplayName(key: AngleKey, raw?: string): string {
  const text = raw?.trim()
  if (text) return text
  return ANGLE_NAMES[key]
}

export function normalizeNumber(value?: string | null): string {
  return (value ?? '').trim().replace(/\s+/g, '')
}

export function rowPhotoNumber(row: EntryRow): string {
  return normalizeNumber(String(row['照片编号'] ?? ''))
}

export function rowContentHash(row: EntryRow): string {
  return String(row['附件指纹'] ?? '').trim()
}

export function nextRowId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

export function todayLabel(now?: string): string {
  return (now ?? new Date().toISOString()).slice(0, 10)
}

export function isoNow(now?: string): string {
  return now ?? new Date().toISOString()
}

export function findAnglePlan(group: PhotoGroupPlan | undefined, angle: AngleKey): AnglePlan | undefined {
  return group?.angles.find((item) => item.key === angle)
}

export function findGroup(groups: PhotoGroupPlan[], code?: string): PhotoGroupPlan | undefined {
  const target = normalizeNumber(code)
  if (!target) return undefined
  return groups.find((group) => normalizeNumber(group.code) === target)
}

/** 没有显式组计划时，按组编号补一套标准角度位置（整体/侧向必交，局部可多张）。 */
export function defaultGroupPlan(code: string, sketchNumber?: string): PhotoGroupPlan {
  const now = isoNow()
  return {
    code,
    name: `${code} 采样点照片组（原组）`,
    sketchNumber: sketchNumber?.trim() || code,
    subject: `${code} 采样点地质露头`,
    angles: [
      { key: 'overall', name: '整体照', orientation: '正面全景', subject: `${code} 地质露头整体`, required: true, hint: '同组原片·整体' },
      { key: 'side', name: '侧向照', orientation: '东侧侧向', subject: `${code} 地质露头侧向`, required: true, hint: '同组原片·侧向' },
      { key: 'detail', name: '局部照', orientation: '局部特写', subject: `${code} 露头局部与细节`, required: false, repeatable: true, hint: '细节照，可多张；同编号不同内容各自待验' },
    ],
    createdAt: now,
    updatedAt: now,
  }
}

/* ------------------------------------------------------------------ */
/* 登记 / 补交 intake：去重、同号异内容变体                             */
/* ------------------------------------------------------------------ */

export function credentialNoFor(row: EntryRow): string {
  const existing = String(row['凭据编号'] ?? '').trim()
  if (existing) return existing
  const group = String(row['组编号'] ?? '').trim() || 'GRP'
  return `YP-${group}-${String(row.id).padStart(3, '0')}`
}

/**
 * 规划一次照片附件登记。纯函数：返回下一步要落盘的行集合与结果，不直接写 storage。
 */
export function planIntake(ctx: IntakeContext, input: PhotoIntakeInput): IntakePlan {
  const number = normalizeNumber(input.photoNumber)
  if (!number) {
    return { ok: false, duplicated: false, variant: false, message: '请填写照片编号后再提交' }
  }

  const angle = normalizeAngle(input.angle ?? input.orientation)
  const groupCode = (input.groupCode ?? '').trim()
  const group = findGroup(ctx.groups, groupCode)
  const plan = findAnglePlan(group, angle)
  const hash = contentFingerprint({
    contentHash: input.contentHash,
    contentLabel: input.contentLabel,
    photoNumber: number,
    angle,
    fileName: input.fileName,
    takenAt: input.takenAt,
  })

  // 规则一：同编号 + 同实际内容 = 同一附件，无论从哪个入口（组内补录 / 工作台登记 / 重复补交）
  // 提交，都只记一次，直接回传既有记录。
  const duplicate = ctx.photoRows.find(
    (row) => rowPhotoNumber(row) === number && rowContentHash(row) !== '' && rowContentHash(row) === hash,
  )
  if (duplicate) {
    return {
      ok: true,
      duplicated: true,
      variant: false,
      record: duplicate,
      message: `同一编号「${number}」的同一附件已登记（照片记录 #${duplicate.id}），两处重复提交只记一次，未新增记录`,
    }
  }

  const family = ctx.photoRows.filter((row) => rowPhotoNumber(row) === number)
  const differentContent = family.some((row) => rowContentHash(row) !== '' && rowContentHash(row) !== hash)
  const variantIndex = family.length + 1
  const submit = input.submit === true
  const now = isoNow(input.now)
  const id = nextRowId(ctx.photoRows)

  const subject =
    input.subject?.trim() ||
    plan?.subject ||
    (group ? `${group.code} ${ANGLE_NAMES[angle]}` : `${number} ${ANGLE_NAMES[angle]}`)
  const orientation =
    input.orientation?.trim() ||
    (plan ? `${plan.name}（${plan.orientation}）` : ANGLE_NAMES[angle])

  const row: EntryRow = {
    id,
    ...({
      照片编号: number,
      拍摄时间: input.takenAt?.trim() || todayLabel(input.now),
      拍摄对象: subject,
      拍摄方位: orientation,
      负责人: input.owner?.trim() ?? '',
      附注: input.note?.trim() ?? '',
    } as Record<string, string>),
    status: submit ? '待确认' : '草稿',
    pending: submit,
    abnormal: false,
    组编号: groupCode || group?.code || '',
    角度: angle,
    角度名称: ANGLE_NAMES[angle],
    附件名: input.fileName?.trim() ?? '',
    附件指纹: hash,
    附件预览: input.imageDataUrl ? limitDataUrl(input.imageDataUrl) : '',
    交付状态: submit ? '已提交待验' : '暂存',
    同号序号: variantIndex,
    同号内容版本: differentContent ? `V${variantIndex}` : 'V1',
    同号不同内容: differentContent ? '是' : '',
    续凭凭据号: input.alongCredentialNo?.trim() ?? '',
    关联补角请求: input.requestId?.trim() ?? '',
    登记时间: now,
  }

  // 若该组该角度存在待补请求，登记后自动把请求标记为已补录（仍保留请求与续验凭据链）。
  let nextRequests = ctx.requests
  let resolvedRequest: AngleRequest | undefined
  if (groupCode) {
    const openRequest = ctx.requests.find(
      (req) => req.status === '待补' && normalizeNumber(req.groupCode) === normalizeNumber(groupCode) && req.angle === angle,
    )
    if (openRequest) {
      resolvedRequest = { ...openRequest, status: '已补录', resolvedAt: now, photoId: id }
      nextRequests = ctx.requests.map((req) => (req.id === openRequest.id ? resolvedRequest! : req))
      row['关联补角请求'] = openRequest.id
    }
  }

  const oldIds = family.map((row) => `#${row.id}`).join('、')
  let message: string
  if (differentContent) {
    // 规则二：同号但实际图片内容不同 —— 旧记录原样保留，新内容单独待验，绝不覆盖。
    message = `编号「${number}」已有不同内容的照片（${oldIds}），旧记录未被覆盖；新内容已单独登记为 #${id}，状态「${row.status}」，${submit ? '等待照片验收' : '已暂存，可继续提交验收'}`
  } else if (submit) {
    message = `照片 #${id}（${number} · ${ANGLE_NAMES[angle]}）已提交，进入照片验收清单`
  } else {
    message = `照片 #${id}（${number} · ${ANGLE_NAMES[angle]}）已保存到暂存，关闭页面后仍可续交`
  }

  return {
    ok: true,
    duplicated: false,
    variant: differentContent,
    message,
    record: row,
    nextPhotoRows: [...ctx.photoRows, row],
    nextRequests,
    resolvedRequest,
  }
}

function limitDataUrl(dataUrl: string): string {
  // localStorage 容量有限，超大预览不落盘（指纹与元数据仍保留）。
  return dataUrl.length > 900_000 ? '' : dataUrl
}

/** 暂存记录 -> 提交验收（幂等，不产生新记录）。 */
export function planSubmitRow(rows: EntryRow[], id: number, now?: string): { ok: boolean; message: string; rows?: EntryRow[] } {
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return { ok: false, message: `没有找到照片记录 #${id}` }
  const row = rows[index]
  if (row.status === '已确认') {
    return { ok: true, message: `照片 #${id} 已验收并签发凭据，无需重复提交`, rows }
  }
  if (row.status === '待确认') {
    return { ok: true, message: `照片 #${id} 已在待验收列表中，不重复登记`, rows }
  }
  const updated: EntryRow = {
    ...row,
    status: '待确认',
    pending: true,
    abnormal: false,
    交付状态: '已提交待验',
    提交时间: isoNow(now),
  }
  const next = [...rows]
  next[index] = updated
  return { ok: true, message: `暂存照片 #${id} 已提交验收`, rows: next }
}

/** 照片确认：状态置为已确认并签发/取回稳定的验收凭据（幂等）。 */
export function planConfirmRow(
  rows: EntryRow[],
  credentials: CredentialRecord[],
  id: number,
  now?: string,
): { ok: boolean; message: string; rows?: EntryRow[]; credential?: CredentialRecord; credentials?: CredentialRecord[] } {
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return { ok: false, message: `没有找到照片记录 #${id}` }
  const row = rows[index]
  const credentialNo = credentialNoFor(row)
  const issuedAt = String(row['验收时间'] ?? '') || isoNow(now)

  const updated: EntryRow = {
    ...row,
    status: '已确认',
    pending: false,
    abnormal: false,
    交付状态: '已验收',
    凭据编号: credentialNo,
    验收时间: issuedAt,
  }
  const nextRows = [...rows]
  nextRows[index] = updated

  const existing = credentials.find((cred) => cred.photoId === id || cred.credentialNo === credentialNo)
  if (existing) {
    return { ok: true, message: `照片 #${id} 的验收凭据 ${credentialNo} 仍然有效`, rows: nextRows, credential: existing, credentials }
  }

  const angle = normalizeAngle(String(row['角度'] ?? row['拍摄方位'] ?? ''))
  const credential: CredentialRecord = {
    credentialNo,
    photoId: id,
    photoNumber: rowPhotoNumber(row),
    groupCode: String(row['组编号'] ?? '').trim(),
    angle,
    angleName: String(row['角度名称'] ?? '') || ANGLE_NAMES[angle],
    contentHash: rowContentHash(row),
    fileName: String(row['附件名'] ?? '') || undefined,
    issuedAt,
    issuedBy: String(row['负责人'] ?? '') || undefined,
  }
  return {
    ok: true,
    message: `照片 #${id} 已验收，签发照片验收凭据 ${credentialNo}`,
    rows: nextRows,
    credential,
    credentials: [...credentials, credential],
  }
}

/* ------------------------------------------------------------------ */
/* 采用台账：历史兼容、幂等采用、恢复同一事实                            */
/* ------------------------------------------------------------------ */

export interface AdoptionSeed {
  sketchNumber: string
  sketchRowId?: number
  groupCode?: string
  photoId?: number | string
  credentialNo?: string
  photoNumber: string
  angle?: AngleKey | string
  contentHash?: string
  fileName?: string
  adoptedAt?: string
  source?: string
  note?: string
}

export function adoptionKey(a: {
  sketchNumber: string
  credentialNo?: string
  photoId?: number | string
  photoNumber: string
  angle: AngleKey
  contentHash?: string
}): string {
  return [
    'ADOPT',
    normalizeNumber(a.sketchNumber),
    a.credentialNo?.trim() || String(a.photoId ?? '') || '',
    normalizeNumber(a.photoNumber),
    a.angle,
    a.contentHash?.trim() || '',
  ].join('|')
}

export function buildAdoptionRecord(seed: AdoptionSeed): AdoptionRecord {
  const angle = normalizeAngle(seed.angle)
  const record: AdoptionRecord = {
    id: `ADOPT-${seed.credentialNo?.trim() || `${normalizeNumber(seed.sketchNumber)}-${String(seed.photoId ?? '')}`}`,
    schema: 'photo-adoption:v2',
    sketchNumber: seed.sketchNumber.trim(),
    sketchRowId: seed.sketchRowId,
    groupCode: (seed.groupCode ?? '').trim(),
    photoId: seed.photoId,
    credentialNo: seed.credentialNo?.trim() || undefined,
    photoNumber: normalizeNumber(seed.photoNumber),
    angle,
    angleName: ANGLE_NAMES[angle],
    contentHash: seed.contentHash?.trim() || undefined,
    fileName: seed.fileName?.trim() || undefined,
    adoptedAt: seed.adoptedAt ?? isoNow(),
    source: seed.source ?? '照片验收凭据',
    note: seed.note,
  }
  return record
}

/** 把各种历史/外部形状的采用记录宽容归一化到 v2 台账。 */
export function coerceAdoption(raw: unknown): AdoptionRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const pick = (...keys: string[]): string => {
    for (const key of keys) {
      const value = r[key]
      if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim()
    }
    return ''
  }

  const sketchNumber = pick('素描编号', 'sketchNumber', 'sketchNo', 'geoNo', 'sketch_id', 'sketchId', 'geoId', '素描号', '素描对象')
  const photoNumber = pick('照片编号', 'photoNumber', 'photoNo', 'number', '编号', '照片号')
  if (!sketchNumber && !photoNumber) return null

  const angleRaw = pick('角度', 'angle', 'angleKey', '拍摄方位', '方位', 'angleName', '照片角度')
  const angle = normalizeAngle(angleRaw)
  const hash = pick('附件指纹', 'contentHash', 'hash', 'imageHash', 'fingerprint', '内容指纹')
  const credentialNo = pick('凭据编号', 'credentialNo', 'credentialId', 'receiptNo', '凭据号', '验收凭据', '凭据')
  const photoIdRaw = pick('照片id', 'photoId', 'photo_id', 'photoRowId', 'photo_id')
  const adoptedAt = pick('采用时间', 'adoptedAt', 'adopted_at', 'timestamp', 'time', '确认时间') || isoNow()
  const groupCode = pick('组编号', 'groupCode', 'group', '点位编号', '原组编号')
  const source = pick('来源', 'source', 'origin') || (r.schema === 'photo-adoption:v2' ? '照片验收凭据' : '历史采用记录')
  const isV2 = r.schema === 'photo-adoption:v2' || r.kind === 'photo-adoption'
  const id = pick('id', 'adoptionId', 'key', 'recordId')

  const base: AdoptionRecord = {
    id: id || adoptionKey({ sketchNumber: sketchNumber || photoNumber, credentialNo, photoId: photoIdRaw || undefined, photoNumber: photoNumber || sketchNumber, angle, contentHash: hash || undefined }),
    schema: isV2 ? 'photo-adoption:v2' : 'legacy',
    sketchNumber: sketchNumber || photoNumber,
    groupCode,
    photoId: photoIdRaw && /^\d+$/.test(photoIdRaw) ? Number(photoIdRaw) : photoIdRaw || undefined,
    credentialNo: credentialNo || undefined,
    photoNumber: photoNumber || sketchNumber,
    angle,
    angleName: pick('角度名称', 'angleName') || ANGLE_NAMES[angle],
    contentHash: hash || undefined,
    fileName: pick('附件名', 'fileName', 'filename') || undefined,
    adoptedAt,
    source,
    note: pick('附注', 'note', 'remark') || undefined,
  }
  return base
}

/** 合并多来源采用记录：按事实键去重，v2 优先，保证恢复后是同一条采用事实。 */
export function mergeAdoptions(list: AdoptionRecord[]): AdoptionRecord[] {
  const byKey = new Map<string, AdoptionRecord>()
  for (const item of list) {
    const key = adoptionKey(item)
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, item)
      continue
    }
    const rank = (record: AdoptionRecord) => (record.schema === 'photo-adoption:v2' ? 2 : 1)
    const winner = rank(item) >= rank(existing) ? item : existing
    // 保留最早的稳定 id 与最早采用时间，补充缺失字段。
    const merged: AdoptionRecord = {
      ...existing,
      ...winner,
      id: existing.id || winner.id,
      adoptedAt: existing.adoptedAt <= winner.adoptedAt ? existing.adoptedAt : winner.adoptedAt,
      credentialNo: existing.credentialNo || winner.credentialNo,
      contentHash: existing.contentHash || winner.contentHash,
      groupCode: existing.groupCode || winner.groupCode,
      note: existing.note || winner.note,
    }
    byKey.set(key, merged)
  }
  return [...byKey.values()].sort((a, b) => a.adoptedAt.localeCompare(b.adoptedAt))
}

export function findAdoptionForCredential(
  adoptions: AdoptionRecord[],
  target: { photoId?: number | string; credentialNo?: string },
): AdoptionRecord | undefined {
  return adoptions.find((item) => {
    if (target.credentialNo && item.credentialNo === target.credentialNo) return true
    if (target.photoId !== undefined && item.photoId !== undefined && String(item.photoId) === String(target.photoId)) return true
    return false
  })
}

/* ------------------------------------------------------------------ */
/* 素描待办 + 清单对账                                                  */
/* ------------------------------------------------------------------ */

export function buildSketchTodo(
  group: PhotoGroupPlan | undefined,
  photoRows: EntryRow[],
  credentials: CredentialRecord[],
  adoptions: AdoptionRecord[],
  requests: AngleRequest[],
  sketchNumber: string,
): SketchTodoItem[] {
  const groupCode = group?.code ?? ''
  const inScope = (row: EntryRow) => {
    const rowGroup = String(row['组编号'] ?? '').trim()
    if (groupCode) return rowGroup === groupCode || (!rowGroup && String(row['照片编号'] ?? '') === groupCode)
    return true
  }
  const rows = photoRows.filter(inScope)
  const sketchAdoptions = adoptions.filter(
    (item) => normalizeNumber(item.sketchNumber) === normalizeNumber(sketchNumber) || (groupCode && normalizeNumber(item.groupCode) === normalizeNumber(groupCode)),
  )
  const sketchRequests = requests.filter(
    (req) => normalizeNumber(req.sketchNumber) === normalizeNumber(sketchNumber) || (groupCode && normalizeNumber(req.groupCode) === normalizeNumber(groupCode)),
  )

  const items: SketchTodoItem[] = []
  const seenDetailPhotoIds = new Set<number>()

  const pushAngleItem = (angle: AngleKey, planned: AnglePlan | undefined, fallbackSubject: string, fallbackOrientation: string) => {
    const angleRows = rows.filter((row) => normalizeAngle(String(row['角度'] ?? row['拍摄方位'] ?? '')) === angle)
    const adoption = sketchAdoptions
      .filter((item) => item.angle === angle)
      .sort((a, b) => b.adoptedAt.localeCompare(a.adoptedAt))[0]
    const request = sketchRequests.filter((req) => req.angle === angle && req.status === '待补').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]

    const base = {
      angle,
      angleName: planned?.name ?? ANGLE_NAMES[angle],
      plannedSubject: planned?.subject || fallbackSubject,
      plannedOrientation: planned?.orientation || fallbackOrientation,
      requestId: request?.id,
      requestAlongCredentialNo: request?.alongCredentialNo,
    }

    if (adoption) {
      const adoptedRow = angleRows.find((row) => String(row.id) === String(adoption.photoId)) ?? angleRows[angleRows.length - 1]
      if (adoptedRow) seenDetailPhotoIds.add(Number(adoptedRow.id))
      items.push({
        ...base,
        key: `angle-${angle}`,
        state: '已采用',
        photoId: adoptedRow ? Number(adoptedRow.id) : (typeof adoption.photoId === 'number' ? adoption.photoId : undefined),
        photoNumber: adoption.photoNumber,
        credentialNo: adoption.credentialNo,
        adoptionId: adoption.id,
        contentHash: adoption.contentHash,
        message: `${base.angleName}已被素描采用${adoption.credentialNo ? `（凭据 ${adoption.credentialNo}）` : ''}，采用事实已留存`,
      })
      return
    }

    const confirmedRow = angleRows.find((row) => row.status === '已确认')
    const credential = confirmedRow
      ? credentials.find((cred) => cred.photoId === Number(confirmedRow.id)) ??
        ({ credentialNo: credentialNoFor(confirmedRow), photoId: Number(confirmedRow.id) } as CredentialRecord)
      : undefined
    if (confirmedRow && credential) {
      seenDetailPhotoIds.add(Number(confirmedRow.id))
      items.push({
        ...base,
        key: `angle-${angle}`,
        state: '待采用',
        photoId: Number(confirmedRow.id),
        photoNumber: rowPhotoNumber(confirmedRow),
        credentialNo: credential.credentialNo,
        contentHash: rowContentHash(confirmedRow),
        message: `${base.angleName}已验收（凭据 ${credential.credentialNo}），等待地质素描采用`,
      })
      return
    }

    const pendingRow = angleRows.find((row) => row.status === '待确认')
    if (pendingRow) {
      items.push({
        ...base,
        key: `angle-${angle}`,
        state: '待验收',
        photoId: Number(pendingRow.id),
        photoNumber: rowPhotoNumber(pendingRow),
        contentHash: rowContentHash(pendingRow),
        message: `${base.angleName}已提交，正在照片验收中`,
      })
      return
    }

    const stagedRow = angleRows.find((row) => row.status === '草稿')
    if (stagedRow) {
      items.push({
        ...base,
        key: `angle-${angle}`,
        state: '暂存未交',
        photoId: Number(stagedRow.id),
        photoNumber: rowPhotoNumber(stagedRow),
        contentHash: rowContentHash(stagedRow),
        message: `${base.angleName}仅暂存（#${stagedRow.id}），尚未交付，不能当作已采用`,
      })
      return
    }

    items.push({
      ...base,
      key: `angle-${angle}`,
      state: '未交付',
      message: request
        ? `尚缺${base.angleName}，已发起缺角续验请求，可沿原凭据${request.alongCredentialNo ? ` ${request.alongCredentialNo} ` : ''}补录`
        : `尚缺${base.angleName}，请在原组预留位置补录`,
    })
  }

  // 必交的整体、侧向位置始终预留。
  for (const planAngle of group?.angles.filter((item) => item.required) ?? [
    { key: 'overall' as AngleKey, name: ANGLE_NAMES.overall, orientation: '正面全景', subject: `${groupCode || sketchNumber} 整体`, required: true },
    { key: 'side' as AngleKey, name: ANGLE_NAMES.side, orientation: '东侧侧向', subject: `${groupCode || sketchNumber} 侧向`, required: true },
  ]) {
    pushAngleItem(planAngle.key, planAngle, planAngle.subject, planAngle.orientation)
  }

  // 局部/细节照可多张，每张一条待办。
  const detailRows = rows.filter((row) => normalizeAngle(String(row['角度'] ?? row['拍摄方位'] ?? '')) === 'detail')
  for (const row of detailRows) {
    const id = Number(row.id)
    if (seenDetailPhotoIds.has(id)) continue
    const adoption = sketchAdoptions
      .filter((item) => item.angle === 'detail' && (String(item.photoId) === String(id) || item.credentialNo === String(row['凭据编号'] ?? '')))
      .sort((a, b) => b.adoptedAt.localeCompare(a.adoptedAt))[0]
    const credential = credentials.find((cred) => cred.photoId === id)
    const state: TodoState = adoption ? '已采用' : row.status === '已确认' ? '待采用' : row.status === '待确认' ? '待验收' : '暂存未交'
    items.push({
      key: `detail-${id}`,
      angle: 'detail',
      angleName: String(row['角度名称'] ?? '') || ANGLE_NAMES.detail,
      plannedSubject: String(row['拍摄对象'] ?? ''),
      plannedOrientation: String(row['拍摄方位'] ?? ''),
      state,
      photoId: id,
      photoNumber: rowPhotoNumber(row),
      credentialNo: adoption?.credentialNo || credential?.credentialNo || (row.status === '已确认' ? credentialNoFor(row) : undefined),
      adoptionId: adoption?.id,
      contentHash: rowContentHash(row),
      message:
        state === '已采用'
          ? `新增局部角度 #${id} 已被素描采用`
          : state === '待采用'
            ? `新增局部角度 #${id} 已验收，可采用到素描`
            : state === '待验收'
              ? `新增局部角度 #${id} 已提交待验`
              : `更早录下的局部 #${id} 仍在暂存，可继续续验`,
    })
  }

  return items
}

export interface ReconcilePair {
  adoption: AdoptionRecord
  photo?: EntryRow
  credential?: CredentialRecord
  matchedBy: 'credential' | 'photo-id' | 'number-angle-hash' | 'legacy-archive'
}

export interface ReconcileResult {
  ok: boolean
  adoptionTotal: number
  matched: ReconcilePair[]
  archived: AdoptionRecord[]
  pendingCredentials: CredentialRecord[]
  missingAngles: SketchTodoItem[]
}

/** 照片验收清单 与 素描领用清单 对账：采用图片必须两边对得上。 */
export function reconcileLists(
  groups: PhotoGroupPlan[],
  photoRows: EntryRow[],
  credentials: CredentialRecord[],
  adoptions: AdoptionRecord[],
  requests: AngleRequest[],
  sketchNumbers?: string[],
): ReconcileResult {
  const matched: ReconcilePair[] = []
  const archived: AdoptionRecord[] = []

  for (const adoption of mergeAdoptions(adoptions)) {
    const byCredential = adoption.credentialNo ? credentials.find((cred) => cred.credentialNo === adoption.credentialNo) : undefined
    const byPhotoId = adoption.photoId !== undefined ? photoRows.find((row) => String(row.id) === String(adoption.photoId)) : undefined
    const byContent = photoRows.find(
      (row) =>
        rowPhotoNumber(row) === normalizeNumber(adoption.photoNumber) &&
        normalizeAngle(String(row['角度'] ?? row['拍摄方位'] ?? '')) === adoption.angle &&
        (adoption.contentHash ? rowContentHash(row) === adoption.contentHash : true),
    )
    const photo = byPhotoId ?? byContent
    const credential = byCredential ?? (photo && photo.status === '已确认' ? credentials.find((cred) => cred.photoId === Number(photo.id)) : undefined)
    if (byCredential || byPhotoId || byContent) {
      matched.push({
        adoption,
        photo,
        credential,
        matchedBy: byCredential ? 'credential' : byPhotoId ? 'photo-id' : 'number-angle-hash',
      })
    } else {
      // 历史采用记录引用的原图可能已归档：仍保留采用事实，标记为历史归档可追溯。
      archived.push(adoption)
      matched.push({ adoption, matchedBy: 'legacy-archive' })
    }
  }

  const scopeSketches = sketchNumbers?.length ? sketchNumbers : groups.map((group) => group.sketchNumber)
  const missingAngles: SketchTodoItem[] = []
  for (const sketchNumber of scopeSketches) {
    const group = groups.find((item) => item.sketchNumber === sketchNumber)
    missingAngles.push(...buildSketchTodo(group, photoRows, credentials, adoptions, requests, sketchNumber).filter((item) => item.state === '未交付' || item.state === '暂存未交'))
  }

  const adoptedPhotoIds = new Set(matched.map((pair) => pair.photo?.id ?? pair.adoption.photoId).filter((value): value is number | string => value !== undefined).map(String))
  const pendingCredentials = credentials.filter((cred) => !adoptedPhotoIds.has(String(cred.photoId)) && !findAdoptionForCredential(adoptions, { photoId: cred.photoId, credentialNo: cred.credentialNo }))

  return {
    ok: archived.length === 0,
    adoptionTotal: adoptions.length,
    matched,
    archived,
    pendingCredentials,
    missingAngles,
  }
}

/** 生成素描待办的持久化摘要文本（同步到 geo_desc 行的「照片待办」字段）。 */
export function todoSummary(items: SketchTodoItem[]): string {
  return items
    .map((item) => `${item.angleName}：${item.state}`)
    .join('；')
}

<template>
  <section class="page photo-workbench" data-module="photo" data-testid="photo-page">
    <header class="page-head">
      <div>
        <h2>现场拍照</h2>
        <p class="page-desc">
          按照片组（原组）登记整体照、侧向照与局部细节照；同一附件重复提交只记一次，同编号不同内容各自待验；验收凭据供地质素描采用。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn ghost" data-testid="exit-workbench" to="/">退出工作台</RouterLink>
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate()">
          登记照片
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出照片清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <!-- ===================== 照片组（原组）协同看板 ===================== -->
    <div class="group-board" data-testid="photo-groups">
      <article
        v-for="group in groups"
        :id="`photo-group-${group.code}`"
        :key="group.code"
        class="group-card"
        :data-testid="`photo-group-${group.code}`"
        :data-group="group.code"
      >
        <header class="group-head">
          <div>
            <h3 class="group-title" :data-testid="`group-title-${group.code}`">
              照片组 {{ group.code }} · {{ group.name }}
            </h3>
            <p class="group-sub">
              关联地质素描：
              <RouterLink :to="`/geo_desc#sketch-${group.code}`" class="link" :data-testid="`goto-sketch-${group.code}`">
                {{ group.sketchNumber }}
              </RouterLink>
              ｜必交角度：整体照、侧向照；局部/细节照可多张补录
            </p>
          </div>
          <div class="group-progress" :data-testid="`group-progress-${group.code}`" :data-missing="missingAnglesText(group)">
            {{ groupProgressText(group) }}
          </div>
        </header>

        <!-- 缺角续验请求（来自地质素描） -->
        <div
          v-for="req in requestsOf(group.code)"
          :key="req.id"
          class="request-banner"
          :data-testid="`angle-request-${req.id}`"
          :data-status="req.status"
        >
          <span>
            素描待办请求：缺 <strong>{{ req.angleName }}</strong>
            <template v-if="req.alongCredentialNo">，沿原凭据 {{ req.alongCredentialNo }} 续验</template>
            <template v-if="req.status === '已补录'">（已补录到照片 #{{ req.photoId }}）</template>
          </span>
          <button
            v-if="req.status === '待补'"
            class="btn primary small"
            type="button"
            :data-testid="`request-fill-${req.id}`"
            @click="openCreate({ groupCode: group.code, angle: req.angle, requestId: req.id, alongCredentialNo: req.alongCredentialNo })"
          >
            沿原图补录{{ req.angleName }}
          </button>
        </div>

        <!-- 必交角度位置：始终保留，未交付也显示空位 -->
        <div class="slot-grid">
          <div
            v-for="plan in requiredPlans(group)"
            :key="plan.key"
            class="angle-slot"
            :data-testid="`slot-${group.code}-${plan.key}`"
            :data-state="todoOf(group.code, plan.key)?.state ?? '未交付'"
          >
            <div class="slot-head">
              <h4 :data-testid="`slot-name-${group.code}-${plan.key}`">{{ plan.name }}</h4>
              <span
                class="badge"
                :class="`badge-${todoOf(group.code, plan.key)?.state ?? '未交付'}`"
                :data-testid="`slot-state-${group.code}-${plan.key}`"
              >
                {{ todoOf(group.code, plan.key)?.state ?? '未交付' }}
              </span>
            </div>
            <dl class="slot-meta">
              <dt>拍摄对象</dt>
              <dd :data-testid="`slot-subject-${group.code}-${plan.key}`">{{ plan.subject }}</dd>
              <dt>拍摄方位</dt>
              <dd :data-testid="`slot-orientation-${group.code}-${plan.key}`">{{ plan.orientation }}（{{ plan.name }}）</dd>
            </dl>

            <!-- 该角度已登记的照片 -->
            <ul v-if="angleRecords(group.code, plan.key).length" class="slot-records">
              <li
                v-for="rec in angleRecords(group.code, plan.key)"
                :key="rec.id"
                class="slot-record"
                :data-testid="`slot-record-${rec.id}`"
              >
                <span class="rec-no">{{ rec['照片编号'] }}</span>
                <span class="rec-hash" :title="String(rec['附件指纹'] ?? '')">内容 {{ shortHash(String(rec['附件指纹'] ?? '—')) }}</span>
                <span class="badge" :class="`badge-${rec.status === '已确认' ? '已验收' : rec.status === '待确认' ? '待验收' : '暂存'}`">
                  {{ rec.status }}
                </span>
                <span v-if="isAdopted(rec)" class="badge badge-已采用" :data-testid="`slot-adopted-${rec.id}`">素描已采用</span>
                <span v-if="rec['同号不同内容']" class="badge badge-variant">同号异内容·独立待验</span>
              </li>
            </ul>

            <!-- 尚未交付：留出位置，不把暂存角度当已采用 -->
            <div
              v-if="!angleRecords(group.code, plan.key).length"
              class="slot-empty"
              :data-testid="`slot-empty-${group.code}-${plan.key}`"
            >
              尚未交付{{ plan.name }}，补录位置已预留
            </div>
            <div v-else-if="!hasDeliveredAngle(group.code, plan.key)" class="slot-empty soft">
              已有暂存记录但尚未提交验收，角度仍算欠交
            </div>

            <div class="slot-actions">
              <label class="file-pick">
                <span>选择{{ plan.name }}附件</span>
                <input
                  type="file"
                  accept="image/*"
                  :data-testid="`slot-file-${group.code}-${plan.key}`"
                  @change="onSlotFileChange(group.code, plan.key, $event)"
                />
              </label>
              <button
                class="btn small"
                type="button"
                :data-testid="`slot-staged-${group.code}-${plan.key}`"
                @click="submitSlot(group, plan.key, false)"
              >
                保存暂存
              </button>
              <button
                class="btn primary small"
                type="button"
                :data-testid="`slot-submit-${group.code}-${plan.key}`"
                @click="submitSlot(group, plan.key, true)"
              >
                提交待验
              </button>
              <button
                class="link"
                type="button"
                :data-testid="`slot-open-${group.code}-${plan.key}`"
                @click="openCreate({ groupCode: group.code, angle: plan.key })"
              >
                表单补录
              </button>
            </div>
            <p
              v-if="slotMessages[slotKey(group.code, plan.key)]"
              class="slot-message"
              role="status"
              :data-testid="`slot-message-${group.code}-${plan.key}`"
            >
              {{ slotMessages[slotKey(group.code, plan.key)] }}
            </p>
          </div>
        </div>

        <!-- 局部 / 细节照（可多张；含更早暂存的那张） -->
        <div class="detail-board">
          <div class="detail-head">
            <h4>局部 / 细节照（同组可多张，同编号不同内容各自待验）</h4>
            <button class="btn primary small" type="button" :data-testid="`add-detail-${group.code}`" @click="openCreate({ groupCode: group.code, angle: 'detail' })">
              用本组编号补一张局部照
            </button>
          </div>
          <ul class="detail-list">
            <li
              v-for="rec in detailRecords(group.code)"
              :key="rec.id"
              class="detail-card"
              :data-testid="`detail-record-${rec.id}`"
              :data-status="String(rec.status)"
            >
              <div class="detail-thumb">
                <span class="thumb-placeholder">局部照</span>
                <img
                  v-if="rec['附件预览']"
                  :src="String(rec['附件预览'])"
                  :alt="`${rec['照片编号']} 局部照`"
                  @error="hideBrokenThumb"
                />
              </div>
              <div class="detail-info">
                <p class="detail-line">
                  <strong :data-testid="`detail-no-${rec.id}`">{{ rec['照片编号'] }}</strong>
                  <span class="badge" :class="`badge-${rec.status === '已确认' ? '已验收' : rec.status === '待确认' ? '待验收' : '暂存'}`">{{ rec.status }}</span>
                  <span v-if="isAdopted(rec)" class="badge badge-已采用">素描已采用</span>
                  <span v-if="rec['同号不同内容']" class="badge badge-variant">同号异内容 V{{ rec['同号序号'] }}</span>
                </p>
                <p class="detail-meta">{{ rec['拍摄对象'] }} ｜ {{ rec['拍摄方位'] }}</p>
                <p class="detail-meta">附件：{{ String(rec['附件名'] ?? '未命名附件') }} ｜ 指纹 {{ shortHash(String(rec['附件指纹'] ?? '—')) }}</p>
                <p v-if="rec['凭据编号']" class="detail-meta">验收凭据：<span :data-testid="`credential-no-${rec.id}`">{{ rec['凭据编号'] }}</span></p>
                <p v-if="rec['附注']" class="detail-note">{{ rec['附注'] }}</p>
                <div class="row-actions">
                  <button
                    v-if="rec.status === '草稿'"
                    class="link"
                    type="button"
                    :data-testid="`detail-resume-${rec.id}`"
                    @click="resumeStaged(rec)"
                  >
                    续交提交
                  </button>
                  <button
                    v-if="rec.status === '待确认'"
                    class="link"
                    type="button"
                    :data-testid="`detail-confirm-${rec.id}`"
                    @click="confirmPhoto(rec)"
                  >
                    照片确认（签发凭据）
                  </button>
                  <RouterLink class="link" :to="`/geo_desc#sketch-${group.code}`">去地质素描采用</RouterLink>
                </div>
              </div>
            </li>
            <li v-if="!detailRecords(group.code).length" class="empty-state">还没有局部/细节照，可点右上角按钮补录。</li>
          </ul>
        </div>

        <!-- 对账条 -->
        <div class="reconcile-strip" data-testid="photo-reconcile" :data-ok="String(reconcile?.ok ?? false)">
          <span>
            照片验收清单 ↔ 素描领用清单：采用图片
            <strong :data-testid="`reconcile-matched-${group.code}`">{{ matchedForGroup(group.code).length }}</strong>
            条对得上（台账共 {{ adoptions.length }} 条），待采用凭据 {{ pendingForGroup(group.code).length }} 张
          </span>
          <button class="btn small" type="button" data-testid="reconcile-photo" @click="reload">重新核对并恢复</button>
        </div>

        <footer class="group-foot">
          <button class="btn ghost small danger" type="button" data-testid="reset-p20-scenario" @click="resetScenario">
            重置 P20 验收场景
          </button>
          <span>数据保存在本机浏览器 localStorage，关闭页面/浏览器后重开仍在</span>
        </footer>
      </article>
    </div>

    <!-- ===================== 照片验收清单（凭据视角） ===================== -->
    <h3 class="section-title">照片验收清单（凭据）</h3>
    <div class="table-scroll">
      <table class="data-table" data-testid="photo-acceptance-list">
        <thead>
          <tr>
            <th>照片记录</th>
            <th>照片编号</th>
            <th>照片组</th>
            <th>角度/方位</th>
            <th>附件内容指纹</th>
            <th>验收状态</th>
            <th>验收凭据</th>
            <th>素描采用</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="rec in acceptanceRecords" :key="`acc-${rec.id}`" :data-testid="`accept-row-${rec.id}`">
            <td>#{{ rec.id }}</td>
            <td>{{ rec['照片编号'] }}</td>
            <td>{{ rec['组编号'] || '—' }}</td>
            <td>{{ rec['角度名称'] || rec['拍摄方位'] }}</td>
            <td class="hash-cell" :title="String(rec['附件指纹'] ?? '')">{{ shortHash(String(rec['附件指纹'] ?? '—')) }}</td>
            <td>{{ rec.status }}</td>
            <td :data-testid="`accept-credential-${rec.id}`">{{ rec['凭据编号'] || (rec.status === '已确认' ? '待签发' : '—') }}</td>
            <td>
              <span v-if="adoptionOf(rec)" class="badge badge-已采用" :data-testid="`accept-adopted-${rec.id}`">
                已采用（{{ adoptionOf(rec)!.id }}）
              </span>
              <span v-else-if="rec.status === '已确认'" class="badge badge-待采用">已验收·待素描采用</span>
              <span v-else>—</span>
            </td>
          </tr>
          <tr v-if="!acceptanceRecords.length">
            <td colspan="8" class="empty-state">暂无带附件凭据的照片，先在 P20 原组登记一张。</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- ===================== 原有全量登记表（保留通用操作） ===================== -->
    <h3 class="section-title">全部照片登记</h3>
    <form class="filter-bar" @submit.prevent="reloadTable">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in tableRows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runRowAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!tableRows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span
        v-if="pageMessage"
        class="page-status"
        :class="pageMessageKind === 'error' ? 'error-text' : 'ok-text'"
        role="status"
        data-testid="page-message"
      >{{ pageMessage }}</span>
    </footer>

    <!-- ===================== 登记 / 补交弹窗 ===================== -->
    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal wide" @submit.prevent="submitModal(true)">
        <h3>登记照片 / 同组补交</h3>
        <div class="modal-grid">
          <label class="create-field">
            <span>照片编号（同编号可对应多张不同内容照片）</span>
            <input v-model="form['照片编号']" data-testid="create-照片编号" required placeholder="例如 P20" />
          </label>
          <label class="create-field">
            <span>拍摄时间</span>
            <input v-model="form['拍摄时间']" data-testid="create-拍摄时间" required placeholder="2026-12-04" />
          </label>
          <label class="create-field">
            <span>拍摄对象</span>
            <input v-model="form['拍摄对象']" data-testid="create-拍摄对象" required />
          </label>
          <label class="create-field">
            <span>拍摄方位 / 角度说明</span>
            <input v-model="form['拍摄方位']" data-testid="create-拍摄方位" list="angle-orientation-list" />
            <datalist id="angle-orientation-list">
              <option value="整体照（正面全景）"></option>
              <option value="侧向照（东侧侧向）"></option>
              <option value="局部照（局部特写）"></option>
            </datalist>
          </label>
          <label class="create-field">
            <span>负责人</span>
            <input v-model="form['负责人']" data-testid="create-负责人" />
          </label>
          <label class="create-field">
            <span>附注</span>
            <input v-model="form['附注']" data-testid="create-附注" />
          </label>
          <label class="create-field">
            <span>照片组（原组编号）</span>
            <input v-model="form['组编号']" data-testid="create-组编号" list="group-code-list" placeholder="P20" />
            <datalist id="group-code-list">
              <option v-for="group in groups" :key="group.code" :value="group.code"></option>
            </datalist>
          </label>
          <label class="create-field">
            <span>角度类别</span>
            <select v-model="form['角度']" data-testid="create-角度">
              <option value="overall">整体照</option>
              <option value="side">侧向照</option>
              <option value="detail">局部照</option>
            </select>
          </label>
          <label class="create-field span-2">
            <span>附件（选择实际图片；相同文件+相同编号只记一次，不同文件同编号另立待验）</span>
            <input type="file" accept="image/*" data-testid="create-attachment" @change="onModalFileChange" />
          </label>
        </div>
        <p class="fingerprint-line" data-testid="attachment-fingerprint">
          <template v-if="modalHash">附件内容指纹：{{ modalHash }}（{{ modalFileName }}）</template>
          <template v-else>未选择附件时将按编号/角度/时间生成内容标识；建议选择真实图片附件</template>
        </p>
        <p v-if="intakeMessage" class="intake-message" :data-kind="intakeMessage.kind" role="status" data-testid="intake-message">
          {{ intakeMessage.text }}
        </p>
        <div class="page-actions modal-actions">
          <button class="btn" type="button" data-testid="cancel-create" @click="showCreate = false">取消</button>
          <button class="btn" type="button" data-testid="save-staged" :disabled="creating" @click="submitModal(false)">
            保存暂存
          </button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记并提交验收' }}
          </button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'

import {
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import {
  confirmPhotoRecord,
  getWorkflowSnapshot,
  intakePhoto,
  readAttachment,
  recoverWorkflow,
  resetPhotoScenario,
  submitPhotoRecord,
  type WorkflowSnapshot,
} from '@/api/photo-workflow'
import type { EntryRow } from '@/data/types'
import {
  ANGLE_NAMES,
  type AngleKey,
  type PhotoGroupPlan,
  type PhotoIntakeInput,
} from '@/domain/photo-workflow'

const meta = moduleMeta('photo')
const filterFields = meta.fields.slice(0, 3)
const route = useRoute()

const snapshot = ref<WorkflowSnapshot | null>(null)
const tableRows = ref<EntryRow[]>([])
const total = ref(0)
const filters = ref<Record<string, string>>({})
const pageMessage = ref('')
const pageMessageKind = ref<'ok' | 'error'>('ok')

const showCreate = ref(false)
const creating = ref(false)
const form = reactive<Record<string, string>>({})
const modalFile = ref<File | null>(null)
const modalHash = ref('')
const modalDataUrl = ref('')
const modalFileName = ref('')
const intakeMessage = ref<{ kind: 'ok' | 'dup' | 'variant' | 'error'; text: string } | null>(null)
const modalPreset = ref<{ requestId?: string; alongCredentialNo?: string }>({})

const slotFiles = reactive<Record<string, File | null>>({})
const slotMessages = reactive<Record<string, string>>({})

const groups = computed<PhotoGroupPlan[]>(() => snapshot.value?.groups ?? [])
const adoptions = computed(() => snapshot.value?.adoptions ?? [])
const reconcile = computed(() => snapshot.value?.reconcile)

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: tableRows.value.filter((row) => row.status === meta.statuses[1]).length },
  { label: meta.metrics[2], value: tableRows.value.filter((row) => row.status === '已确认').length },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: tableRows.value.filter((row) => String(row.status) === status).length,
  })),
)

function shortHash(hash: string): string {
  if (!hash || hash === '—') return '—'
  return hash.length > 12 ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : hash
}

/** 附件预览解码失败（例如非图片字节）时回退到占位块，不显示裂图。 */
function hideBrokenThumb(event: Event) {
  const img = event.target as HTMLImageElement
  img.style.display = 'none'
}

function slotKey(groupCode: string, angle: AngleKey): string {
  return `${groupCode}:${angle}`
}

function requiredPlans(group: PhotoGroupPlan) {
  return group.angles.filter((angle) => angle.required)
}

function todoOf(groupCode: string, angle: AngleKey) {
  return snapshot.value?.todos[groupCode]?.find((item) => item.key === `angle-${angle}`)
}

function recordsOfGroup(groupCode: string): EntryRow[] {
  return (snapshot.value?.photoRows ?? []).filter((row) => String(row['组编号'] ?? '') === groupCode)
}

function angleRecords(groupCode: string, angle: AngleKey): EntryRow[] {
  return recordsOfGroup(groupCode).filter(
    (row) => String(row['角度'] ?? '') === angle || (!row['角度'] && String(row['拍摄方位'] ?? '').includes(ANGLE_NAMES[angle])),
  )
}

function detailRecords(groupCode: string): EntryRow[] {
  return recordsOfGroup(groupCode)
    .filter((row) => String(row['角度'] ?? 'detail') === 'detail')
    .sort((a, b) => Number(a.id) - Number(b.id))
}

function hasDeliveredAngle(groupCode: string, angle: AngleKey): boolean {
  return angleRecords(groupCode, angle).some((row) => row.status === '待确认' || row.status === '已确认')
}

function isAdopted(row: EntryRow): boolean {
  return adoptions.value.some(
    (adoption) =>
      String(adoption.photoId ?? '') === String(row.id) ||
      (!!row['凭据编号'] && adoption.credentialNo === String(row['凭据编号'])),
  )
}

function adoptionOf(row: EntryRow) {
  return adoptions.value.find(
    (adoption) =>
      String(adoption.photoId ?? '') === String(row.id) ||
      (!!row['凭据编号'] && adoption.credentialNo === String(row['凭据编号'])),
  )
}

function requestsOf(groupCode: string) {
  return (snapshot.value?.requests ?? []).filter((req) => req.groupCode === groupCode)
}

function groupProgressText(group: PhotoGroupPlan): string {
  const required = requiredPlans(group)
  const adopted = required.filter((plan) => todoOf(group.code, plan.key)?.state === '已采用').length
  const delivered = required.filter((plan) => hasDeliveredAngle(group.code, plan.key)).length
  const missing = required
    .filter((plan) => todoOf(group.code, plan.key)?.state === '未交付' || todoOf(group.code, plan.key)?.state === '暂存未交')
    .map((plan) => plan.name)
  return `必交角度 ${delivered}/${required.length} 已交，${adopted}/${required.length} 已被素描采用${missing.length ? `；还欠：${missing.join('、')}` : '；两种角度位置均已留痕'}`
}

function missingAnglesText(group: PhotoGroupPlan): string {
  return requiredPlans(group)
    .filter((plan) => todoOf(group.code, plan.key)?.state === '未交付' || todoOf(group.code, plan.key)?.state === '暂存未交')
    .map((plan) => plan.name)
    .join(',')
}

const acceptanceRecords = computed<EntryRow[]>(() =>
  (snapshot.value?.photoRows ?? [])
    .filter((row) => row['附件指纹'] || row['组编号'] || row['角度'])
    .sort((a, b) => Number(b.id) - Number(a.id)),
)

function matchedForGroup(groupCode: string) {
  return (reconcile.value?.matched ?? []).filter(
    (pair) => pair.adoption.groupCode === groupCode || pair.photo?.['组编号'] === groupCode,
  )
}

function pendingForGroup(groupCode: string) {
  return (reconcile.value?.pendingCredentials ?? []).filter((cred) => cred.groupCode === groupCode)
}

/* ---------------- 数据加载 ---------------- */

let requestNumber = 0
async function reloadTable() {
  await reload()
}

async function reload() {
  const current = ++requestNumber
  try {
    recoverWorkflow()
    if (current !== requestNumber) return
    snapshot.value = getWorkflowSnapshot()
    const payload = await listEntries('photo', filters.value)
    if (current !== requestNumber) return
    tableRows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) {
      pageMessageKind.value = 'error'
      pageMessage.value = error instanceof Error ? error.message : '照片数据读取失败'
    }
  }
}

function flashPage(message: string, kind: 'ok' | 'error' = 'ok') {
  pageMessageKind.value = kind
  pageMessage.value = message
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    flashPage(error instanceof Error ? error.message : '导出失败', 'error')
  }
}

/* ---------------- 弹窗登记 ---------------- */

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function openCreate(preset?: { groupCode?: string; angle?: AngleKey | string; requestId?: string; alongCredentialNo?: string }) {
  for (const field of meta.fields) form[field] = ''
  const defaultGroup = preset?.groupCode ?? (groups.value.length === 1 ? groups.value[0].code : '')
  form['组编号'] = defaultGroup
  // 从原组/缺角请求进入时，编号默认沿用原组编号，保证「相同编号」续交自然成立（仍可改写）。
  if (preset?.groupCode) form['照片编号'] = preset.groupCode
  const angle = preset?.angle ?? 'overall'
  form['角度'] = angle
  const group = groups.value.find((item) => item.code === form['组编号'])
  const plan = group?.angles.find((item) => item.key === angle)
  form['拍摄时间'] = today()
  if (plan) {
    form['拍摄对象'] = plan.subject
    form['拍摄方位'] = `${plan.name}（${plan.orientation}）`
  } else {
    form['拍摄方位'] = ANGLE_NAMES[angle as AngleKey] ?? String(angle)
  }
  modalFile.value = null
  modalHash.value = ''
  modalDataUrl.value = ''
  modalFileName.value = ''
  intakeMessage.value = null
  modalPreset.value = { requestId: preset?.requestId, alongCredentialNo: preset?.alongCredentialNo }
  showCreate.value = true
}

async function onModalFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  modalFile.value = file
  modalHash.value = ''
  modalDataUrl.value = ''
  modalFileName.value = file?.name ?? ''
  if (file) {
    try {
      const attachment = await readAttachment(file)
      modalHash.value = attachment.hash
      modalDataUrl.value = attachment.dataUrl
    } catch (error) {
      intakeMessage.value = { kind: 'error', text: error instanceof Error ? error.message : '附件读取失败' }
    }
  }
}

async function submitModal(submitForReview: boolean) {
  if (!form['照片编号']?.trim()) {
    intakeMessage.value = { kind: 'error', text: '请填写照片编号' }
    return
  }
  creating.value = true
  intakeMessage.value = null
  try {
    let hash = modalHash.value
    let dataUrl = modalDataUrl.value
    let fileName = modalFileName.value
    if (modalFile.value && !hash) {
      const attachment = await readAttachment(modalFile.value)
      hash = attachment.hash
      dataUrl = attachment.dataUrl
      fileName = attachment.name
    }
    const input: PhotoIntakeInput = {
      photoNumber: form['照片编号'],
      takenAt: form['拍摄时间'] || today(),
      subject: form['拍摄对象'],
      orientation: form['拍摄方位'],
      owner: form['负责人'],
      note: form['附注'],
      groupCode: form['组编号'],
      angle: form['角度'],
      fileName,
      contentHash: hash || undefined,
      imageDataUrl: dataUrl || undefined,
      submit: submitForReview,
      requestId: modalPreset.value.requestId,
      alongCredentialNo: modalPreset.value.alongCredentialNo,
    }
    const result = intakePhoto(input)
    if (!result.ok) {
      intakeMessage.value = { kind: 'error', text: result.message }
      return
    }
    intakeMessage.value = {
      kind: result.duplicated ? 'dup' : result.variant ? 'variant' : 'ok',
      text: result.message,
    }
    if (!result.duplicated) showCreate.value = false
    await reload()
    flashPage(result.message, result.ok ? 'ok' : 'error')
  } catch (error) {
    intakeMessage.value = { kind: 'error', text: error instanceof Error ? error.message : '登记失败' }
    flashPage(error instanceof Error ? error.message : '登记失败', 'error')
  } finally {
    creating.value = false
  }
}

/* ---------------- 槽位内联提交 ---------------- */

function onSlotFileChange(groupCode: string, angle: AngleKey, event: Event) {
  const input = event.target as HTMLInputElement
  slotFiles[slotKey(groupCode, angle)] = input.files?.[0] ?? null
  slotMessages[slotKey(groupCode, angle)] = ''
}

async function submitSlot(group: PhotoGroupPlan, angle: AngleKey, submit: boolean) {
  const key = slotKey(group.code, angle)
  const plan = group.angles.find((item) => item.key === angle)
  const todo = todoOf(group.code, angle)
  const file = slotFiles[key] ?? null
  let hash = ''
  let dataUrl = ''
  let fileName = ''
  if (file) {
    try {
      const attachment = await readAttachment(file)
      hash = attachment.hash
      dataUrl = attachment.dataUrl
      fileName = attachment.name
    } catch (error) {
      slotMessages[key] = error instanceof Error ? error.message : '附件读取失败'
      return
    }
  }
  const result = intakePhoto({
    photoNumber: group.code,
    takenAt: today(),
    subject: plan?.subject ?? `${group.code} ${ANGLE_NAMES[angle]}`,
    orientation: plan ? `${plan.name}（${plan.orientation}）` : ANGLE_NAMES[angle],
    owner: '现场经办',
    groupCode: group.code,
    angle,
    fileName: fileName || file?.name,
    contentHash: hash || undefined,
    imageDataUrl: dataUrl || undefined,
    submit,
    requestId: todo?.requestId,
    alongCredentialNo: todo?.requestAlongCredentialNo,
  })
  slotMessages[key] = result.message
  await reload()
  if (!result.ok) flashPage(result.message, 'error')
  else flashPage(result.message)
}

/* ---------------- 记录动作 ---------------- */

async function resumeStaged(row: EntryRow) {
  const result = submitPhotoRecord(Number(row.id))
  await reload()
  flashPage(result.message, result.ok ? 'ok' : 'error')
}

async function confirmPhoto(row: EntryRow) {
  const result = confirmPhotoRecord(Number(row.id))
  await reload()
  flashPage(result.message, result.ok ? 'ok' : 'error')
}

async function runRowAction(action: string, row: EntryRow) {
  try {
    let message = ''
    let ok = true
    if (action === '照片确认') {
      const result = confirmPhotoRecord(Number(row.id))
      ok = result.ok
      message = result.message
    } else if (action === '提交确认') {
      const result = submitPhotoRecord(Number(row.id))
      ok = result.ok
      message = result.message
    } else {
      const result = await applyAction(meta.key, Number(row.id), action)
      ok = result.ok
      message = result.message
    }
    await reload()
    flashPage(message, ok ? 'ok' : 'error')
  } catch (error) {
    flashPage(error instanceof Error ? error.message : '操作失败', 'error')
  }
}

function resetScenario() {
  resetPhotoScenario()
  for (const key of Object.keys(slotFiles)) delete slotFiles[key]
  for (const key of Object.keys(slotMessages)) delete slotMessages[key]
  void reload().then(() => flashPage('已重置回 P20 验收场景初始数据'))
}

onMounted(async () => {
  await reload()
  await nextTick()
  if (route.hash) {
    const el = document.getElementById(route.hash.slice(1))
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
})
</script>

<style scoped>
.group-board { display: flex; flex-direction: column; gap: 14px; margin: 14px 0 22px; }
.group-card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 18px; box-shadow: 0 1px 2px rgb(16 24 40 / 4%); }
.group-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.group-title { margin: 0; font-size: 18px; }
.group-sub { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
.group-progress { background: #eef5ef; border: 1px solid #cfe0d3; color: #1d4b38; border-radius: 999px; padding: 8px 14px; font-size: 13px; font-weight: 600; max-width: 520px; }
.request-banner { display: flex; justify-content: space-between; gap: 12px; align-items: center; flex-wrap: wrap; margin-top: 12px; padding: 10px 14px; background: #fff7e8; border: 1px solid #f0d9a8; border-radius: 8px; font-size: 13px; }
.request-banner[data-status='已补录'] { background: #eef7f0; border-color: #c4dfcb; }
.slot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; margin-top: 14px; }
.angle-slot { border: 1px dashed #b9c8bf; border-radius: 10px; padding: 14px; background: #fafdfb; display: flex; flex-direction: column; gap: 8px; }
.angle-slot[data-state='已采用'] { border-style: solid; border-color: #9cc7ab; background: #f2f9f4; }
.angle-slot[data-state='未交付'] { border-color: #d8a2a2; background: #fdf7f7; }
.slot-head { display: flex; justify-content: space-between; align-items: center; }
.slot-head h4 { margin: 0; font-size: 15px; }
.slot-meta { display: grid; grid-template-columns: 64px 1fr; gap: 2px 8px; margin: 0; font-size: 12px; }
.slot-meta dt { color: var(--muted); }
.slot-meta dd { margin: 0; }
.slot-records { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.slot-record { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; background: #fff; border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font-size: 12px; }
.rec-no { font-weight: 700; font-family: 'IBM Plex Mono', monospace; }
.rec-hash { color: var(--muted); font-family: monospace; }
.slot-empty { font-size: 12px; color: #9a4b4b; background: #fbeeee; border-radius: 6px; padding: 8px; }
.slot-empty.soft { color: #8a6d1d; background: #fbf5e3; }
.slot-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: auto; }
.file-pick { display: inline-flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
.file-pick input { font-size: 12px; max-width: 220px; }
.slot-message { margin: 0; font-size: 12px; color: #1d4b38; background: #eef5ef; border-radius: 6px; padding: 6px 8px; }
.btn.small { min-height: 32px; padding: 4px 10px; font-size: 12px; }
.badge { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 11px; font-weight: 600; white-space: nowrap; background: #eef2f7; color: #475569; }
.badge-已采用 { background: #dcefe2; color: #17603a; }
.badge-已验收 { background: #dce9cc; color: #3a5a16; }
.badge-待采用 { background: #e3edfb; color: #1f4e9c; }
.badge-待验收 { background: #fdf0d5; color: #8a5a00; }
.badge-暂存 { background: #eceff3; color: #52606d; }
.badge-未交付 { background: #f7e2e2; color: #9b2c2c; }
.badge-暂存未交 { background: #f3ead2; color: #7a5b12; }
.badge-variant { background: #f3e8fd; color: #6b21a8; }
.detail-board { margin-top: 16px; border-top: 1px solid var(--border); padding-top: 14px; }
.detail-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.detail-head h4 { margin: 0; font-size: 15px; }
.detail-list { list-style: none; margin: 12px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 12px; }
.detail-card { display: flex; gap: 12px; border: 1px solid var(--border); border-radius: 10px; padding: 12px; background: #fff; }
.detail-thumb { position: relative; width: 88px; height: 88px; flex: 0 0 88px; border-radius: 8px; overflow: hidden; background: #e6ede7; display: grid; place-items: center; }
.detail-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.thumb-placeholder { font-size: 12px; color: var(--muted); }
.detail-info { min-width: 0; flex: 1; }
.detail-line { margin: 0 0 4px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; }
.detail-meta { margin: 2px 0; font-size: 12px; color: var(--muted); word-break: break-all; }
.detail-note { margin: 4px 0; font-size: 12px; color: #344e40; }
.reconcile-strip { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 16px; padding: 10px 14px; border-radius: 8px; background: #f1f6f2; border: 1px solid #cfdbd5; font-size: 13px; }
.group-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 14px; font-size: 12px; color: var(--muted); }
.danger { color: #b42318; border-color: #e4b4b0; }
.section-title { margin: 22px 0 10px; font-size: 17px; }
.hash-cell { font-family: monospace; font-size: 12px; }
.modal.wide { width: min(860px, 100%); }
.modal-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.create-field.span-2 { grid-column: 1 / -1; }
.fingerprint-line { font-size: 12px; color: var(--muted); font-family: monospace; word-break: break-all; }
.intake-message { border-radius: 8px; padding: 10px 12px; font-size: 13px; margin: 8px 0; }
.intake-message[data-kind='ok'] { background: #eef7f0; color: #17603a; border: 1px solid #c4dfcb; }
.intake-message[data-kind='dup'] { background: #e8f0fe; color: #1f4e9c; border: 1px solid #bcd2f7; }
.intake-message[data-kind='variant'] { background: #f6ecfd; color: #6b21a8; border: 1px solid #ddc4f7; }
.intake-message[data-kind='error'] { background: #fdecec; color: #b42318; border: 1px solid #f0c4c0; }
.modal-actions { justify-content: flex-end; }
.ok-text { color: #17603a; font-weight: 600; }
@media (max-width: 720px) {
  .modal-grid { grid-template-columns: 1fr; }
  .detail-list { grid-template-columns: 1fr; }
}
</style>

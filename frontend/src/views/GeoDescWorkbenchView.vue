<template>
  <section class="page geo-workbench" data-module="geo_desc" data-testid="geo-page">
    <header class="page-head">
      <div>
        <h2>地质素描</h2>
        <p class="page-desc">
          地质素描凭照片验收凭据领用原组整体照、侧向照与局部细节照；照片采用结果同步到素描待办，验收清单与领用清单按采用图片对账，历史采用记录可兼容恢复。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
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

    <!-- ===================== 素描照片领用 / 采用协同面板 ===================== -->
    <div class="geo-photo-panel" data-testid="geo-photo-workflow">
      <article
        v-for="group in groups"
        :id="`sketch-${group.code}`"
        :key="group.code"
        class="sketch-panel"
        :data-testid="`sketch-panel-${group.code}`"
        :data-sketch="group.sketchNumber"
      >
        <header class="sketch-head">
          <div>
            <h3 class="sketch-title" :data-testid="`sketch-title-${group.code}`">
              地质素描 {{ group.sketchNumber }} · 照片领用清单
            </h3>
            <p class="sketch-sub">原组 {{ group.code }} ｜ 必交：{{ requiredNames(group) }} ｜ 局部/细节照随验收新增</p>
          </div>
          <button class="btn" type="button" data-testid="recover-geo-workflow" @click="recoverWorkflowAndReload">
            中断恢复 / 重新核对
          </button>
        </header>

        <p class="sync-status" :data-testid="`todo-sync-status-${group.code}`" v-text="syncStatusText(group.code)"></p>

        <div class="sketch-cols">
          <section class="todo-col">
            <h4>素描待办（采用结果同步）</h4>
            <ul class="todo-list" :data-testid="`sketch-todo-${group.code}`">
              <li
                v-for="item in todosOf(group.code)"
                :key="item.key"
                class="todo-item"
                :data-testid="`todo-${group.code}-${item.key}`"
                :data-state="item.state"
              >
                <div class="todo-line">
                  <span class="todo-angle">{{ item.angleName }}</span>
                  <span class="badge" :class="`badge-${item.state}`">{{ item.state }}</span>
                </div>
                <p class="todo-msg">{{ item.message }}</p>
                <div class="todo-actions">
                  <button
                    v-if="item.state === '未交付'"
                    class="btn primary small"
                    type="button"
                    :data-testid="`request-angle-${group.code}-${item.angle}`"
                    @click="issueRequest(group, item)"
                  >
                    发起缺角续验（沿原图）
                  </button>
                  <RouterLink class="link" :to="`/photo#photo-group-${group.code}`">去现场拍照补录</RouterLink>
                </div>
              </li>
            </ul>
          </section>

          <section class="requisition-col">
            <h4>照片领用清单（对应照片验收清单的采用图片）</h4>
            <div class="table-scroll">
              <table class="data-table requisition-table" :data-testid="`sketch-requisition-${group.code}`">
                <thead>
                  <tr>
                    <th>角度/方位</th>
                    <th>照片编号</th>
                    <th>验收凭据</th>
                    <th>验收/采用</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="item in todosOf(group.code)" :key="`req-${item.key}`" :data-testid="`requisition-row-${group.code}-${item.key}`">
                    <td>
                      <div class="req-angle">{{ item.angleName }}</div>
                      <div class="req-orient">{{ item.plannedOrientation }}</div>
                    </td>
                    <td>{{ item.photoNumber || '—' }}</td>
                    <td class="hash-cell">{{ item.credentialNo || '—' }}</td>
                    <td>
                      <span v-if="item.state === '已采用'" class="badge badge-已采用" :data-testid="`adopted-badge-${item.adoptionId}`">
                        已采用
                      </span>
                      <span v-else-if="item.state === '待采用'" class="badge badge-待采用">已验收待采用</span>
                      <span v-else-if="item.state === '待验收'" class="badge badge-待验收">待验收</span>
                      <span v-else-if="item.state === '暂存未交'" class="badge badge-暂存">暂存未交</span>
                      <span v-else class="badge badge-未交付">未交付</span>
                    </td>
                    <td class="row-actions">
                      <button
                        v-if="item.state === '待采用' && item.photoId"
                        class="link adopt-btn"
                        type="button"
                        :data-testid="`adopt-photo-${item.photoId}`"
                        @click="adoptItem(group, item)"
                      >
                        采用照片
                      </button>
                      <span v-else-if="item.state === '已采用'" class="adopt-done">同一采用事实已留存</span>
                      <span v-else>—</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="reconcile-line" :data-testid="`geo-reconcile-${group.code}`">
              对账：采用记录 {{ adoptionsFor(group).length }} 条，与照片验收清单对得上
              {{ matchedFor(group).length }} 条；历史归档 {{ archivedFor(group).length }} 条（兼容保留）。
            </p>
          </section>
        </div>

        <section class="ledger-col">
          <h4>照片采用记录（本次 + 历史兼容）</h4>
          <ul class="ledger-list" :data-testid="`adoption-ledger-${group.code}`">
            <li
              v-for="adoption in adoptionsFor(group)"
              :key="adoption.id"
              class="ledger-item"
              :data-testid="`adoption-record-${adoption.id}`"
              :data-schema="adoption.schema"
            >
              <span class="badge" :class="adoption.schema === 'legacy' ? 'badge-legacy' : 'badge-已采用'">
                {{ adoption.schema === 'legacy' ? '历史采用记录·已兼容' : '验收凭据采用' }}
              </span>
              <strong>{{ adoption.sketchNumber }}</strong>
              <span>{{ adoption.photoNumber }} · {{ adoption.angleName }}</span>
              <span class="hash-cell">凭据 {{ adoption.credentialNo || '—' }}</span>
              <span class="hash-cell">指纹 {{ shortHash(adoption.contentHash || '—') }}</span>
              <span class="ledger-time">{{ formatTime(adoption.adoptedAt) }}</span>
              <span class="ledger-source">来源：{{ adoption.source }}</span>
            </li>
            <li v-if="!adoptionsFor(group).length" class="empty-state">
              暂无采用记录：先在现场拍照完成照片确认，再回到这里点「采用照片」。
            </li>
          </ul>
        </section>

        <p v-if="actionMessage" class="action-message" role="status" data-testid="geo-action-message">{{ actionMessage }}</p>
      </article>
    </div>

    <!-- ===================== 原有地质素描登记表 ===================== -->
    <form class="filter-bar" @submit.prevent="reload">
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
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import {
  adoptPhoto,
  getWorkflowSnapshot,
  recoverWorkflow,
  requestAngle,
  type WorkflowSnapshot,
} from '@/api/photo-workflow'
import type { EntryRow } from '@/data/types'
import type { PhotoGroupPlan, SketchTodoItem } from '@/domain/photo-workflow'

const props = defineProps<{ moduleKey?: string }>()
const meta = moduleMeta(props.moduleKey ?? 'geo_desc')
const filterFields = meta.fields.slice(0, 3)
const route = useRoute()

const snapshot = ref<WorkflowSnapshot | null>(null)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const actionMessage = ref('')
const filters = ref<Record<string, string>>({})
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

const groups = computed<PhotoGroupPlan[]>(() => snapshot.value?.groups ?? [])
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  { label: meta.metrics[2], value: rows.value.filter((row) => row.status === '已确认').length },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function shortHash(hash?: string): string {
  if (!hash || hash === '—') return '—'
  return hash.length > 14 ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : hash
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.toLocaleDateString('zh-CN')} ${date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
}

function requiredNames(group: PhotoGroupPlan): string {
  return group.angles.filter((angle) => angle.required).map((angle) => angle.name).join('、')
}

function todosOf(groupCode: string): SketchTodoItem[] {
  return snapshot.value?.todos[groupCode] ?? []
}

function adoptionsFor(group: PhotoGroupPlan) {
  return (snapshot.value?.adoptions ?? []).filter(
    (item) =>
      item.sketchNumber === group.sketchNumber ||
      (!!group.code && item.groupCode === group.code),
  )
}

function matchedFor(group: PhotoGroupPlan) {
  return (snapshot.value?.reconcile.matched ?? []).filter(
    (pair) => pair.adoption.sketchNumber === group.sketchNumber || pair.adoption.groupCode === group.code,
  )
}

function archivedFor(group: PhotoGroupPlan) {
  return (snapshot.value?.reconcile.archived ?? []).filter(
    (item) => item.sketchNumber === group.sketchNumber || item.groupCode === group.code,
  )
}

function syncStatusText(groupCode: string): string {
  const sync = snapshot.value?.sync[groupCode]
  if (!sync) return '素描待办将在加载时与采用台账自动同步'
  return `照片验收凭据的采用结果已同步到素描待办（最近同步 ${formatTime(sync.updatedAt)}，共 ${sync.items.length} 个角度位置）`
}

/* ---------------- 数据加载 ---------------- */

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    recoverWorkflow()
    if (current !== requestNumber) return
    snapshot.value = getWorkflowSnapshot()
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) {
      errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
    }
  }
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    actionMessage.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

/* ---------------- 照片采用 / 缺角请求 / 恢复 ---------------- */

async function adoptItem(group: PhotoGroupPlan, item: SketchTodoItem) {
  actionMessage.value = ''
  const result = adoptPhoto({
    sketchNumber: group.sketchNumber,
    groupCode: group.code,
    photoId: item.photoId,
    credentialNo: item.credentialNo,
  })
  actionMessage.value = result.message
  await reload()
}

async function issueRequest(group: PhotoGroupPlan, item: SketchTodoItem) {
  actionMessage.value = ''
  const along = todosOf(group.code).find((todo) => todo.angle === 'overall' && todo.state === '已采用')?.credentialNo
  const result = requestAngle({
    sketchNumber: group.sketchNumber,
    groupCode: group.code,
    angle: item.angle,
    alongCredentialNo: along,
    reason: `素描领用缺${item.angleName}，沿原组已采用原图续验`,
  })
  actionMessage.value = result.message
  await reload()
}

async function recoverWorkflowAndReload() {
  const result = recoverWorkflow()
  actionMessage.value = `恢复核对完成：共恢复 ${result.adoptions.length} 条采用事实，已采用照片回到同一采用记录，采用依据未退回未确认；素描待办已重新同步`
  await reload()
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
.geo-photo-panel { margin: 14px 0 22px; display: flex; flex-direction: column; gap: 14px; }
.sketch-panel { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 18px; box-shadow: 0 1px 2px rgb(16 24 40 / 4%); }
.sketch-head { display: flex; justify-content: space-between; gap: 14px; align-items: flex-start; flex-wrap: wrap; }
.sketch-title { margin: 0; font-size: 18px; }
.sketch-sub { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
.sync-status { margin: 10px 0 0; font-size: 12px; color: #1d4b38; background: #eef5ef; border: 1px solid #cfe0d3; border-radius: 999px; padding: 6px 14px; display: inline-block; }
.sketch-cols { display: grid; grid-template-columns: minmax(260px, 0.85fr) minmax(0, 1.4fr); gap: 16px; margin-top: 14px; }
@media (max-width: 980px) { .sketch-cols { grid-template-columns: 1fr; } }
.todo-col h4, .requisition-col h4, .ledger-col h4 { margin: 0 0 10px; font-size: 15px; }
.todo-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.todo-item { border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; background: #fafdfb; }
.todo-item[data-state='已采用'] { border-color: #9cc7ab; background: #f2f9f4; }
.todo-item[data-state='未交付'] { border-color: #d8a2a2; background: #fdf7f7; }
.todo-line { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.todo-angle { font-weight: 700; font-size: 14px; }
.todo-msg { margin: 6px 0; font-size: 12px; color: #41544b; line-height: 1.5; }
.todo-actions { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.btn.small { min-height: 32px; padding: 4px 10px; font-size: 12px; }
.badge { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 11px; font-weight: 600; white-space: nowrap; background: #eef2f7; color: #475569; }
.badge-已采用 { background: #dcefe2; color: #17603a; }
.badge-待采用 { background: #e3edfb; color: #1f4e9c; }
.badge-待验收 { background: #fdf0d5; color: #8a5a00; }
.badge-暂存 { background: #eceff3; color: #52606d; }
.badge-暂存未交 { background: #f3ead2; color: #7a5b12; }
.badge-未交付 { background: #f7e2e2; color: #9b2c2c; }
.badge-legacy { background: #ece4f7; color: #5b21b6; }
.requisition-table .req-angle { font-weight: 700; font-size: 13px; }
.requisition-table .req-orient { font-size: 11px; color: var(--muted); }
.hash-cell { font-family: monospace; font-size: 12px; }
.adopt-btn { font-weight: 700; }
.adopt-done { font-size: 12px; color: #17603a; }
.reconcile-line { margin: 10px 0 0; font-size: 12px; color: var(--muted); }
.ledger-col { margin-top: 16px; border-top: 1px solid var(--border); padding-top: 14px; }
.ledger-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ledger-item { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; font-size: 12px; background: #fcfdfc; }
.ledger-time, .ledger-source { color: var(--muted); }
.action-message { margin: 12px 0 0; border-radius: 8px; padding: 10px 12px; font-size: 13px; background: #eef7f0; color: #17603a; border: 1px solid #c4dfcb; }
</style>

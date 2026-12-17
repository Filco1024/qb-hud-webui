<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import * as api from '../api'
import { dialogs, refreshNow, toast } from '../store'
import { fmtBytes } from '../format'

const cfg = computed(() => dialogs.picker)
const item = computed(() => (cfg.value ? cfg.value.queue[cfg.value.index] : null))
const totalCount = computed(() => cfg.value?.queue.length || 0)

const phase = ref<'wait' | 'ready' | 'error'>('wait')
const errMsg = ref('')
const busy = ref(false)
const files = ref<{ index: number; name: string; size: number; priority: number; progress: number }[]>([])
const prio = ref<Record<number, number>>({})
let timer = 0
let tries = 0
let runToken = 0

function cleanup() {
  if (timer) {
    clearTimeout(timer)
    timer = 0
  }
}

async function startItem(i: number) {
  const c = cfg.value
  if (!c) return
  const it = c.queue[i]
  if (!it) return
  cleanup()
  const token = ++runToken
  phase.value = 'wait'
  errMsg.value = ''
  files.value = []
  prio.value = {}
  tries = 0
  waitFiles(it.hash, i, token)
}

async function waitFiles(hash: string, idx: number, token: number) {
  if (token !== runToken || !dialogs.picker) return
  try {
    const list = await api.getFiles(hash)
    if (token !== runToken || !dialogs.picker || !item.value || item.value.hash !== hash) return
    if (Array.isArray(list) && list.length) {
      // 先暂停当前任务，并检查暂停结果：失败必须中止选择流程，不能假装任务已暂停
      try {
        await api.stopTorrents(hash)
      } catch (e: any) {
        if (token !== runToken) return
        phase.value = 'error'
        errMsg.value = `无法暂停该任务（${e?.message || '请求失败'}）。为避免未选文件继续下载，已停止文件选择；任务仍在运行，请手动检查后重试。`
        return
      }
      if (token !== runToken || !dialogs.picker || !item.value || item.value.hash !== hash) return
      const nextFiles = list.map((f, i) => ({
        index: f.index ?? i,
        name: String(f.name || ''),
        size: Number(f.size) || 0,
        priority: Number(f.priority ?? 1),
        progress: Number(f.progress) || 0,
      }))
      const m: Record<number, number> = {}
      for (const f of nextFiles) m[f.index] = f.priority > 0 ? f.priority : 0
      files.value = nextFiles
      prio.value = m
      void idx
      phase.value = 'ready'
      return
    }
  } catch {
    /* 元数据还没到，继续等 */
  }
  tries++
  if (tries > 50) {
    phase.value = 'error'
    errMsg.value = '等待种子元数据超时（磁力链接需要连上 peer 才能取到文件列表）。任务保留在列表中，可稍后在详情页“文件”里设置。'
    return
  }
  timer = window.setTimeout(() => waitFiles(hash, idx, token), 500)
}

watch(
  () => dialogs.picker,
  (v) => {
    if (!v) {
      busy.value = false
      runToken++
      cleanup()
      return
    }
    busy.value = false
    startItem(v.index)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  runToken++
  cleanup()
})

const selectedCount = computed(() => files.value.filter((f) => (prio.value[f.index] || 0) > 0).length)
const selectedSize = computed(() => files.value.reduce((s, f) => s + ((prio.value[f.index] || 0) > 0 ? f.size : 0), 0))

function basename(n: string) {
  const i = n.lastIndexOf('/')
  return i >= 0 ? n.slice(i + 1) : n
}
function dirname(n: string) {
  const i = n.lastIndexOf('/')
  return i > 0 ? n.slice(0, i) : ''
}
function setOn(f: { index: number; priority: number }, on: boolean) {
  prio.value[f.index] = on ? (f.priority > 0 ? f.priority : 1) : 0
}
function setPrio(f: { index: number }, v: string) {
  prio.value[f.index] = Number(v) || 0
}
function selectAll(on: boolean) {
  for (const f of files.value) prio.value[f.index] = on ? (f.priority > 0 ? f.priority : 1) : 0
}

async function confirm() {
  const c = cfg.value
  const it = item.value
  if (!c || !it || busy.value) return
  errMsg.value = ''
  busy.value = true
  // 按目标优先级分组，用 | 拼接文件 id，一次请求设置一组，避免大种子产生成百上千次串行请求
  const groups: Record<number, number[]> = {}
  for (const f of files.value) {
    const target = prio.value[f.index] || 0
    if ((f.priority || 0) !== target) {
      ;(groups[target] ||= []).push(f.index)
    }
  }
  try {
    for (const [p, ids] of Object.entries(groups)) {
      await api.setFilePrio(it.hash, ids.join('|'), Number(p))
    }
  } catch (e: any) {
    busy.value = false
    errMsg.value = `设置文件优先级失败：${e?.message || '请求失败'}。已应用的部分修改会保留，可重试。`
    return
  }
  if (c.resume) {
    try {
      await api.startTorrents(it.hash)
    } catch (e: any) {
      busy.value = false
      errMsg.value = `文件选择已保存，但启动任务失败：${e?.message || '请求失败'}。可再次点击右下角按钮重试，或到列表里手动继续。`
      return
    }
  }
  busy.value = false
  if (c.index + 1 < c.queue.length) {
    // 还有下一个新任务待挑选：继续弹窗处理下一个
    dialogs.picker = { queue: c.queue, index: c.index + 1, resume: c.resume }
    return
  }
  toast(`已应用所选文件${c.resume ? '并开始' : ''}（共 ${c.queue.length} 个任务）`, 'ok')
  dialogs.picker = null
  refreshNow()
}

async function cancel() {
  const c = cfg.value
  if (!c || busy.value) return
  const remaining = c.queue.slice(c.index).map((x) => x.hash)
  runToken++
  cleanup()
  dialogs.picker = null
  // 取消后把尚未挑选（包括当前）的任务暂停，避免它们继续下载全部文件
  if (remaining.length) {
    await api.stopTorrents(remaining.join('|')).catch(() => {})
  }
  toast('已取消文件选择，未处理的任务保持暂停', 'info')
  refreshNow()
}

function closeError() {
  runToken++
  cleanup()
  dialogs.picker = null
  refreshNow()
}
</script>

<template>
  <div v-if="cfg && item" class="modal-scrim align-bottom" @click.self="cancel">
    <div class="modal picker-modal" role="dialog" aria-modal="true" aria-label="选择要下载的文件">
      <div class="sheet-grab"></div>
      <h3>选择要下载的文件</h3>
      <p class="hint">
        「{{ item.name }}」<template v-if="totalCount > 1">（第 {{ cfg.index + 1 }} / {{ totalCount }} 个）</template> — 取消勾选的文件不会被下载；任务在挑选期间已自动暂停。
      </p>

      <template v-if="phase === 'wait'">
        <div class="d-skel picker-wait">正在获取种子信息…（磁力链接需连上 peer 才能取得文件列表）</div>
      </template>
      <template v-else-if="phase === 'error'">
        <div class="login-err">{{ errMsg }}</div>
        <div class="modal-foot">
          <button class="btn primary" @click="closeError">知道了</button>
        </div>
      </template>
      <template v-else>
        <div class="picker-bar">
          <span class="muted">已选 {{ selectedCount }} / {{ files.length }} 个文件 · {{ fmtBytes(selectedSize) }}</span>
          <span class="sp"></span>
          <button class="pill-btn sm" :disabled="busy" @click="selectAll(true)">全选</button>
          <button class="pill-btn sm" :disabled="busy" @click="selectAll(false)">全不选</button>
        </div>
        <div class="picker-list">
          <div v-for="f in files" :key="f.index" class="picker-row">
            <input type="checkbox" :checked="(prio[f.index] || 0) > 0" :aria-label="`下载 ${f.name}`" :disabled="busy" @change="setOn(f, ($event.target as HTMLInputElement).checked)" />
            <div class="picker-name">
              <div class="ellipsis">{{ basename(f.name) }}</div>
              <div v-if="dirname(f.name)" class="picker-dir ellipsis">{{ dirname(f.name) }}</div>
            </div>
            <span class="picker-size">{{ fmtBytes(f.size) }}</span>
            <select
              class="mini-select picker-prio"
              :value="prio[f.index] || 0"
              :disabled="busy || !(prio[f.index] > 0)"
              aria-label="文件优先级"
              @change="setPrio(f, ($event.target as HTMLSelectElement).value)"
            >
              <option :value="0">不下载</option>
              <option :value="1">普通</option>
              <option :value="6">高</option>
              <option :value="7">最高</option>
            </select>
          </div>
        </div>
        <div v-if="errMsg" class="login-err">{{ errMsg }}</div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" :disabled="busy" @click="cancel">取消（保留为暂停）</button>
          <button type="button" class="btn primary" :disabled="busy || !files.length" @click="confirm">
            {{ busy ? '处理中…' : cfg.resume ? (cfg.index + 1 < totalCount ? '确定并开始，下一个' : '确定并开始') : '确定' }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

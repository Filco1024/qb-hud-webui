<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as api from '../api'
import { dialogs, netHist, server, statusCounts, totals } from '../store'
import Icon from './Icon.vue'
import { fmtBytes, fmtDateTime, fmtRate } from '../format'

const open = computed(() => !!dialogs.info)
const tab = ref<'stats' | 'log'>('stats')

const logList = ref<{ id: number; message: string; timestamp: number; type: number }[]>([])
const logLoading = ref(false)
const logErr = ref('')

const connText = computed(() => {
  const s = String(server.connection_status || '')
  return s === 'connected' ? '已连接' : s === 'firewalled' ? '防火墙后' : s === 'disconnected' ? '已断开' : s || '—'
})
const connColor = computed(() => {
  const s = String(server.connection_status || '')
  return s === 'connected' ? 'var(--c-green)' : s === 'firewalled' ? 'var(--c-amber)' : 'var(--c-red)'
})

const statCards = computed(() => [
  { k: '累计下载', v: fmtBytes(server.alltime_dl || server.dl_info_data || 0), tone: 'dl' },
  { k: '累计上传', v: fmtBytes(server.alltime_ul || server.up_info_data || 0), tone: 'up' },
  { k: '本次会话下载', v: fmtBytes(server.dl_info_data || 0), tone: '' },
  { k: '本次会话上传', v: fmtBytes(server.up_info_data || 0), tone: '' },
  { k: '当前下载速率', v: fmtRate(server.dl_info_speed || 0), tone: 'dl' },
  { k: '当前上传速率', v: fmtRate(server.up_info_speed || 0), tone: 'up' },
  { k: '当前下载限速', v: server.dl_rate_limit > 0 ? fmtRate(server.dl_rate_limit) : '不限', tone: '' },
  { k: '当前上传限速', v: server.up_rate_limit > 0 ? fmtRate(server.up_rate_limit) : '不限', tone: '' },
  { k: '磁盘剩余', v: fmtBytes(server.free_space_on_disk || 0), tone: '' },
  { k: 'DHT 节点', v: String(server.dht_nodes ?? 0), tone: '' },
  { k: '外部 IPv4', v: server.last_external_address_v4 || '—', tone: '' },
  { k: '外部 IPv6', v: server.last_external_address_v6 || '—', tone: '' },
])

function histPoints(vals: number[]): string {
  if (!vals.length) return ''
  const max = Math.max(1, ...netHist.dl, ...netHist.up)
  const n = Math.max(vals.length, 2)
  return vals
    .map((v, i) => `${((i / (n - 1)) * 300).toFixed(1)},${(58 - (Number(v) / max) * 54).toFixed(1)}`)
    .join(' ')
}

const typeLabel = (t: number) => (t >= 8 ? '致命' : t >= 4 ? '警告' : t >= 2 ? '信息' : '正常')
const typeClass = (t: number) => (t >= 8 ? 'sev-crit' : t >= 4 ? 'sev-warn' : t >= 2 ? 'sev-info' : 'sev-norm')

async function loadLog() {
  logLoading.value = true
  logErr.value = ''
  try {
    const list = await api.getMainLog()
    logList.value = Array.isArray(list) ? list : []
  } catch (e: any) {
    logErr.value = e?.message || '读取日志失败'
  } finally {
    logLoading.value = false
  }
}

watch(
  () => dialogs.info,
  (v) => {
    if (!v) return
    tab.value = v.tab
    if (v.tab === 'log') loadLog()
  },
  { immediate: true }
)
watch(tab, (t) => {
  if (open.value && t === 'log' && !logList.value.length && !logLoading.value) loadLog()
})
function switchTab(t: 'stats' | 'log') {
  tab.value = t
  if (t === 'log') loadLog()
}
function close() {
  dialogs.info = null
}
</script>

<template>
  <div v-if="open" class="modal-scrim align-bottom" @click.self="close">
    <div class="modal info-modal" role="dialog" aria-modal="true" :aria-label="tab === 'stats' ? '统计' : '执行日志'">
      <div class="sheet-grab"></div>
      <div class="info-head">
        <div class="info-tabs" role="tablist">
          <button class="d-tab" :class="{ on: tab === 'stats' }" role="tab" @click="switchTab('stats')">统计</button>
          <button class="d-tab" :class="{ on: tab === 'log' }" role="tab" @click="switchTab('log')">执行日志</button>
        </div>
        <button class="icon-btn" aria-label="关闭" @click="close">
          <Icon name="close" :size="16" />
        </button>
      </div>

      <template v-if="tab === 'stats'">
        <div class="stat-grid">
          <div v-for="c in statCards" :key="c.k" class="stat-card">
            <div class="k">{{ c.k }}</div>
            <div class="v ellipsis" :class="c.tone">{{ c.v }}</div>
          </div>
        </div>
        <div class="hist-card">
          <div class="hist-head">
            <span>会话实时速率（最近 {{ netHist.dl.length }} 个采样）</span>
            <span class="muted small">↓ {{ fmtRate(server.dl_info_speed || 0) }} · ↑ {{ fmtRate(server.up_info_speed || 0) }}</span>
          </div>
          <svg class="hist-svg" viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label="会话实时上传下载速率曲线">
            <polyline v-if="netHist.dl.length" :points="histPoints(netHist.dl)" fill="none" stroke="var(--c-dl)" stroke-width="1.6" vector-effect="non-scaling-stroke" />
            <polyline v-if="netHist.up.length" :points="histPoints(netHist.up)" fill="none" stroke="var(--c-teal)" stroke-width="1.6" vector-effect="non-scaling-stroke" />
          </svg>
        </div>
        <div class="stat-line">
          <span>连接状态：<i class="dot" :style="{ background: connColor }"></i>{{ connText }}</span>
          <span>任务：全部 {{ statusCounts.all }} · 做种中 {{ statusCounts.seeding }} · 下载中 {{ statusCounts.downloading }} · 已完成 {{ statusCounts.completed }} · 错误 {{ statusCounts.error }}</span>
          <span>任务总大小：{{ fmtBytes(totals.size) }}</span>
        </div>
      </template>

      <template v-else>
        <div class="log-bar">
          <span class="muted">{{ logList.length ? `共 ${logList.length} 条，最新在前` : '暂无日志' }}</span>
          <button class="pill-btn sm" :disabled="logLoading" @click="loadLog">{{ logLoading ? '刷新中…' : '刷新' }}</button>
        </div>
        <div v-if="logErr" class="login-err">{{ logErr }}</div>
        <div v-else class="log-list">
          <div v-for="it in [...logList].reverse()" :key="it.id" class="log-row">
            <span class="log-time">{{ fmtDateTime(it.timestamp) }}</span>
            <span class="log-type" :class="typeClass(it.type)">{{ typeLabel(it.type) }}</span>
            <span class="log-msg">{{ it.message }}</span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

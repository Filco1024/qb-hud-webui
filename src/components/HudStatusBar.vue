<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { filter, server, session, statusCounts, syncState } from '../store'
import { fmtBytes } from '../format'

interface Chip {
  key: string
  tone: 'ok' | 'warn' | 'danger' | 'info' | 'neutral'
  label: string
  action?: () => void
}

function showError() {
  filter.status = 'error'
  filter.category = ''
  filter.tag = ''
}

const dlWarnPct = computed(() => {
  const dl = Number(server.alltime_dl || server.dl_info_data || 0)
  const up = Number(server.alltime_ul || server.up_info_data || 0)
  const sum = dl + up
  return sum > 0 ? Math.round((dl / sum) * 100) : -1
})

const chips = computed<Chip[]>(() => {
  const list: Chip[] = []
  // 链路/同步
  if (syncState.value === 'offline') list.push({ key: 'sync', tone: 'danger', label: '同步中断' })
  else if (syncState.value === 'retry') list.push({ key: 'sync', tone: 'warn', label: '重连中…' })
  else if (server.connection_status === 'firewalled') list.push({ key: 'conn', tone: 'warn', label: '链路 防火墙后' })
  else if (server.connection_status === 'disconnected') list.push({ key: 'conn', tone: 'danger', label: '链路已断开' })
  else if (server.connection_status === 'connected') list.push({ key: 'conn', tone: 'ok', label: '链路 正常' })

  // 磁盘
  const free = Number(server.free_space_on_disk || 0)
  if (free > 0) {
    if (free < 1024 ** 3) list.push({ key: 'disk', tone: 'danger', label: `磁盘仅剩 ${fmtBytes(free)}` })
    else if (free < 5 * 1024 ** 3) list.push({ key: 'disk', tone: 'warn', label: `磁盘 ${fmtBytes(free)} 偏低` })
    else list.push({ key: 'disk', tone: 'neutral', label: `磁盘 ${fmtBytes(free)}` })
  }
  // 下载占比预警（与圆环同阈值：≥65% 偏高，≥80% 过高）
  if (dlWarnPct.value >= 80) list.push({ key: 'ratio', tone: 'danger', label: `下载占比 ${dlWarnPct.value}% 过高` })
  else if (dlWarnPct.value >= 65) list.push({ key: 'ratio', tone: 'warn', label: `下载占比 ${dlWarnPct.value}% 偏高` })
  else if (dlWarnPct.value >= 0) list.push({ key: 'ratio', tone: 'neutral', label: `下载占比 ${dlWarnPct.value}%` })

  // 错误任务
  const errs = statusCounts.value.error || 0
  if (errs > 0) list.push({ key: 'err', tone: errs >= 3 ? 'danger' : 'warn', label: `错误 ${errs}`, action: showError })
  else list.push({ key: 'err', tone: 'ok', label: '任务正常' })

  if (server.use_alt_speed_limits) list.push({ key: 'alt', tone: 'info', label: '备用限速 已开' })
  // 旧版 qBittorrent 兼容模式提示（WebAPI < 2.11.2，即 5.1 之前）
  const av = session.apiNum || [0, 0, 0]
  if (av[0] > 0 && (av[0] < 2 || (av[0] === 2 && (av[1] < 11 || (av[1] === 11 && av[2] < 2))))) {
    list.push({ key: 'ver', tone: 'info', label: `兼容模式 API ${session.apiVersion || av.join('.')}` })
  }
  return list
})

// ---- 浏览器通知（可选）：断链、新错误、下载完成、磁盘不足 ----
const notifySupported = typeof Notification !== 'undefined'
const notifyOn = ref(notifySupported && localStorage.getItem('qb-glass-notify') === '1' && Notification.permission === 'granted')
let lastNotify = 0
function pushNotify(body: string) {
  if (!notifyOn.value || !notifySupported || Notification.permission !== 'granted') return
  const now = Date.now()
  if (now - lastNotify < 4000) return
  lastNotify = now
  try {
    new Notification('qBittorrent 控制台', { body, tag: 'qb-hud-alert' })
  } catch {
    /* 某些浏览器要求 Service Worker 通知，忽略 */
  }
}
function toggleNotify() {
  if (!notifySupported) return
  if (notifyOn.value) {
    notifyOn.value = false
    localStorage.setItem('qb-glass-notify', '0')
    return
  }
  Notification.requestPermission().then((p) => {
    if (p === 'granted') {
      notifyOn.value = true
      localStorage.setItem('qb-glass-notify', '1')
    }
  })
}
let prev = {
  offline: syncState.value === 'offline' || syncState.value === 'retry',
  errs: statusCounts.value.error || 0,
  completed: statusCounts.value.completed || 0,
  diskLow: Number(server.free_space_on_disk || 0) > 0 && Number(server.free_space_on_disk || 0) < 2 * 1024 ** 3,
}
watch(
  () => [syncState.value, statusCounts.value.error, statusCounts.value.completed, server.free_space_on_disk, server.connection_status],
  () => {
    const next = {
      offline: syncState.value === 'offline' || syncState.value === 'retry',
      errs: statusCounts.value.error || 0,
      completed: statusCounts.value.completed || 0,
      diskLow: Number(server.free_space_on_disk || 0) > 0 && Number(server.free_space_on_disk || 0) < 2 * 1024 ** 3,
    }
    if (next.offline && !prev.offline) pushNotify('与 qBittorrent 的连接中断，页面会在恢复后自动重连')
    else if (!next.offline && prev.offline) pushNotify('已重新连接到 qBittorrent')
    if (next.errs > prev.errs) pushNotify(`出现新的出错任务（当前共 ${next.errs} 个）`)
    if (next.completed > prev.completed) pushNotify('有任务下载完成')
    if (next.diskLow && !prev.diskLow) pushNotify('磁盘剩余空间不足 2 GB')
    prev = next
  }
)
</script>

<template>
  <div class="hud-bar" role="status" aria-live="polite" aria-label="系统状态栏">
    <span class="hud-tag">SYS</span>
    <div class="hud-chips">
      <button
        v-for="c in chips"
        :key="c.key"
        class="hud-chip"
        :class="[c.tone, { clickable: !!c.action }]"
        :disabled="!c.action"
        :title="c.key === 'err' && c.action ? '点击筛选出错任务' : undefined"
        @click="c.action && c.action()"
      >
        <i class="hud-dot"></i>{{ c.label }}
      </button>
    </div>
    <button
      v-if="notifySupported"
      class="hud-bell"
      :class="{ on: notifyOn }"
      :title="notifyOn ? '浏览器通知已开启（点击关闭）' : '开启浏览器通知：连接中断 / 任务出错 / 下载完成 / 磁盘不足'"
      @click="toggleNotify"
    >
      {{ notifyOn ? '通知 ON' : '通知 OFF' }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { HISTORY, filter, prefs, seedTotals, server, speedHist, statusCounts, syncState, tick, totals, ui } from '../store'
import { bytesParts, fmtPct, fmtRate, rateParts } from '../format'
import { actToggleAlt } from '../actions'
import SparkLine from './SparkLine.vue'
import Icon from './Icon.vue'

function toggleSearch() {
  ui.showSearch = !ui.showSearch
  // 关闭搜索框时一并清掉关键词，避免列表被一个看不见的条件过滤
  if (!ui.showSearch) filter.query = ''
}

const dl = computed(() => rateParts(server.dl_info_speed || 0))
const up = computed(() => rateParts(server.up_info_speed || 0))

const dlSeries = computed(() => {
  tick.value
  return [{ values: speedHist.dl.slice(), color: 'var(--c-dl)' }]
})
const upSeries = computed(() => {
  tick.value
  return [{ values: speedHist.up.slice(), color: 'var(--c-teal)' }]
})
const mobileSeries = computed(() => {
  tick.value
  return [
    { values: speedHist.dl.slice(), color: 'var(--c-dl)' },
    { values: speedHist.up.slice(), color: 'var(--c-teal)' },
  ]
})

const RING_C = 2 * Math.PI * 18
const ringDash = computed(() => {
  const p = Math.max(0, Math.min(1, totals.value.pct || 0))
  return (p * RING_C).toFixed(2)
})
const done = computed(() => bytesParts(totals.value.done))
const size = computed(() => bytesParts(totals.value.size))
const free = computed(() => bytesParts(server.free_space_on_disk || 0))

// 累计流量：优先用 alltime_dl / alltime_ul（真实 qBittorrent 的 server_state 提供），取不到时退回本次会话数据
const totalDl = computed(() => bytesParts(server.alltime_dl || server.dl_info_data || 0))
const totalUp = computed(() => bytesParts(server.alltime_ul || server.up_info_data || 0))
const dlShare = computed(() => {
  const d = Number(server.alltime_dl || server.dl_info_data || 0)
  const u = Number(server.alltime_ul || server.up_info_data || 0)
  const t = d + u
  return t > 0 ? Math.min(1, Math.max(0, d / t)) : 0.5
})
const totalsTitle = computed(() => {
  const sDl = bytesParts(server.dl_info_data || 0)
  const sUp = bytesParts(server.up_info_data || 0)
  const ratio = totalDl.value && Number(server.alltime_ul || 0) > 0 ? Number(server.alltime_ul || 0) / Number(server.alltime_dl || 1) : 0
  return `累计下载 ${totalDl.value.v} ${totalDl.value.u} · 累计上传 ${totalUp.value.v} ${totalUp.value.u}；下载占 ${Math.round(dlShare.value * 100)}%，上传占 ${Math.round((1 - dlShare.value) * 100)}%（${dlWarnText.value}${ratio > 0 ? `，上传/下载 = ${ratio.toFixed(2)}` : ''}）；本次会话 ↓ ${sDl.v} ${sDl.u} ↑ ${sUp.v} ${sUp.u}`
})

// 累计流量圆环：蓝色段 = 下载占比，青色段 = 上传占比
const DONUT_C = 2 * Math.PI * 15
const dlArc = computed(() => dlShare.value * DONUT_C)
const upArc = computed(() => (1 - dlShare.value) * DONUT_C)

// 圆饼图按比例预警（按显示的整数百分比判定，避免出现“显示 70% 却是普通色”的错位）：
// 下载占比 ≥65% 转琥珀色提示，≥80% 转红色告警
const dlPct = computed(() => Math.round(dlShare.value * 100))
const dlWarn = computed<'ok' | 'warn' | 'danger'>(() => {
  if (dlPct.value >= 80) return 'danger'
  if (dlPct.value >= 65) return 'warn'
  return 'ok'
})
const dlColor = computed(() => (dlWarn.value === 'danger' ? '#e11d2e' : dlWarn.value === 'warn' ? '#e08a00' : 'var(--c-dl)'))
const dlWarnText = computed(() =>
  dlWarn.value === 'danger' ? '下载占比过高，红色告警' : dlWarn.value === 'warn' ? '下载占比偏高，橙色提示' : '下载与上传占比正常'
)
const dlWarnBadge = computed(() => (dlWarn.value === 'danger' ? '下载占比过高' : dlWarn.value === 'warn' ? '下载占比偏高' : ''))

// 做种体积
const seedSize = computed(() => bytesParts(seedTotals.value.size))
const seedPct = computed(() => Math.round(seedTotals.value.share * 100))

// 备用限速的具体限速值（来自 app/preferences）
const altDlText = computed(() => (prefs.alt_dl_limit > 0 ? fmtRate(prefs.alt_dl_limit) : '不限'))
const altUpText = computed(() => (prefs.alt_up_limit > 0 ? fmtRate(prefs.alt_up_limit) : '不限'))
const altTitle = computed(() => `备用限速：↓ ${altDlText.value} / ↑ ${altUpText.value}（点击切换，齿轮按钮可修改）`)

const conn = computed(() => {
  if (syncState.value === 'retry') return { text: '重连中', color: 'var(--c-amber)' }
  if (syncState.value === 'offline') return { text: '连接中断', color: 'var(--c-red)' }
  switch (server.connection_status) {
    case 'connected':
      return { text: '已连接', color: 'var(--c-green)' }
    case 'firewalled':
      return { text: '防火墙后', color: 'var(--c-amber)' }
    case 'disconnected':
      return { text: '未连接', color: 'var(--c-red)' }
    default:
      return { text: '连接中', color: 'var(--c-mute)' }
  }
})
</script>

<template>
  <header v-if="!ui.mobile" class="topbar glass">
    <div class="tb-cell">
      <div class="tb-label">
        下载速率
        <span class="conn"><i class="dot" :style="{ background: conn.color }"></i>{{ conn.text }}</span>
      </div>
      <div class="tb-num"><span class="arrow dl">↓</span>{{ dl.v }}<span class="unit">{{ dl.u }}</span></div>
      <SparkLine :series="dlSeries" :height="26" :capacity="HISTORY" area />
    </div>
    <div class="tb-cell">
      <div class="tb-label">上传速率</div>
      <div class="tb-num"><span class="arrow up">↑</span>{{ up.v }}<span class="unit">{{ up.u }}</span></div>
      <SparkLine :series="upSeries" :height="26" :capacity="HISTORY" area />
    </div>
    <div class="tb-cell">
      <div class="tb-label">总进度</div>
      <div class="tb-prog-row">
        <svg class="ring" viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="21" fill="none" stroke="var(--line-strong)" stroke-width="1.15" stroke-dasharray="0.9 2.85" opacity="0.7" />
          <circle cx="22" cy="22" r="18" fill="none" stroke="var(--track)" stroke-width="4.5" />
          <circle
            cx="22"
            cy="22"
            r="18"
            fill="none"
            stroke="var(--c-dl)"
            stroke-width="4.5"
            stroke-linecap="round"
            :stroke-dasharray="`${ringDash} ${RING_C.toFixed(2)}`"
            transform="rotate(-90 22 22)"
          />
        </svg>
        <div class="tb-prog-txt">
          <div class="tb-prog-num">{{ fmtPct(totals.pct) }}</div>
          <div class="tb-sub">{{ done.v }} {{ done.u }} / {{ size.v }} {{ size.u }}</div>
        </div>
      </div>
    </div>
    <div class="tb-cell tb-seed">
      <div class="tb-label">做种体积</div>
      <div class="tb-num">{{ seedSize.v }}<span class="unit">{{ seedSize.u }}</span></div>
      <div class="tb-sub">{{ seedTotals.count }} 个做种 · 占总体积 {{ seedPct }}%</div>
      <div class="share-bar thin" role="img" :aria-label="`做种体积占全部任务体积 ${seedPct}%`">
        <i class="s-seed" :style="{ width: seedTotals.share * 100 + '%' }"></i>
      </div>
    </div>
    <div class="tb-cell">
      <div class="tb-label">磁盘剩余</div>
      <div class="tb-num">{{ free.v }}<span class="unit">{{ free.u }}</span></div>
      <div class="tb-disk-row">
        <button class="pill-btn" :class="{ on: server.use_alt_speed_limits }" :title="altTitle" @click="actToggleAlt">
          备用限速 {{ server.use_alt_speed_limits ? '已开' : '关闭' }}
        </button>
        <button class="icon-btn gear-btn" title="设置备用限速与普通限速" aria-label="设置速度限制" @click="ui.speedOpen = true">
          <Icon name="knob" :size="16" :sw="1.7" />
        </button>
      </div>
      <div class="tb-sub tb-alt-limit" :title="altTitle">备用 ↓ {{ altDlText }} · ↑ {{ altUpText }}</div>
    </div>
    <div class="tb-cell tb-total" :title="totalsTitle">
      <div class="tb-label">累计流量</div>
      <div class="tb-total-row">
        <svg
          class="donut"
          :class="dlWarn"
          viewBox="0 0 40 40"
          role="img"
          :aria-label="`累计流量圆环：下载 ${dlPct}%，上传 ${100 - dlPct}%，${dlWarnText}`"
        >
          <circle cx="20" cy="20" r="18.8" fill="none" stroke="var(--line-strong)" stroke-width="1.1" stroke-dasharray="0.8 2.3" opacity="0.65" />
          <circle cx="20" cy="20" r="15" fill="none" stroke="var(--track)" stroke-width="7" />
          <circle
            cx="20"
            cy="20"
            r="15"
            fill="none"
            :stroke="dlColor"
            stroke-width="7"
            :stroke-dasharray="`${dlArc.toFixed(2)} ${DONUT_C.toFixed(2)}`"
            transform="rotate(-90 20 20)"
          />
          <circle
            cx="20"
            cy="20"
            r="15"
            fill="none"
            stroke="var(--c-teal)"
            stroke-width="7"
            :stroke-dasharray="`${upArc.toFixed(2)} ${DONUT_C.toFixed(2)}`"
            :stroke-dashoffset="-dlArc"
            transform="rotate(-90 20 20)"
          />
          <text x="20" y="20.6" text-anchor="middle" dominant-baseline="central" class="donut-txt" :style="{ fill: dlWarn === 'ok' ? 'var(--text)' : dlColor }">{{ dlPct }}%</text>
        </svg>
        <div class="tb-total-nums">
          <div class="tb-total-num"><span class="arrow dl">↓</span>{{ totalDl.v }}<span class="unit">{{ totalDl.u }}</span></div>
          <div class="tb-total-num"><span class="arrow up">↑</span>{{ totalUp.v }}<span class="unit">{{ totalUp.u }}</span></div>
        </div>
      </div>
      <div v-if="dlWarn !== 'ok'" class="tb-warn" :class="dlWarn" role="status">
        <Icon name="warn" :size="11" :sw="2.2" />
        {{ dlWarnBadge }}
      </div>
    </div>
  </header>

  <header v-else class="m-top glass">
    <div class="m-row">
      <div class="m-speed">
        <span class="arrow dl">↓</span><b>{{ dl.v }}</b><span class="mu">{{ dl.u }}</span>
      </div>
      <div class="m-speed">
        <span class="arrow up">↑</span><b>{{ up.v }}</b><span class="mu">{{ up.u }}</span>
      </div>
      <div class="m-right">
        <i class="dot" :style="{ background: conn.color }" :title="conn.text"></i>
        <button class="icon-btn" :class="{ on: ui.showSearch }" aria-label="搜索" @click="toggleSearch">
          <Icon name="search" :size="16" />
        </button>
        <button class="pill-btn" :class="{ on: server.use_alt_speed_limits }" :title="altTitle" aria-label="备用限速与速度限制设置" @click="ui.speedOpen = true">
          备用限速{{ server.use_alt_speed_limits ? ' 开' : '' }}
        </button>
      </div>
    </div>
    <SparkLine :series="mobileSeries" :height="20" :capacity="HISTORY" />
    <div class="m-totals" :title="totalsTitle">
      <span class="m-total"><span class="arrow dl">↓</span>累计 <b>{{ totalDl.v }} {{ totalDl.u }}</b></span>
      <span class="m-total"><span class="arrow up">↑</span>累计 <b>{{ totalUp.v }} {{ totalUp.u }}</b></span>
      <span class="m-total"><span class="seed-mark"></span>做种 <b>{{ seedSize.v }} {{ seedSize.u }}</b></span>
      <span class="m-donut" :class="dlWarn" aria-hidden="true">
        <svg viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="18.8" fill="none" stroke="var(--line-strong)" stroke-width="1.3" stroke-dasharray="0.9 2.5" opacity="0.65" />
          <circle cx="20" cy="20" r="15" fill="none" stroke="var(--track)" stroke-width="8" />
          <circle
            cx="20"
            cy="20"
            r="15"
            fill="none"
            :stroke="dlColor"
            stroke-width="8"
            :stroke-dasharray="`${dlArc.toFixed(2)} ${DONUT_C.toFixed(2)}`"
            transform="rotate(-90 20 20)"
          />
          <circle
            cx="20"
            cy="20"
            r="15"
            fill="none"
            stroke="var(--c-teal)"
            stroke-width="8"
            :stroke-dasharray="`${upArc.toFixed(2)} ${DONUT_C.toFixed(2)}`"
            :stroke-dashoffset="-dlArc"
            transform="rotate(-90 20 20)"
          />
        </svg>
      </span>
    </div>
    <div v-if="dlWarn !== 'ok'" class="m-warn" :class="dlWarn" role="status">
      <Icon name="warn" :size="10" :sw="2.3" />
      下载占比 {{ dlPct }}%，{{ dlWarn === 'danger' ? '过高' : '偏高' }}
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  THISTORY,
  filter,
  getTHist,
  openDetail,
  refreshNow,
  selection,
  sort,
  tick,
  toggleSort,
  torrents,
  ui,
  uiPrefs,
  view,
  visibleTorrents,
} from '../store'
import type { SortKey, StatusFilter, Torrent } from '../store'
import { colorFor, fmtPct, fmtRatio, rateParts, splitTags, fmtNum } from '../format'
import { progressNote, stateGroup, stateInfo } from '../states'
import { actForceStart, actStart, actStartAll, actStop, actStopAll, askDelete } from '../actions'
import SparkLine from './SparkLine.vue'
import Icon from './Icon.vue'

const list = visibleTorrents

const scroller = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportH = ref(640)
const overscan = 4

const rowH = computed(() => (ui.mobile ? 98 : uiPrefs.density === 'compact' ? 48 : 62))
const start = computed(() => Math.max(0, Math.floor(scrollTop.value / rowH.value) - overscan))
const end = computed(() =>
  Math.min(list.value.length, Math.ceil((scrollTop.value + viewportH.value) / rowH.value) + overscan)
)
const slice = computed(() => list.value.slice(start.value, end.value))
const totalH = computed(() => list.value.length * rowH.value + (ui.mobile ? 110 : 6))

let ro: ResizeObserver | null = null
function measure() {
  viewportH.value = scroller.value ? scroller.value.clientHeight : 640
}
watch(
  scroller,
  (el, prev) => {
    if (prev) ro?.unobserve(prev)
    if (!ro) ro = new ResizeObserver(measure)
    if (el) {
      ro.observe(el)
      measure()
    }
  },
  { flush: 'post' }
)
onBeforeUnmount(() => {
  ro?.disconnect()
  window.removeEventListener('keydown', onGlobalKey)
})

function onScroll() {
  scrollTop.value = scroller.value ? scroller.value.scrollTop : 0
  // 列表滚动后右键菜单的位置就不对了，直接收起
  if (view.menu.open) view.menu.open = false
}

watch(
  () => [filter.status, filter.category, filter.tag, filter.query],
  () => {
    scrollTop.value = 0
    if (scroller.value) scroller.value.scrollTop = 0
  }
)

const sortKeyOptions: { value: SortKey; label: string }[] = [
  { value: 'added_on', label: '按添加时间' },
  { value: 'name', label: '按名称' },
  { value: 'progress', label: '按进度' },
  { value: 'dlspeed', label: '按下载速率' },
  { value: 'upspeed', label: '按上传速率' },
  { value: 'ratio', label: '按比例' },
  { value: 'size', label: '按大小' },
  { value: 'eta', label: '按剩余时间' },
]

function onSortBy(e: Event) {
  const v = (e.target as HTMLSelectElement).value as SortKey
  sort.by = v
  sort.dir = v === 'name' || v === 'eta' ? 'asc' : 'desc'
}

function toggleDir() {
  sort.dir = sort.dir === 'asc' ? 'desc' : 'asc'
}

function info(t: Torrent) {
  return stateInfo(t.state)
}
/** 做种或已完成的种子：移动端卡片右侧显示上传速率与分享率，而不是一堆 0 */
function seedLike(t: Torrent) {
  return (t.progress || 0) >= 1 && stateGroup(t.state) !== 'error'
}

// ---- 工具栏：立即刷新、搜索快捷键 ----
const searchInput = ref<HTMLInputElement | null>(null)
const refreshing = ref(false)

function doRefresh() {
  refreshing.value = true
  refreshNow()
  window.setTimeout(() => {
    refreshing.value = false
  }, 650)
}

function onSearchKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (filter.query) filter.query = ''
  else (e.target as HTMLInputElement).blur()
}

function resetFilters() {
  filter.status = 'all'
  filter.category = ''
  filter.tag = ''
  filter.query = ''
}

function onGlobalKey(e: KeyboardEvent) {
  if (ui.mobile || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key !== '/') return
  const el = e.target as HTMLElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
  if (view.addOpen || view.confirm.open) return
  e.preventDefault()
  searchInput.value?.focus()
}

function onRowKey(e: KeyboardEvent, t: Torrent) {
  if (e.target !== e.currentTarget) return
  if (e.key === 'Enter') {
    e.preventDefault()
    onRowClick(t)
  } else if (e.key === ' ') {
    e.preventDefault()
    toggleSel(t.hash)
  }
}

onMounted(() => window.addEventListener('keydown', onGlobalKey))
function pctNum(t: Torrent) {
  return Math.max(0, Math.min(1, t.progress || 0))
}
function barColor(t: Torrent): string {
  const g = stateGroup(t.state)
  if (g === 'error') return 'var(--c-red)'
  if (g === 'seeding') return 'var(--c-teal)'
  if (g === 'stopped') return (t.progress || 0) >= 1 ? 'var(--c-green)' : 'var(--c-dl)'
  return 'var(--c-dl)'
}
function tagList(t: Torrent): string[] {
  return splitTags(t.tags)
}
function shownTags(t: Torrent): string[] {
  return tagList(t).slice(0, 3)
}
function spd(n: number): string {
  if (!n || n <= 0) return '0'
  const p = rateParts(n)
  return `${p.v} ${p.u}`
}
function rowSeries(t: Torrent) {
  tick.value
  const h = getTHist(t.hash)
  return [
    { values: h.d.slice(), color: 'var(--c-dl)' },
    { values: h.u.slice(), color: 'var(--c-teal)' },
  ]
}

function toggleSel(hash: string) {
  if (selection.has(hash)) selection.delete(hash)
  else selection.add(hash)
}

function selectAll() {
  for (const t of list.value) selection.add(t.hash)
}

function onRowClick(t: Torrent) {
  if (selection.size > 0) {
    toggleSel(t.hash)
  } else {
    openDetail(t.hash)
  }
}

function openMenu(e: MouseEvent, t: Torrent) {
  let x = e.clientX
  let y = e.clientY
  const target = e.currentTarget as HTMLElement | null
  if (e.type === 'click' && target) {
    const r = target.getBoundingClientRect()
    x = r.left
    y = r.bottom + 4
  }
  const mw = 196
  const mh = 300
  x = Math.max(8, Math.min(x, window.innerWidth - mw - 8))
  y = Math.max(8, Math.min(y, window.innerHeight - mh - 8))
  view.menu.x = x
  view.menu.y = y
  view.menu.hash = t.hash
  view.menu.open = true
}

function openBulkMenu(e: MouseEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  view.menu = { open: true, hash: '', bulk: true, x: Math.round(r.left), y: Math.round(r.bottom + 6) }
}

// ---- 手机端长按进入多选 ----
let pressTimer: number | null = null
let pressXY = { x: 0, y: 0 }
let justLongPressed = false

function pressStart(e: PointerEvent, t: Torrent) {
  if ((e.target as HTMLElement).closest('button')) return
  justLongPressed = false
  pressXY = { x: e.clientX, y: e.clientY }
  pressTimer = window.setTimeout(() => {
    pressTimer = null
    justLongPressed = true
    selection.add(t.hash)
    try {
      ;(navigator as any).vibrate?.(8)
    } catch {
      /* ignore */
    }
  }, 480)
}
function pressCancel() {
  if (pressTimer !== null) {
    clearTimeout(pressTimer)
    pressTimer = null
  }
}
function pressMove(e: PointerEvent) {
  if (pressTimer !== null && Math.hypot(e.clientX - pressXY.x, e.clientY - pressXY.y) > 8) pressCancel()
}
function onCardClick(t: Torrent) {
  if (justLongPressed) {
    justLongPressed = false
    return
  }
  onRowClick(t)
}

const headCols: { key: SortKey | null; label: string; cls: string }[] = [
  { key: 'name', label: '名称', cls: 'col-name' },
  { key: 'progress', label: '进度', cls: 'col-prog' },
  { key: 'dlspeed', label: '速率', cls: 'col-sp' },
  { key: null, label: '走势', cls: 'col-spark' },
  { key: 'ratio', label: '比例', cls: 'col-ratio' },
  { key: null, label: '种/下', cls: 'col-peers' },
  { key: null, label: '', cls: 'col-act' },
]

function peerTitle(t: Torrent) {
  return `做种：已连接 ${t.num_seeds ?? 0} / 总数 ${t.num_complete ?? 0}；下载：已连接 ${t.num_leechs ?? 0} / 总数 ${t.num_incomplete ?? 0}（格式：已连接/总数）`
}

function sortInd(k: SortKey) {
  if (sort.by !== k) return ''
  return sort.dir === 'asc' ? '▲' : '▼'
}

const selArr = computed(() => [...selection])
</script>

<template>
  <!-- 桌面端：玻璃面板 + 表头 + 虚拟列表 -->
  <section v-if="!ui.mobile" class="list-panel glass">
    <div class="list-toolbar">
      <template v-if="selection.size === 0">
        <div class="lt-title">任务 <span class="muted">{{ list.length }}</span></div>
        <div class="search">
          <Icon name="search" :size="15" />
          <input ref="searchInput" v-model="filter.query" placeholder="搜索种子名称（按 / 聚焦）" aria-label="搜索种子名称" @keydown="onSearchKey" />
        </div>
        <select class="mini-select sort-select" :value="sort.by" aria-label="排序字段" title="排序字段" @change="onSortBy">
          <option v-for="o in sortKeyOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <button
          class="pill-btn sort-dir"
          :title="sort.dir === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击切换为升序'"
          @click="toggleDir"
        >
          {{ sort.dir === 'asc' ? '↑ 升序' : '↓ 降序' }}
        </button>
        <button class="icon-btn" title="全部继续" aria-label="全部继续" @click="actStartAll">
          <Icon name="play" :size="15" />
        </button>
        <button class="icon-btn" title="全部暂停" aria-label="全部暂停" @click="actStopAll">
          <Icon name="pause" :size="15" />
        </button>
        <button class="pill-btn" title="全选当前列表" @click="selectAll">全选</button>
        <button
          class="icon-btn refresh-btn"
          :class="{ spinning: refreshing }"
          title="立即刷新"
          aria-label="立即刷新"
          @click="doRefresh"
        >
          <Icon name="refresh" :size="15" :sw="1.9" />
        </button>
      </template>
      <div v-else class="selbar">
        <span class="count">已选 {{ selection.size }} 项</span>
        <span class="spacer"></span>
        <button class="pill-btn" @click="actStart(selArr)">继续</button>
        <button class="pill-btn" @click="actForceStart(selArr)">强制继续</button>
        <button class="pill-btn" @click="actStop(selArr)">暂停</button>
        <button class="pill-btn danger" @click="askDelete(selArr)">删除</button>
        <button class="pill-btn" @click="openBulkMenu($event)">更多…</button>
        <button class="pill-btn" @click="selectAll">全选</button>
        <button class="pill-btn" @click="selection.clear()">取消选择</button>
      </div>
    </div>

    <div class="thead">
      <span></span>
      <button v-for="c in headCols" :key="c.cls" class="th" :class="[c.cls, { on: c.key && sort.by === c.key, static: !c.key }]" :disabled="!c.key" :title="c.cls === 'col-peers' ? '做种 / 下载人数：已连接 / 总数' : undefined" @click="c.key && toggleSort(c.key)">
        {{ c.label }}<span v-if="c.key && sort.by === c.key" class="sort-ind">{{ sortInd(c.key) }}</span>
      </button>
    </div>

    <div ref="scroller" class="list-scroll" @scroll.passive="onScroll">
      <div v-if="!list.length" class="empty">
        <div class="empty-ico">
          <Icon name="inbox" :size="24" :sw="1.9" />
        </div>
        <template v-if="torrents.size === 0">
          <strong>还没有任务</strong>
          <span>粘贴磁力链接或上传 .torrent 文件，就可以开始下载</span>
          <button class="btn primary empty-btn" @click="view.addOpen = true">添加种子</button>
        </template>
        <template v-else>
          <strong>没有符合条件的任务</strong>
          <span>换一个分组或搜索词试试</span>
          <button class="btn ghost empty-btn" @click="resetFilters">清空筛选</button>
        </template>
      </div>
      <div v-else class="v-inner" :style="{ height: totalH + 'px' }">
        <div class="v-win" :style="{ transform: `translateY(${start * rowH}px)` }">
          <div
            v-for="t in slice"
            :key="t.hash"
            class="trow"
            :class="{ sel: selection.has(t.hash), active: view.detailHash === t.hash }"
            tabindex="0"
            @click="onRowClick(t)"
            @keydown="onRowKey($event, t)"
            @contextmenu.prevent="openMenu($event, t)"
          >
            <button class="cbox" :class="{ on: selection.has(t.hash) }" :aria-label="'选择 ' + t.name" @click.stop="toggleSel(t.hash)">
              <Icon name="check" :size="12" :sw="2" />
            </button>
            <div class="nm">
              <span class="dot" :style="{ background: info(t).color }"></span>
              <div class="nm-txt">
                <div class="nm-title" :title="t.name">{{ t.name }}</div>
                <div class="nm-sub" :class="{ err: stateGroup(t.state) === 'error' }">
                  <template v-if="stateGroup(t.state) === 'error'">{{ stateInfo(t.state).label }}</template>
                  <template v-else>
                    <span class="sub-cat" :class="{ uncat: !t.category }" :title="t.category ? '分类：' + t.category : '未分类'">{{ t.category || '未分类' }}</span>
                    <span
                      v-for="tg in shownTags(t)"
                      :key="tg"
                      class="sub-tag"
                      :style="{ color: colorFor(tg), borderColor: colorFor(tg) }"
                      :title="'标签：' + tg"
                    >#{{ tg }}</span>
                    <span v-if="tagList(t).length > shownTags(t).length" class="sub-more" :title="tagList(t).slice(shownTags(t).length).join('、')">+{{ tagList(t).length - shownTags(t).length }}</span>
                    <span v-if="t.save_path" class="sub-path" :title="'保存路径：' + t.save_path">
                      <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M1.5 3.5h4.2l1.5 1.6h7.3v7.4h-13z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" /></svg>
                      <span class="sub-path-txt">{{ t.save_path }}</span>
                    </span>
                  </template>
                </div>
              </div>
            </div>
            <div class="prog">
              <div class="bar"><i :style="{ width: pctNum(t) * 100 + '%', background: barColor(t) }"></i></div>
              <div class="prog-text"><span class="pct">{{ fmtPct(t.progress) }}</span> · {{ progressNote(t) }}</div>
            </div>
            <div class="sp">
              <div :class="t.dlspeed > 0 ? 'dl' : 'zero'">↓ {{ spd(t.dlspeed) }}</div>
              <div :class="t.upspeed > 0 ? 'up' : 'zero'">↑ {{ spd(t.upspeed) }}</div>
            </div>
            <div class="col-spark">
              <SparkLine :series="rowSeries(t)" :height="22" :capacity="THISTORY" />
            </div>
            <div class="ratio" :class="{ ok: (t.ratio || 0) >= 1 }">{{ fmtRatio(t.ratio || 0) }}</div>
            <div class="col-peers" :title="peerTitle(t)">
              <div class="pl seed" :class="{ zero: !(t.num_seeds || 0) }">
                <span>种</span><b>{{ fmtNum(t.num_seeds || 0) }}<i>/</i>{{ fmtNum(t.num_complete || 0) }}</b>
              </div>
              <div class="pl leech" :class="{ zero: !(t.num_leechs || 0) }">
                <span>下</span><b>{{ fmtNum(t.num_leechs || 0) }}<i>/</i>{{ fmtNum(t.num_incomplete || 0) }}</b>
              </div>
            </div>
            <button class="icon-btn dots" aria-label="更多操作" @click.stop="openMenu($event, t)">
              <Icon name="dots" :size="16" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- 手机端：卡片流 -->
  <div v-else ref="scroller" class="m-list" @scroll.passive="onScroll">
    <div v-if="!list.length" class="empty m-empty">
      <template v-if="torrents.size === 0">
        <strong>还没有任务</strong>
        <span>点下方加号，粘贴磁力链接或选择 .torrent 文件</span>
      </template>
      <template v-else>
        <strong>没有符合条件的任务</strong>
        <span>换一个分组或清空搜索词试试</span>
      </template>
    </div>
    <div v-else class="v-inner" :style="{ height: totalH + 'px' }">
      <div class="v-win" :style="{ transform: `translateY(${start * rowH}px)` }">
        <div
          v-for="t in slice"
          :key="t.hash"
          class="mcard"
          :class="{ sel: selection.has(t.hash) }"
          @pointerdown="pressStart($event, t)"
          @pointermove="pressMove"
          @pointerup="pressCancel"
          @pointercancel="pressCancel"
          @pointerleave="pressCancel"
          @click="onCardClick(t)"
          @contextmenu.prevent
        >
          <div class="mc-r1">
            <button
              v-if="selection.size > 0"
              class="cbox"
              :class="{ on: selection.has(t.hash) }"
              :aria-label="'选择 ' + t.name"
              @click.stop="toggleSel(t.hash)"
            >
              <Icon name="check" :size="12" :sw="2" />
            </button>
            <span v-else class="dot" :style="{ background: info(t).color }"></span>
            <span class="mc-name">{{ t.name }}</span>
            <span class="mc-pct">{{ fmtPct(t.progress) }}</span>
          </div>
          <div class="bar"><i :style="{ width: pctNum(t) * 100 + '%', background: barColor(t) }"></i></div>
          <div class="mc-r3">
            <span class="mc-note" :class="{ err: stateGroup(t.state) === 'error' }">{{ progressNote(t) }}</span>
            <span class="mc-peers" :title="peerTitle(t)">
              <em class="pk seed">种</em>{{ t.num_seeds || 0 }}/{{ t.num_complete || 0 }}
              <em class="pk leech">下</em>{{ t.num_leechs || 0 }}/{{ t.num_incomplete || 0 }}
            </span>
            <span v-if="seedLike(t)" class="mc-right">
              <span :class="t.upspeed > 0 ? 'up' : 'zero'">↑ {{ spd(t.upspeed) }}</span>
              <span class="mc-ratio" :class="{ ok: (t.ratio || 0) >= 1 }">比例 {{ fmtRatio(t.ratio || 0) }}</span>
            </span>
            <span v-else class="mc-right">
              <span :class="t.dlspeed > 0 ? 'dl' : 'zero'">↓ {{ spd(t.dlspeed) }}</span>
              <span :class="t.upspeed > 0 ? 'up' : 'zero'">↑ {{ spd(t.upspeed) }}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

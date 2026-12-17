<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as api from '../api'
import {
  THISTORY,
  closeDetail,
  getTHist,
  loadedOnce,
  openPrompt,
  server,
  setDetailTab,
  tick,
  toast,
  torrents,
  ui,
  view,
  prefs,
} from '../store'
import type { TabKey, Torrent } from '../store'
import Icon from './Icon.vue'
import { fmtBytes, fmtDateTime, fmtDur, fmtEta, fmtNum, fmtPct, fmtRate, fmtRatio } from '../format'
import { describePeer, progressNote, stateGroup, stateInfo, trackerStatus } from '../states'
import type { PeerView } from '../states'
import { copyText } from '../clipboard'
import { actReannounce, actRecheck, actStart, actStop, askDelete } from '../actions'
import SparkLine from './SparkLine.vue'
import PieceStrip from './PieceStrip.vue'

const props = defineProps<{ hash: string }>()

const t = computed<Torrent | undefined>(() => torrents.get(props.hash))
const info = computed(() => stateInfo(t.value?.state || ''))
const stopped = computed(() => info.value.canStart)

const tabs: { key: TabKey; label: string }[] = [
  { key: 'overview', label: '概览' },
  { key: 'peers', label: '用户' },
  { key: 'trackers', label: 'Tracker' },
  { key: 'files', label: '文件' },
  { key: 'pieces', label: '分片' },
]
const tabKey = computed(() => view.detailTab)
function pickTab(k: TabKey) {
  setDetailTab(k)
}

// ---------- 单种子详情数据 ----------

const loading = ref(true)
const loadErr = ref('')
const propsData = ref<any>(null)
const files = ref<any[]>([])
const trackers = ref<any[]>([])
const webseeds = ref<any[]>([])
const pieces = ref<number[]>([])
let loadToken = 0

async function load(hash: string) {
  const token = ++loadToken
  loading.value = true
  loadErr.value = ''
  propsData.value = null
  files.value = []
  trackers.value = []
  webseeds.value = []
  pieces.value = []
  try {
    const [p, f, tr, ws, ps] = await Promise.all([
      api.getProperties(hash),
      api.getFiles(hash).catch(() => []),
      api.getTrackers(hash).catch(() => []),
      api.getWebseeds(hash).catch(() => []),
      api.getPieceStates(hash).catch(() => []),
    ])
    if (token !== loadToken) return
    propsData.value = p
    files.value = Array.isArray(f) ? f : []
    trackers.value = Array.isArray(tr) ? tr : []
    webseeds.value = Array.isArray(ws) ? ws : []
    pieces.value = Array.isArray(ps) ? ps : []
    loading.value = false
  } catch (e: any) {
    if (token !== loadToken) return
    loadErr.value = e?.message || '加载失败'
    loading.value = false
  }
}

// ---------- 用户（Peers）增量轮询 ----------

const peers = ref<PeerView[]>([])
let peersMap = new Map<string, PeerView>()
// 保留原始 peer 字段：增量同步里 qBittorrent 只返回变化的字段（可能不含 client/country/ip），必须合并而不是覆盖
let peersRaw = new Map<string, any>()
let peersRid = 0
let peersTimer: number | null = null
let lastFullPeersAt = 0
let needFullPeers = false
let peersPolling = false
let peersToken = 0

const PEER_STATIC_FIELDS = ['client', 'peer_id_client', 'country', 'country_code', 'ip', 'port', 'connection']

/** 把服务端返回的 peer 字段合并进已有对象：静态字段（客户端/国家/IP 等）为空时保留已有非空值 */
function mergePeerRaw(prev: any, p: any): any {
  const merged: any = { ...(prev || {}) }
  for (const [f, val] of Object.entries<any>(p || {})) {
    if (PEER_STATIC_FIELDS.includes(f) && (val === '' || val === null || val === undefined) && merged[f]) continue
    merged[f] = val
  }
  return merged
}

function applyPeers(d: any) {
  if (d.full_update) {
    lastFullPeersAt = Date.now()
    const prevRaw = peersRaw
    peersRaw = new Map()
    for (const [k, p] of Object.entries<any>(d.peers || {})) {
      // 全量响应里的 peer 也可能处于“刚连接、握手未完成”状态（client 为空），合并时同样保留旧的非空静态字段
      peersRaw.set(k, mergePeerRaw(prevRaw.get(k), p))
    }
  } else {
    // 增量响应里的 peer 经常把 client 等静态字段返回为空字符串；合并时保护，避免覆盖首次拿到的客户端/地理位置
    for (const [k, p] of Object.entries<any>(d.peers || {})) {
      const prev = peersRaw.get(k)
      if (!prev && !p.client && !p.peer_id_client) needFullPeers = true
      peersRaw.set(k, mergePeerRaw(prev, p))
    }
    for (const k of d.peers_removed || []) peersRaw.delete(k)
  }
  const map = new Map<string, PeerView>()
  for (const [k, raw] of peersRaw) map.set(k, describePeer(k, raw))
  peersMap = map
  peers.value = [...map.values()].sort((a, b) => b.dl - a.dl || b.up - a.up || a.addr.localeCompare(b.addr))
  if (typeof d.rid === 'number') peersRid = d.rid
}

function stopPeers() {
  peersPolling = false
  peersToken++
  if (peersTimer !== null) {
    clearTimeout(peersTimer)
    peersTimer = null
  }
}

function startPeers() {
  stopPeers()
  if (view.detailTab !== 'peers') return
  peersPolling = true
  pollPeers(peersToken)
}

async function pollPeers(my: number) {
  if (!peersPolling || my !== peersToken) return
  if (document.hidden) return
  try {
    const d = await api.torrentPeers(props.hash, peersRid)
    if (!peersPolling || my !== peersToken) return
    applyPeers(d)
    // 新 peer 出现或距上次全量超过 8 秒时，用 rid=0 做一次全量拉取，让 qBittorrent 有机会补齐 client/country 等静态字段
    const now = Date.now()
    if ((needFullPeers && now - lastFullPeersAt > 2500) || now - lastFullPeersAt > 8000) {
      needFullPeers = false
      peersRid = 0
    }
  } catch {
    /* 下一轮再试 */
  }
  if (!peersPolling || my !== peersToken) return
  peersTimer = window.setTimeout(() => {
    peersTimer = null
    pollPeers(my)
  }, 2000)
}

function onVis() {
  if (!document.hidden && peersPolling && peersTimer === null) pollPeers(peersToken)
}

const peerSummary = computed(() => {
  const ps = peers.value
  const seeds = ps.filter((p) => p.seed).length
  const incoming = ps.filter((p) => p.incoming).length
  return { total: ps.length, seeds, incoming, outgoing: ps.length - incoming }
})

// ---------- 概览 ----------

const metrics = computed(() => {
  const tt = t.value
  if (!tt) return []
  const g = stateGroup(tt.state)
  let remain: string
  if ((tt.progress || 0) >= 1) remain = '已完成'
  else if (g === 'downloading' && tt.state !== 'metaDL' && tt.state !== 'forcedMetaDL' && !['checkingDL', 'allocating', 'checkingResumeData', 'moving', 'queuedDL'].includes(tt.state)) remain = fmtEta(tt.eta).replace('还差 ', '')
  else remain = progressNote(tt)
  return [
    { k: '进度', v: fmtPct(tt.progress || 0) },
    { k: '大小', v: fmtBytes(tt.size || 0) },
    { k: '剩余', v: remain },
    { k: '已下载', v: fmtBytes(tt.downloaded || 0) },
    { k: '已上传', v: fmtBytes(tt.uploaded || 0) },
    { k: '比例', v: fmtRatio(tt.ratio || 0) },
  ]
})

const metaRows = computed(() => {
  const d = propsData.value || {}
  const tt = t.value
  const rows: { k: string; v: string; mono?: boolean; wide?: boolean; copy?: string }[] = []
  if (!tt) return rows
  rows.push({ k: '添加时间', v: fmtDateTime(d.addition_date || tt.added_on) })
  rows.push({ k: '完成时间', v: d.completion_date ? fmtDateTime(d.completion_date) : '—' })
  rows.push({ k: '做种时长', v: (tt.seeding_time || d.seeding_time || 0) > 0 ? fmtDur(tt.seeding_time || d.seeding_time) : '—' })
  rows.push({ k: '活动时长', v: fmtDur(d.time_elapsed || tt.time_active || 0) })
  rows.push({ k: '保存路径', v: d.save_path || tt.save_path || '—', mono: true, wide: true })
  // qBittorrent 5.x 用 pieces_num / is_private，旧版与部分版本用 pieces / private，两种都认
  const pieceTotal: number = d.pieces_num ?? d.pieces ?? 0
  if (d.piece_size) rows.push({ k: '分片', v: `${fmtBytes(d.piece_size)} × ${fmtNum(pieceTotal)} 片` })
  if (pieceTotal) rows.push({ k: '已拥有分片', v: `${fmtNum(d.pieces_have || 0)} / ${fmtNum(pieceTotal)}` })
  const priv = d.private ?? d.is_private
  if (priv !== undefined) rows.push({ k: '私有种子', v: priv ? '是' : '否' })
  if (d.nb_connections !== undefined) {
    const lim = d.nb_connections_limit
    rows.push({ k: '连接数', v: `${fmtNum(d.nb_connections || 0)} / ${lim !== undefined && lim > 0 ? fmtNum(lim) : '不限'}` })
  }
  if (d.dl_speed_avg !== undefined || d.up_speed_avg !== undefined) rows.push({ k: '平均速度', v: `↓ ${fmtRate(d.dl_speed_avg || 0)} · ↑ ${fmtRate(d.up_speed_avg || 0)}` })
  if (d.total_wasted !== undefined) rows.push({ k: '浪费数据', v: fmtBytes(d.total_wasted || 0) })
  if (d.created_by) rows.push({ k: '创建者', v: String(d.created_by) })
  if (d.creation_date) rows.push({ k: '创建时间', v: fmtDateTime(d.creation_date) })
  if (d.comment) rows.push({ k: '注释', v: String(d.comment), wide: true })
  const v1 = d.infohash_v1 || tt.infohash_v1 || tt.hash
  rows.push({ k: 'Infohash v1', v: v1, mono: true, wide: true, copy: v1 })
  if (d.infohash_v2 || tt.infohash_v2) {
    const v2 = d.infohash_v2 || tt.infohash_v2
    rows.push({ k: 'Infohash v2', v: v2, mono: true, wide: true, copy: v2 })
  }
  if (typeof d.reannounce === 'number' && d.reannounce > 0) rows.push({ k: '下次汇报', v: `约 ${fmtDur(d.reannounce)}后` })
  return rows
})

const chartSeries = computed(() => {
  tick.value
  const h = getTHist(props.hash)
  return [
    { values: h.d.slice(), color: 'var(--c-dl)' },
    { values: h.u.slice(), color: 'var(--c-teal)' },
  ]
})

// ---------- Tracker / 文件 / 分片 ----------

const realTrackers = computed(() =>
  trackers.value.filter((x) => x && typeof x.url === 'string' && !x.url.startsWith('**'))
)

function tnum(v: any): string {
  return typeof v === 'number' && v >= 0 ? fmtNum(v) : '—'
}

function trackerSub(tk: any): string {
  const tier = typeof tk.tier === 'number' && tk.tier >= 0 ? `Tier ${tk.tier + 1}` : ''
  const parts: string[] = []
  if (typeof tk.next_announce === 'number' && tk.next_announce > 0) parts.push(`约 ${fmtDur(tk.next_announce)}后汇报`)
  if (tier) parts.push(tier)
  return parts.join(' · ') || '—'
}

function splitPath(name: string) {
  const i = name.lastIndexOf('/')
  return i < 0 ? { base: name, dir: '' } : { base: name.slice(i + 1), dir: name.slice(0, i) }
}

async function onPrio(f: any, e: Event) {
  const val = Number((e.target as HTMLSelectElement).value)
  const old = f.priority
  f.priority = val
  try {
    await api.setFilePrio(props.hash, f.index, val)
  } catch (err: any) {
    f.priority = old
    ;(e.target as HTMLSelectElement).value = String(old)
    toast(err?.message || '设置优先级失败', 'err')
  }
}

// ---------- 详情抽屉：可拖拽调整宽度（桌面端，记住上次宽度） ----------
const DETAIL_W_KEY = 'qb-detail-width'
function readDetailWidth(): number {
  try {
    const n = Number(localStorage.getItem(DETAIL_W_KEY) || 486)
    if (!Number.isFinite(n)) return 486
    return Math.max(360, Math.min(960, Math.round(n)))
  } catch {
    return 486
  }
}
const detailWidth = ref(readDetailWidth())
const resizingDetail = ref(false)
let resizeStartX = 0
let resizeStartW = 0
function clampDetailWidth(w: number): number {
  const maxByViewport = Math.max(360, window.innerWidth - 120)
  return Math.round(Math.max(360, Math.min(Math.min(960, maxByViewport), w)))
}
function onDetailResizeMove(e: PointerEvent) {
  if (!resizingDetail.value) return
  // 抽屉贴在右侧：向左拖动（clientX 变小）宽度增大
  detailWidth.value = clampDetailWidth(resizeStartW + (resizeStartX - e.clientX))
  try {
    localStorage.setItem(DETAIL_W_KEY, String(detailWidth.value))
  } catch {}
}
function stopDetailResize() {
  if (!resizingDetail.value) return
  resizingDetail.value = false
  window.removeEventListener('pointermove', onDetailResizeMove)
  window.removeEventListener('pointerup', stopDetailResize)
  window.removeEventListener('pointercancel', stopDetailResize)
  document.body.style.removeProperty('user-select')
  document.body.style.removeProperty('cursor')
}
function startDetailResize(e: PointerEvent) {
  if (ui.mobile) return
  resizingDetail.value = true
  resizeStartX = e.clientX
  resizeStartW = detailWidth.value
  window.addEventListener('pointermove', onDetailResizeMove)
  window.addEventListener('pointerup', stopDetailResize)
  window.addEventListener('pointercancel', stopDetailResize)
  document.body.style.userSelect = 'none'
  document.body.style.cursor = 'col-resize'
  e.preventDefault()
}
function resetDetailWidth() {
  detailWidth.value = 486
  try {
    localStorage.setItem(DETAIL_W_KEY, '486')
  } catch {}
}
onBeforeUnmount(() => {
  stopDetailResize()
})

// ---------- 用户：手动添加 / 封禁 ----------
function refreshPeers() {
  peersRid = 0
  lastFullPeersAt = 0
  needFullPeers = false
  peersMap = new Map()
  peersRaw = new Map()
  startPeers()
}

function addPeersPrompt() {
  openPrompt({
    title: '添加用户',
    hint: '每行一个 ip:port；会向该任务手动添加指定的对等体。',
    label: '用户列表',
    multiline: true,
    value: '',
    placeholder: '1.2.3.4:6881',
    confirmText: '添加',
    validate: (v) => {
      const ls = v.split(/\n+/).map((x) => x.trim()).filter(Boolean)
      if (!ls.length) return '请输入至少一个 ip:port'
      if (ls.some((u) => !/^(\d{1,3}\.){3}\d{1,3}:\d+$/.test(u) && !/^\[?[0-9a-fA-F:]+\]?:\d+$/.test(u))) return '格式应为 ip:port'
      return null
    },
    onSubmit: async (v) => {
      await api.addPeers(props.hash, v.split(/\n+/).map((x) => x.trim()).filter(Boolean).join('\n'))
      toast('已添加用户', 'ok')
      refreshPeers()
    },
  })
}

async function banPeer(addr: string) {
  if (!addr.includes(':')) return
  try {
    await api.banPeers(addr)
    toast(`已封禁 ${addr}`, 'ok')
    refreshPeers()
  } catch (e: any) {
    toast(e?.message || '封禁失败', 'err')
  }
}

function banPeersPrompt() {
  openPrompt({
    title: '封禁用户',
    hint: '每行一个 ip:port（也可用空格/逗号分隔）；封禁后该用户将无法再连接本机。',
    label: '用户列表',
    multiline: true,
    value: '',
    placeholder: '1.2.3.4:6881',
    confirmText: '封禁',
    validate: (v) => {
      const ls = v.split(/[\s,，]+/).map((x) => x.trim()).filter(Boolean)
      if (!ls.length) return '请输入至少一个 ip:port'
      if (ls.some((u) => !/^(\d{1,3}\.){3}\d{1,3}:\d+$/.test(u) && !/^\[?[0-9a-fA-F:]+\]?:\d+$/.test(u))) return '格式应为 ip:port'
      return null
    },
    onSubmit: async (v) => {
      const ls = v.split(/[\s,，]+/).map((x) => x.trim()).filter(Boolean)
      await api.banPeers(ls.join('|'))
      toast(`已封禁 ${ls.length} 个用户`, 'ok')
      refreshPeers()
    },
  })
}

// ---------- 文件 / 文件夹重命名 ----------
async function refreshFiles() {
  try {
    const list = await api.getFiles(props.hash)
    files.value = Array.isArray(list) ? list : []
  } catch {
    /* 忽略刷新失败，下次再取 */
  }
}

function renameFilePrompt(f: any) {
  const n = String(f.name || '')
  const i = n.lastIndexOf('/')
  const base = i >= 0 ? n.slice(i + 1) : n
  const dir = i >= 0 ? n.slice(0, i + 1) : ''
  openPrompt({
    title: '重命名文件',
    label: '新文件名',
    value: base,
    confirmText: '重命名',
    validate: (v) => {
      if (!v) return '名称不能为空'
      if (/[\\/]/.test(v)) return '文件名不能包含 / 或 \\'
      return null
    },
    onSubmit: async (v) => {
      await api.renameTorrentFile(props.hash, n, dir + v)
      toast('已重命名文件', 'ok')
      await refreshFiles()
    },
  })
}

function renameFolderPrompt() {
  openPrompt({
    title: '重命名文件夹',
    hint: '填写“原文件夹路径 => 新文件夹路径”（例如 种子名/subtitles => 种子名/中文字幕）。',
    label: '重命名路径',
    value: '',
    placeholder: '旧路径 => 新路径',
    confirmText: '重命名',
    validate: (v) => {
      const p = v.split('=>').map((x) => x.trim())
      if (p.length !== 2 || !p[0] || !p[1]) return '请使用 旧路径 => 新路径 的格式'
      return null
    },
    onSubmit: async (v) => {
      const [o, n] = v.split('=>').map((x) => x.trim())
      await api.renameTorrentFolder(props.hash, o, n)
      toast('已重命名文件夹', 'ok')
      await refreshFiles()
    },
  })
}

const pieceCounts = computed(() => {
  let done = 0
  let dl = 0
  for (const s of pieces.value) {
    // qBittorrent WebAPI：0 = 未下载，1 = 正在下载，2 = 已下载
    if (s === 2) done++
    else if (s === 1) dl++
  }
  return { done, dl }
})

function tabCount(k: TabKey): number | null {
  if (k === 'peers') return peers.value.length || null
  if (k === 'trackers') return realTrackers.value.length || null
  if (k === 'files') return files.value.length || null
  return null
}

// ---------- 头部快捷操作 ----------

function toggleRun() {
  if (stopped.value) actStart([props.hash])
  else actStop([props.hash])
}
function doRecheck() {
  actRecheck([props.hash])
}
function doDelete() {
  askDelete([props.hash])
}

/** 移动端点“更多…”打开完整操作菜单（桌面在列表行上右键） */
function openMore() {
  view.menu = {
    open: true,
    hash: props.hash,
    x: ui.mobile ? 12 : Math.max(12, window.innerWidth - 486 - 236),
    y: ui.mobile ? 84 : 96,
  }
}

async function refreshTrackers() {
  try {
    const tr = await api.getTrackers(props.hash)
    trackers.value = Array.isArray(tr) ? tr : []
  } catch (e: any) {
    toast(e?.message || '刷新 Tracker 失败', 'err')
  }
}

function addTrackersPrompt() {
  openPrompt({
    title: '添加 Tracker',
    hint: '每行一个 Tracker 地址（http / https / udp / ws）。',
    label: 'Tracker 列表',
    value: '',
    placeholder: 'https://tracker.example.org/announce\nudp://tracker.example.org:6969/announce',
    multiline: true,
    confirmText: '添加',
    validate: (v) => {
      const lines = v.split(/\n+/).map((s) => s.trim()).filter(Boolean)
      if (!lines.length) return '请输入至少一个 Tracker 地址'
      if (lines.some((u) => !/^(https?|udp|wss?):\/\//i.test(u))) return 'Tracker 地址需以 http:// https:// udp:// 或 ws:// 开头'
      return null
    },
    onSubmit: async (v) => {
      await api.addTrackers(props.hash, v)
      toast('已添加 Tracker', 'ok')
      await refreshTrackers()
    },
  })
}

function editTrackerPrompt(tk: any) {
  openPrompt({
    title: '编辑 Tracker',
    hint: '修改该 Tracker 的地址（例如站点更换 passkey 后）。',
    label: 'Tracker 地址',
    value: tk.url || '',
    confirmText: '保存',
    validate: (v) => (!/^(https?|udp|wss?):\/\//i.test(v) ? 'Tracker 地址需以 http:// https:// udp:// 或 ws:// 开头' : null),
    onSubmit: async (v) => {
      await api.editTracker(props.hash, tk.url, v)
      toast('已修改 Tracker', 'ok')
      await refreshTrackers()
    },
  })
}

async function removeTracker(tk: any) {
  try {
    await api.removeTrackers(props.hash, tk.url)
    toast('已移除 Tracker', 'ok')
    await refreshTrackers()
  } catch (e: any) {
    toast(e?.message || '移除失败', 'err')
  }
}

async function copyField(text: string, label: string) {
  const ok = await copyText(text)
  toast(ok ? `已复制${label}` : '复制失败，请确认浏览器允许访问剪贴板', ok ? 'ok' : 'err')
}

function copyMagnet() {
  const tt = t.value
  if (!tt) return
  const text = tt.magnet_uri || `magnet:?xt=urn:btih:${tt.hash}&dn=${encodeURIComponent(tt.name || '')}`
  copyField(text, '磁力链接')
}

watch(
  tabKey,
  (k) => {
    if (k === 'peers') startPeers()
    else stopPeers()
  },
  { immediate: true }
)

onMounted(() => {
  document.addEventListener('visibilitychange', onVis)
  load(props.hash)
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVis)
  stopPeers()
  loadToken++
})
</script>

<template>
  <div class="detail-scrim" @click="closeDetail"></div>
  <aside class="detail glass" :class="{ full: ui.mobile, resizing: resizingDetail }" :style="ui.mobile ? undefined : { width: detailWidth + 'px' }" role="dialog" aria-modal="true" aria-label="种子详情">
    <div
      v-if="!ui.mobile"
      class="detail-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="拖动调整详情宽度，双击恢复默认宽度"
      title="拖动调整详情宽度，双击恢复默认宽度"
      @pointerdown="startDetailResize"
      @dblclick="resetDetailWidth"
    ></div>
    <header class="d-head">
      <div class="d-top">
        <button v-if="ui.mobile" class="d-back" @click="closeDetail">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6" /></svg>
          返回
        </button>
        <span v-else class="d-head-label">种子详情</span>
        <button v-if="!ui.mobile" class="icon-btn d-close" aria-label="关闭" @click="closeDetail">
          <Icon name="close" :size="16" />
        </button>
      </div>

      <div class="d-title-row">
        <span class="dot" :style="{ background: info.color }"></span>
        <h2 class="d-title">{{ t?.name || '种子不存在或已被删除' }}</h2>
      </div>
      <div v-if="t" class="d-sub">{{ info.label }} · {{ t.category || '未分类' }} · {{ t.save_path }}</div>
      <div v-if="t" class="d-actions">
        <button class="pill-btn" @click="toggleRun">{{ stopped ? '继续' : '暂停' }}</button>
        <button class="pill-btn" @click="doRecheck">强制重新校验</button>
        <button class="pill-btn" title="向该任务的全部 Tracker 强制重新汇报" @click="actReannounce([hash])">强制重新汇报</button>
        <button class="pill-btn" @click="copyMagnet">复制磁力</button>
        <button class="pill-btn" @click="openMore">更多…</button>
        <button class="pill-btn danger" @click="doDelete">删除</button>
      </div>
    </header>

    <nav class="d-tabs">
      <button v-for="tb in tabs" :key="tb.key" class="d-tab" :class="{ on: tabKey === tb.key }" @click="pickTab(tb.key)">
        {{ tb.label }}<span v-if="tabCount(tb.key) !== null" class="cnt">{{ tabCount(tb.key) }}</span>
      </button>
    </nav>

    <div class="d-body">
      <div v-if="!t" class="d-empty">{{ loadedOnce ? '该种子已不在任务列表中' : '正在加载任务…' }}</div>
      <template v-else>
        <div v-if="loadErr" class="d-err">
          详情加载失败：{{ loadErr }}
          <button class="pill-btn sm" @click="load(hash)">重试</button>
        </div>

        <!-- 概览 -->
        <template v-if="tabKey === 'overview'">
          <div class="d-card">
            <div class="d-chart-head">
              <span class="mut">近 90 秒速率</span>
              <span class="d-chart-leg">
                <span :class="t.dlspeed > 0 ? 'dl' : 'zero'">↓ {{ fmtRate(t.dlspeed || 0) }}</span>
                <span :class="t.upspeed > 0 ? 'up' : 'zero'">↑ {{ fmtRate(t.upspeed || 0) }}</span>
              </span>
            </div>
            <SparkLine :series="chartSeries" :height="64" :capacity="THISTORY" area />
          </div>

          <div class="d-sec-title">概况</div>
          <div class="d-metrics">
            <div v-for="m in metrics" :key="m.k" class="metric">
              <div class="k">{{ m.k }}</div>
              <div class="v">{{ m.v }}</div>
            </div>
          </div>

          <div class="d-sec-title">
            详细信息
            <span v-if="loading" class="mut" style="font-weight: 400">加载中…</span>
          </div>
          <div class="d-card kv">
            <template v-if="propsData">
              <div v-for="r in metaRows" :key="r.k" class="kv-row" :class="{ wide: r.wide }">
                <span class="k">{{ r.k }}</span>
                <span class="v" :class="{ mono: r.mono }">{{ r.v }}<button v-if="r.copy" class="copy-btn" @click="copyField(r.copy, r.k)">复制</button></span>
              </div>
            </template>
            <div v-else-if="!loadErr" class="d-skel">正在读取种子属性…</div>
          </div>
        </template>

        <!-- 用户 -->
        <template v-else-if="tabKey === 'peers'">
          <div class="p-sum">
            <span>已连接 {{ peerSummary.total }} 个</span>
            <span>做种 {{ peerSummary.seeds }}</span>
            <span>传入 {{ peerSummary.incoming }}</span>
            <span>传出 {{ peerSummary.outgoing }}</span>
            <span class="p-live"><i class="dot"></i>每 2 秒刷新</span>
          </div>
          <div class="p-tools">
            <button class="pill-btn sm" @click="addPeersPrompt">添加用户…</button>
            <button class="pill-btn sm" @click="banPeersPrompt">封禁用户…</button>
          </div>
          <div v-if="prefs.anonymousMode" class="p-hint">
            匿名模式已开启：qBittorrent 会隐藏对端客户端识别信息，因此大量用户显示为“未知客户端”。可在「选项 → BitTorrent → 隐私与发现」关闭匿名模式后查看真实客户端。
          </div>
          <div class="p-head"><span>客户端与地址</span><span class="ph-prog">对方拥有</span><span>速率</span><span>标记</span></div>
          <div v-if="!peers.length" class="d-empty sm">暂无已连接的用户</div>
          <div
            v-for="p in peers"
            :key="p.key"
            class="p-row"
            :title="p.rawFlags ? '原始标记：' + p.rawFlags : undefined"
          >
            <div class="p-client">
              <div class="c" :title="p.client">{{ p.client }}</div>
              <div class="a">
                <span class="p-addr" :title="p.addr">{{ p.addr }}</span>
                <span v-if="p.country" class="p-country" :title="'国家/地区：' + p.country">{{ p.country }}</span>
              </div>
            </div>
            <div class="p-prog">
              <div class="bar"><i :style="{ width: p.progress * 100 + '%', background: p.seed ? 'var(--c-teal)' : 'var(--c-dl)' }"></i></div>
              <span class="p-rate mut">{{ fmtPct(p.progress) }}</span>
            </div>
            <div class="p-rates">
              <span class="p-rate" :class="p.dl > 0 ? 'dl' : 'zero'">↓ {{ fmtRate(p.dl).replace(' ', '') }}</span>
              <span class="p-rate" :class="p.up > 0 ? 'up' : 'zero'">↑ {{ fmtRate(p.up).replace(' ', '') }}</span>
            </div>
            <div class="p-tags">
              <span v-for="tg in p.tags" :key="tg" class="tag">{{ tg }}</span>
              <button v-if="p.addr.includes(':')" class="peer-ban" title="封禁该用户" @click.stop="banPeer(p.addr)">封禁</button>
            </div>
          </div>
        </template>

        <!-- Tracker -->
        <template v-else-if="tabKey === 'trackers'">
          <div v-if="loading" class="d-skel">正在读取 Tracker…</div>
          <div v-else-if="!realTrackers.length" class="d-empty sm">没有可用的 Tracker</div>
          <div v-for="(tk, i) in realTrackers" :key="i" class="trk">
            <span class="st" :class="trackerStatus(tk.status || 0).tone"><i class="dot"></i>{{ trackerStatus(tk.status || 0).label }}</span>
            <div class="trk-url mono">{{ tk.url }}</div>
            <div class="trk-stats">
              <div class="t1">
                做种 {{ tnum(tk.num_seeds) }} · 下载 {{ tnum(tk.num_leeches) }} · 完成 {{ tnum(tk.num_downloaded) }}
              </div>
              <div class="t2" :class="{ err: trackerStatus(tk.status || 0).tone === 'err' }">{{ tk.msg || trackerSub(tk) }}</div>
            </div>
            <div class="trk-ops">
              <button class="pill-btn sm" title="编辑 Tracker 地址" @click="editTrackerPrompt(tk)">编辑</button>
              <button class="pill-btn sm danger" title="移除该 Tracker" @click="removeTracker(tk)">移除</button>
            </div>
          </div>
          <div class="trk-tools">
            <button class="pill-btn sm" @click="addTrackersPrompt">添加 Tracker</button>
          </div>
          <div v-if="realTrackers.length" class="trk-foot">
            <span>同层并列，上一层全部失败才启用下一层</span>
            <span>DHT {{ fmtNum(server.dht_nodes || 0) }} 节点</span>
          </div>

          <template v-if="webseeds.length">
            <div class="d-sec-title">HTTP 源（Web seed）</div>
            <div class="d-card kv">
              <div v-for="(w, i) in webseeds" :key="i" class="kv-row">
                <span class="v mono" style="text-align: left; word-break: break-all">{{ w.url }}</span>
              </div>
            </div>
          </template>
        </template>

        <!-- 文件 -->
        <template v-else-if="tabKey === 'files'">
          <div class="f-tools">
            <button class="pill-btn sm" @click="renameFolderPrompt">重命名文件夹…</button>
          </div>
          <div v-if="loading" class="d-skel">正在读取文件列表…</div>
          <div v-else-if="!files.length" class="d-empty sm">暂无文件信息</div>
          <div v-for="f in files" :key="f.index" class="f-row">
            <div class="f-name">
              <div class="f-base" :title="f.name">{{ splitPath(f.name).base }}</div>
              <div v-if="splitPath(f.name).dir" class="f-dir">{{ splitPath(f.name).dir }}</div>
            </div>
            <div class="f-side">
              <span class="f-size">{{ fmtBytes(f.size || 0) }}</span>
              <button class="pill-btn sm" title="重命名该文件" @click="renameFilePrompt(f)">重命名</button>
              <select class="mini-select" :value="f.priority" aria-label="文件优先级" @change="onPrio(f, $event)">
                <option :value="0">不下载</option>
                <option :value="1">普通</option>
                <option :value="6">高</option>
                <option :value="7">最高</option>
              </select>
            </div>
            <div class="f-bar">
              <div class="bar"><i :style="{ width: Math.max(0, Math.min(1, f.progress || 0)) * 100 + '%', background: f.priority === 0 ? 'var(--c-mute)' : 'var(--c-dl)' }"></i></div>
              <span class="f-pct">{{ fmtPct(f.progress || 0) }}</span>
            </div>
          </div>
        </template>

        <!-- 分片 -->
        <template v-else>
          <div class="d-card">
            <div class="d-chart-head">
              <span class="mut">分片分布</span>
              <span class="mut">每段代表若干相邻分片</span>
            </div>
            <PieceStrip v-if="pieces.length" :pieces="pieces" />
            <div v-else class="mut" style="font-size: 12px">{{ loading ? '正在读取分片状态…' : '暂无分片数据' }}</div>
          </div>
          <div class="d-sec-title">分片状态</div>
          <div class="d-card kv">
            <div class="kv-row"><span class="k">分片总数</span><span class="v">{{ fmtNum(pieces.length) }}</span></div>
            <div class="kv-row"><span class="k">已下载</span><span class="v">{{ fmtNum(pieceCounts.done) }}（{{ fmtPct(pieces.length ? pieceCounts.done / pieces.length : 0) }}）</span></div>
            <div class="kv-row"><span class="k">下载中</span><span class="v">{{ fmtNum(pieceCounts.dl) }}</span></div>
            <div v-if="propsData?.piece_size" class="kv-row"><span class="k">分片大小</span><span class="v">{{ fmtBytes(propsData.piece_size) }}</span></div>
          </div>
        </template>
      </template>
    </div>
  </aside>
</template>

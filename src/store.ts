import { reactive, ref, computed } from 'vue'
import * as api from './api'
import { ApiError, onUnauthorized, setApiVersion } from './api'
import { stateGroup, type StateGroup } from './states'
import { splitTags } from './format'

export interface Torrent {
  [key: string]: any
  hash: string
  name: string
  size: number
  total_size?: number
  progress: number
  dlspeed: number
  upspeed: number
  state: string
  category: string
  tags: string | string[]
  save_path: string
  added_on: number
  completion_on: number
  ratio: number
  eta: number
  num_seeds: number
  num_complete: number
  num_leechs: number
  num_incomplete: number
  amount_left: number
  downloaded: number
  uploaded: number
  seeding_time: number
  time_active: number
  tracker?: string
  content_path?: string
  availability?: number
}

export interface Category {
  name: string
  savePath: string
}

export type TabKey = 'overview' | 'peers' | 'trackers' | 'files' | 'pieces'
export type StatusFilter =
  | 'all'
  | 'downloading'
  | 'seeding'
  | 'completed'
  | 'stopped'
  | 'error'
  | 'other'
  | 'missing'
  | 'stalled'
  | 'stalled_up'
  | 'stalled_dl'
  | 'active'
  | 'inactive'
  | 'checking'
  | 'moving'
  | 'queued'
  | 'meta'

/** 侧栏状态筛选（对齐 qBittorrent 原版的多状态定位；按需增减可在此维护） */
export const STATUS_GROUPS: { key: StatusFilter; label: string; color: string; hint: string }[] = [
  { key: 'all', label: '全部', color: 'var(--muted)', hint: '所有任务' },
  { key: 'downloading', label: '下载中', color: 'var(--c-dl)', hint: '正在下载、获取元数据、下载校验中、等待下载、分配空间等' },
  { key: 'seeding', label: '做种中', color: 'var(--c-teal)', hint: '上传中、做种空闲、排队上传、做种校验中' },
  { key: 'completed', label: '已完成', color: 'var(--c-green)', hint: '进度 100% 的任务（包含做种中和已停止的，与 qBittorrent 桌面端口径一致）' },
  { key: 'stopped', label: '已暂停', color: 'var(--c-mute)', hint: '已停止的任务（包含暂停中的下载与做种）' },
  { key: 'error', label: '错误', color: 'var(--c-red)', hint: '出错或文件丢失的任务' },
  { key: 'missing', label: '丢失文件', color: 'var(--c-red)', hint: '状态为“丢失文件”（missingFiles）的任务' },
  { key: 'stalled', label: '停滞', color: 'var(--c-amber)', hint: '停滞上传或停滞下载的任务' },
  { key: 'stalled_up', label: '上传已暂停', color: 'var(--c-teal)', hint: '做种空闲 / stalledUP：没有可上传的连接（官方中文：上传已暂停）' },
  { key: 'stalled_dl', label: '下载已暂停', color: 'var(--c-amber)', hint: '下载停滞 / stalledDL：等待可用数据源（官方中文：下载已暂停）' },
  { key: 'active', label: '活动中', color: 'var(--c-dl)', hint: '正在传输或处理中的任务（有速率或处于下载/上传/校验/移动/获取元数据状态）' },
  { key: 'inactive', label: '静止', color: 'var(--c-mute)', hint: '不在传输中的任务：已暂停、排队、停滞等' },
  { key: 'checking', label: '校验中', color: 'var(--c-purple)', hint: '正在校验文件数据或恢复断点数据' },
  { key: 'moving', label: '移动中', color: 'var(--c-purple)', hint: '正在移动文件位置' },
  { key: 'queued', label: '排队中', color: 'var(--c-mute)', hint: '排队等待下载或上传的任务' },
  { key: 'meta', label: '获取元数据', color: 'var(--c-dl)', hint: '正在从磁力链接获取种子元数据' },
  { key: 'other', label: '其他', color: 'var(--c-amber)', hint: '状态还在同步中的任务，稍后会自动归类' },
]

const CHECKING_STATES = new Set(['checkingUP', 'checkingDL', 'checkingResumeData'])
const QUEUED_STATES = new Set(['queuedUP', 'queuedDL'])
const META_STATES = new Set(['metaDL', 'forcedMetaDL'])
const ACTIVE_STATES = new Set([
  'downloading', 'forcedDL', 'uploading', 'forcedUP', 'metaDL', 'forcedMetaDL',
  'checkingUP', 'checkingDL', 'checkingResumeData', 'moving', 'allocating',
])

/** 单个任务是否命中某个状态筛选（原版侧栏式细粒度状态） */
export function matchStatus(t: Torrent, f: StatusFilter): boolean {
  if (f === 'all') return true
  const s = String(t.state || '')
  switch (f) {
    case 'downloading':
    case 'seeding':
    case 'stopped':
    case 'error':
      return stateGroup(s) === f
    case 'other':
      return !['downloading', 'seeding', 'stopped', 'error'].includes(stateGroup(s))
    case 'completed':
      return (t.progress || 0) >= 1
    case 'missing':
      return s === 'missingFiles'
    case 'stalled':
      return s === 'stalledUP' || s === 'stalledDL'
    case 'stalled_up':
      return s === 'stalledUP'
    case 'stalled_dl':
      return s === 'stalledDL'
    case 'checking':
      return CHECKING_STATES.has(s)
    case 'moving':
      return s === 'moving'
    case 'queued':
      return QUEUED_STATES.has(s)
    case 'meta':
      return META_STATES.has(s)
    case 'active':
      return ACTIVE_STATES.has(s) || Number(t.dlspeed || 0) > 0 || Number(t.upspeed || 0) > 0
    case 'inactive':
      return !(ACTIVE_STATES.has(s) || Number(t.dlspeed || 0) > 0 || Number(t.upspeed || 0) > 0)
    default:
      return true
  }
}
export type SortKey = 'added_on' | 'name' | 'progress' | 'dlspeed' | 'upspeed' | 'ratio' | 'size' | 'eta'

export const HISTORY = 90
export const THISTORY = 60

export const session = reactive({
  status: 'checking' as 'checking' | 'out' | 'in',
  version: '',
  apiVersion: '',
  apiNum: [0, 0, 0] as [number, number, number],
  loginError: '',
  loggingIn: false,
})

export const torrents = reactive(new Map<string, Torrent>())
export const categories = reactive<Record<string, Category>>({})
export const tags = ref<string[]>([])

export const server = reactive({
  dl_info_speed: 0,
  up_info_speed: 0,
  dl_info_data: 0,
  up_info_data: 0,
  alltime_dl: 0,
  alltime_ul: 0,
  dl_rate_limit: 0,
  up_rate_limit: 0,
  free_space_on_disk: 0,
  dht_nodes: 0,
  connection_status: 'connected' as string,
  use_alt_speed_limits: false,
})

export const syncState = ref<'idle' | 'ok' | 'retry' | 'offline'>('idle')
export const tick = ref(0)
/** 是否已经收到过至少一次完整数据（用于区分“加载中”和“种子已不存在”） */
export const loadedOnce = ref(false)

export const speedHist = { dl: [] as number[], up: [] as number[] }
const tHist = new Map<string, { d: number[]; u: number[] }>()

export function getTHist(hash: string): { d: number[]; u: number[] } {
  let h = tHist.get(hash)
  if (!h) {
    h = { d: [], u: [] }
    tHist.set(hash, h)
  }
  return h
}

export const selection = reactive(new Set<string>())

export const filter = reactive({
  status: 'all' as StatusFilter,
  category: '',
  tag: '',
  query: '',
})

export const sort = reactive<{ by: SortKey; dir: 'asc' | 'desc' }>({ by: 'added_on', dir: 'desc' })

export const ui = reactive({
  mobile: false,
  lite: false,
  showSearch: false,
  filtersOpen: false,
  speedOpen: false,
  dragOver: false,
})

/** 各种功能弹窗的开关与目标；统一放这里，App.vue 负责挂载与 Esc 关闭 */
export const dialogs = reactive({
  category: null as null | { mode: 'manage' } | { mode: 'assign'; hashes: string[] },
  tags: null as string[] | null,
  limits: null as { hashes: string[]; mode: 'speed' | 'share' } | null,
  picker: null as { queue: { hash: string; name: string }[]; index: number; resume: boolean } | null,
  info: null as null | { tab: 'stats' | 'log' },
  settings: false,
  rss: false,
  search: false,
  uiPrefs: false,
})

export interface PromptState {
  open: boolean
  title: string
  hint: string
  label: string
  value: string
  placeholder: string
  multiline: boolean
  confirmText: string
  validate: ((v: string) => string | null) | null
  onSubmit: ((v: string) => Promise<void> | void) | null
}
export const promptState = reactive<PromptState>({
  open: false,
  title: '',
  hint: '',
  label: '',
  value: '',
  placeholder: '',
  multiline: false,
  confirmText: '确定',
  validate: null,
  onSubmit: null,
})

export function openPrompt(opts: Partial<PromptState> & { title: string; onSubmit: (v: string) => Promise<void> | void }) {
  Object.assign(promptState, {
    open: true,
    title: '',
    hint: '',
    label: '',
    value: '',
    placeholder: '',
    multiline: false,
    confirmText: '确定',
    validate: null,
    ...opts,
  })
}

/** 拖入窗口的 .torrent 文件（由 App.vue 捕获，AddDialog 消费） */
export const pendingFiles = ref<File[]>([])

/** 与限速相关的一小部分 qBittorrent 偏好设置（字节/秒，0 表示不限） */
export const prefs = reactive({
  alt_dl_limit: 0,
  alt_up_limit: 0,
  dl_limit: 0,
  up_limit: 0,
  confirmDeletion: true,
  confirmRecheck: true,
  anonymousMode: false,
  refreshInterval: 1500,
  loaded: false,
})

// ---------- 界面外观偏好（本地存储，VPS/本机均生效） ----------
export type UiTheme = 'light' | 'dark' | 'auto'
export interface UiPrefs {
  theme: UiTheme
  density: 'comfortable' | 'compact'
  motion: 'normal' | 'reduce'
}
const UI_PREF_KEY = 'qb-glass-ui-prefs-v1'
function loadUiPrefs(): UiPrefs {
  try {
    const j = JSON.parse(localStorage.getItem(UI_PREF_KEY) || '{}')
    return {
      theme: ['light', 'dark', 'auto'].includes(j.theme) ? j.theme : 'light',
      density: j.density === 'compact' ? 'compact' : 'comfortable',
      motion: j.motion === 'reduce' ? 'reduce' : 'normal',
    }
  } catch {
    return { theme: 'light', density: 'comfortable', motion: 'normal' }
  }
}
export const uiPrefs = reactive<UiPrefs>(loadUiPrefs())
const darkMq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null
export function resolvedTheme(): 'light' | 'dark' {
  return uiPrefs.theme === 'auto' ? (darkMq?.matches ? 'dark' : 'light') : uiPrefs.theme
}
export function applyUiPrefs() {
  const root = document.documentElement
  const resolved = resolvedTheme()
  root.dataset.theme = resolved
  root.dataset.density = uiPrefs.density
  root.dataset.motion = uiPrefs.motion
  const meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null
  if (meta) meta.content = resolved === 'dark' ? '#081726' : '#e3ecf2'
}
export function saveUiPrefs() {
  try {
    localStorage.setItem(UI_PREF_KEY, JSON.stringify({ ...uiPrefs }))
  } catch {
    /* 隐私模式等无法写入 localStorage 时仅本次会话生效 */
  }
  applyUiPrefs()
}
export function exportUiPrefs(): UiPrefs {
  return { ...uiPrefs }
}
export function importUiPrefs(obj: any) {
  if (!obj || typeof obj !== 'object') return
  if (['light', 'dark', 'auto'].includes(obj.theme)) uiPrefs.theme = obj.theme
  if (obj.density === 'compact' || obj.density === 'comfortable') uiPrefs.density = obj.density
  if (obj.motion === 'reduce' || obj.motion === 'normal') uiPrefs.motion = obj.motion
  saveUiPrefs()
}
if (darkMq && darkMq.addEventListener) {
  darkMq.addEventListener('change', () => {
    if (uiPrefs.theme === 'auto') applyUiPrefs()
  })
}

/** 会话实时速率采样（供统计图表使用，最多保留 180 个采样点） */
export const netHist = reactive({ dl: [] as number[], up: [] as number[] })

export async function loadPrefs() {
  try {
    const p = await api.getPreferences()
    prefs.alt_dl_limit = Number(p?.alt_dl_limit ?? 0)
    prefs.alt_up_limit = Number(p?.alt_up_limit ?? 0)
    prefs.dl_limit = Number(p?.dl_limit ?? 0)
    prefs.up_limit = Number(p?.up_limit ?? 0)
    prefs.confirmDeletion = p?.confirm_torrent_deletion !== false
    prefs.confirmRecheck = p?.confirm_torrent_recheck !== false
    prefs.anonymousMode = !!p?.anonymous_mode
    const ri = Number(p?.refresh_interval ?? 1500)
    prefs.refreshInterval = Number.isFinite(ri) ? Math.max(500, Math.min(10000, ri)) : 1500
    prefs.loaded = true
  } catch {
    /* 个别代理可能屏蔽 preferences 接口，拿不到就保持默认值，不影响其余功能 */
  }
}

export const view = reactive({
  detailHash: '',
  detailTab: 'overview' as TabKey,
  addOpen: false,
  menu: { open: false, x: 0, y: 0, hash: '', bulk: false },
  confirm: { open: false, hashes: [] as string[], count: 0, mode: 'delete' as 'delete' | 'recheck' },
})

export interface Toast {
  id: number
  text: string
  tone: 'ok' | 'err' | 'info'
}
export const toasts = reactive<Toast[]>([])

let toastSeq = 0
export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = ++toastSeq
  toasts.push({ id, text: String(text).slice(0, 140), tone })
  window.setTimeout(() => {
    const i = toasts.findIndex((t) => t.id === id)
    if (i >= 0) toasts.splice(i, 1)
  }, 3200)
}

// ---------- UI 初始化 ----------

export function initUi() {
  const mq = window.matchMedia('(max-width: 860px)')
  const apply = () => {
    ui.mobile = mq.matches
  }
  apply()
  mq.addEventListener?.('change', apply)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const cores = (navigator as any).hardwareConcurrency || 8
  const mem = (navigator as any).deviceMemory || 8
  ui.lite = reduced || cores <= 4 || mem <= 2
}

// ---------- 路由（hash 深链） ----------

function pushRoute(hash: string) {
  if ((location.hash || '') === (hash || '')) return
  history.replaceState(null, '', `${location.pathname}${location.search}${hash || ''}`)
}

export function routeFromLocation() {
  const h = location.hash || ''
  const m = h.match(/^#\/t\/([0-9a-fA-F]+)(?:\/(overview|peers|trackers|files|pieces))?/)
  if (m) {
    view.detailHash = m[1]
    view.detailTab = (m[2] as TabKey) || 'overview'
    view.addOpen = false
  } else {
    view.detailHash = ''
    view.addOpen = h === '#/add'
  }
}

export function openDetail(hash: string, tab: TabKey = 'overview') {
  view.detailHash = hash
  view.detailTab = tab
  pushRoute(`#/t/${hash}/${tab}`)
}

export function closeDetail() {
  view.detailHash = ''
  pushRoute('')
}

export function clearRoute() {
  pushRoute('')
}

export function setDetailTab(tab: TabKey) {
  view.detailTab = tab
  if (view.detailHash) pushRoute(`#/t/${view.detailHash}/${tab}`)
}

// ---------- 统计与筛选 ----------

export const statusCounts = computed(() => {
  const c = {} as Record<StatusFilter, number>
  for (const g of STATUS_GROUPS) c[g.key] = 0
  for (const t of torrents.values()) {
    for (const g of STATUS_GROUPS) {
      if (g.key === 'other') continue
      if (matchStatus(t, g.key)) c[g.key]++
    }
  }
  // “其他”只在真的出现未识别状态（例如 qBittorrent 暂时返回 unknown）时计数
  for (const t of torrents.values()) {
    if (!['downloading', 'seeding', 'stopped', 'error'].includes(stateGroup(t.state))) c.other++
  }
  return c
})

export const categoryList = computed(() =>
  Object.values(categories).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
)

export const categoryCounts = computed(() => {
  const m: Record<string, number> = {}
  for (const t of torrents.values()) {
    const c = t.category || ''
    if (c) m[c] = (m[c] || 0) + 1
  }
  return m
})

export const tagCounts = computed(() => {
  const m: Record<string, number> = {}
  for (const t of torrents.values()) {
    for (const tag of splitTags(t.tags)) m[tag] = (m[tag] || 0) + 1
  }
  return m
})

export const totals = computed(() => {
  let size = 0
  let done = 0
  for (const t of torrents.values()) {
    const s = t.size || t.total_size || 0
    size += s
    done += s * (t.progress || 0)
  }
  return { size, done, pct: size > 0 ? done / size : 0 }
})

/** 做种中的任务体积与数量（uploading / forcedUP / stalledUP / queuedUP / checkingUP） */
export const seedTotals = computed(() => {
  let size = 0
  let count = 0
  for (const t of torrents.values()) {
    if (stateGroup(t.state) === 'seeding') {
      size += t.size || t.total_size || 0
      count++
    }
  }
  const libSize = totals.value.size
  return { size, count, share: libSize > 0 ? size / libSize : 0 }
})

function cmpEta(a: number, b: number) {
  const na = !a || a >= 8640000 ? Number.MAX_SAFE_INTEGER : a
  const nb = !b || b >= 8640000 ? Number.MAX_SAFE_INTEGER : b
  return na - nb
}

export const visibleTorrents = computed<Torrent[]>(() => {
  const q = filter.query.trim().toLowerCase()
  const out: Torrent[] = []
  for (const t of torrents.values()) {
    if (filter.status !== 'all' && !matchStatus(t, filter.status)) continue
    if (filter.category && (t.category || '') !== filter.category) continue
    if (filter.tag && !splitTags(t.tags).includes(filter.tag)) continue
    if (q && !String(t.name || '').toLowerCase().includes(q)) continue
    out.push(t)
  }
  const dir = sort.dir === 'asc' ? 1 : -1
  const by = sort.by
  out.sort((a, b) => {
    let r = 0
    switch (by) {
      case 'name':
        r = String(a.name).localeCompare(String(b.name), 'zh-CN', { numeric: true })
        break
      case 'eta':
        r = cmpEta(a.eta, b.eta)
        break
      case 'size':
        r = (a.size || 0) - (b.size || 0)
        break
      case 'added_on':
        r = (a.added_on || 0) - (b.added_on || 0)
        break
      case 'dlspeed':
        r = (a.dlspeed || 0) - (b.dlspeed || 0)
        break
      case 'upspeed':
        r = (a.upspeed || 0) - (b.upspeed || 0)
        break
      case 'progress':
        r = (a.progress || 0) - (b.progress || 0)
        break
      case 'ratio':
        r = (a.ratio || 0) - (b.ratio || 0)
        break
      default:
        r = 0
    }
    if (r === 0) r = String(a.name).localeCompare(String(b.name), 'zh-CN', { numeric: true })
    return r * dir
  })
  return out
})

export function toggleSort(by: SortKey) {
  if (sort.by === by) sort.dir = sort.dir === 'asc' ? 'desc' : 'asc'
  else {
    sort.by = by
    sort.dir = by === 'name' || by === 'eta' ? 'asc' : 'desc'
  }
}

export function setStatus(s: StatusFilter) {
  filter.status = s
}

// ---------- 登录与会话 ----------

function parseVer(v: string): [number, number, number] {
  const p = v.trim().replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0)
  return [p[0] || 0, p[1] || 0, p[2] || 0]
}

function clearData() {
  torrents.clear()
  for (const k of Object.keys(categories)) delete categories[k]
  tags.value = []
  tHist.clear()
  speedHist.dl.length = 0
  speedHist.up.length = 0
  selection.clear()
  syncState.value = 'idle'
  loadedOnce.value = false
  tick.value = 0
  server.dl_info_speed = 0
  server.up_info_speed = 0
  server.alltime_dl = 0
  server.alltime_ul = 0
  prefs.alt_dl_limit = 0
  prefs.alt_up_limit = 0
  prefs.dl_limit = 0
  prefs.up_limit = 0
  prefs.loaded = false
}

/** 旧版 qBittorrent 没有 app/webapiVersion 或不可访问时，按程序版本推算 WebAPI 版本（保守取值） */
function inferApiVersion(ver: string): [number, number, number] {
  const m = /v?(\d+)\.(\d+)/i.exec(ver || '')
  if (!m) return [2, 6, 0]
  const maj = Number(m[1])
  const min = Number(m[2])
  if (maj >= 5) return min >= 2 ? [2, 15, 0] : min === 1 ? [2, 11, 4] : [2, 11, 0]
  if (maj === 4) {
    if (min >= 6) return [2, 9, 1]
    if (min === 5) return [2, 9, 0]
    if (min === 4) return [2, 8, 2]
    if (min === 3) return [2, 6, 1]
    if (min === 2) return [2, 3, 0]
    if (min === 1) return [2, 2, 0]
    return [2, 0, 0]
  }
  return [2, 6, 0]
}

async function loadVersionAndStart() {
  try {
    const ver = await api.getVersion()
    session.version = ver.trim()
    // 优先使用 app/webapiVersion；极旧版本或代理屏蔽时按 qBittorrent 版本推算一个保守的 WebAPI 版本
    const apiVer = await api.getWebApiVersion().catch(() => '')
    session.apiVersion = apiVer.trim()
    session.apiNum = parseVer(session.apiVersion)
    if (!session.apiNum[0]) {
      session.apiNum = inferApiVersion(session.version)
      session.apiVersion = `${session.apiNum[0]}.${session.apiNum[1]}.${session.apiNum[2]}（推算）`
    }
    setApiVersion(session.apiNum)
    await loadPrefs()
  } catch (e) {
    // 未登录/被封禁要让调用方感知并停在登录页；其他错误（个别代理屏蔽了版本接口）不拦着用
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) throw e
  }
  session.status = 'in'
  session.loginError = ''
  routeFromLocation()
  startSync()
}

let booted = false
export async function boot() {
  if (booted) return
  booted = true
  try {
    await loadVersionAndStart()
  } catch (e) {
    session.status = 'out'
  }
}

export async function doLogin(username: string, password: string) {
  if (session.loggingIn) return
  session.loggingIn = true
  session.loginError = ''
  try {
    await api.login(username, password)
    await loadVersionAndStart()
  } catch (e: any) {
    const status = e instanceof ApiError ? e.status : 0
    if (status === 401) session.loginError = '用户名或密码不正确'
    else if (status === 403) session.loginError = '登录失败次数过多，IP 已被暂时封禁，请稍后再试'
    else if (status === 0) session.loginError = '无法连接到 qBittorrent，请确认服务已启动'
    else session.loginError = e?.message || '登录失败'
  } finally {
    session.loggingIn = false
  }
}

export async function doLogout() {
  stopSync()
  try {
    await api.logout()
  } catch {
    /* ignore */
  }
  clearData()
  closeDetail()
  view.addOpen = false
  session.status = 'out'
  session.loginError = ''
  booted = false
}

onUnauthorized(() => {
  // 只有已经从控制台掉线才提示“会话过期”；首次打开页面时的 401 属于正常未登录状态
  const wasIn = session.status === 'in'
  stopSync()
  session.status = 'out'
  session.loginError = wasIn ? '会话已过期，请重新登录' : ''
  booted = false
})

// ---------- sync/maindata 增量同步 ----------

let rid = 0
let timer: number | null = null
let fails = 0
let running = false
let gen = 0

function pollInterval(): number {
  // 优先使用 qBittorrent 偏好里的“WebUI 同步刷新间隔”（默认 1500ms），限制在 500ms–10s
  let base = Number(prefs.refreshInterval) || 1500
  base = Math.max(500, Math.min(10000, base))
  const c = (navigator as any).connection
  if (c) {
    if (c.saveData) base = Math.max(base, 4500)
    else {
      const et = String(c.effectiveType || '')
      if (et.includes('2g')) base = Math.max(base, 5000)
      else if (et.includes('3g')) base = Math.max(base, 3000)
    }
  }
  return base
}

let inFlight = false
let flightGen = -1
let pendingRefresh = false

export function startSync() {
  if (running) return
  running = true
  rid = 0
  fails = 0
  inFlight = false
  flightGen = -1
  pendingRefresh = false
  const my = ++gen
  document.addEventListener('visibilitychange', onVisibility)
  // 首次同步强制拉一次：即使在后台标签页里打开也能拿到数据
  pollOnce(my, true)
}

export function stopSync() {
  running = false
  pendingRefresh = false
  gen++
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  document.removeEventListener('visibilitychange', onVisibility)
}

function onVisibility() {
  if (!running) return
  if (document.hidden) {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  } else if (timer === null) {
    pollOnce(gen)
  }
}

export function refreshNow() {
  if (!running) return
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  // 用户操作触发的刷新即使页面在后台（hidden）也立刻执行一次，避免操作后界面等不到变化
  pollOnce(gen, true)
}

function schedule(my: number, ms: number) {
  if (timer !== null) clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    pollOnce(my)
  }, ms)
}

async function pollOnce(my: number, force = false) {
  if (!running || my !== gen) return
  // 单飞：同一时间只允许一个 sync/maindata 请求；期间新的刷新需求合并为一次“待刷新”，
  // 当前响应处理完后再按顺序补一次，避免 rid 并发/乱序导致旧数据覆盖新数据
  if (inFlight && flightGen === my) {
    pendingRefresh = true
    return
  }
  if (document.hidden && !force) return
  inFlight = true
  flightGen = my
  let authFail = false
  try {
    const d = await api.maindata(rid)
    if (!running || my !== gen) return
    applyMainData(d)
    fails = 0
    syncState.value = 'ok'
    schedule(my, pollInterval())
  } catch (e: any) {
    if (!running || my !== gen) return
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
      authFail = true
      return
    }
    fails++
    syncState.value = fails > 3 ? 'offline' : 'retry'
    const delay = Math.min(12000, 1200 * Math.pow(2, Math.min(fails, 4)))
    schedule(my, delay)
  } finally {
    // 只有属于当前会话的请求才能清除单飞状态/触发补刷，避免旧会话迟到的响应干扰新会话
    if (flightGen === my) {
      inFlight = false
      if (pendingRefresh && !authFail && running && my === gen) {
        pendingRefresh = false
        if (timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        pollOnce(my, true)
      }
    }
  }
}

/** qBittorrent 5.x 的 torrent 对象不再带 hash 字段，只有 infohash_v1 / infohash_v2，这里统一补齐 */
function normalizeTorrent(raw: any, key: string): Torrent {
  if (raw && !raw.hash) raw.hash = raw.infohash_v1 || raw.infohash_v2 || key
  return raw
}

function applyMainData(d: any) {
  if (!d || typeof d !== 'object') return
  const list: Record<string, Torrent> = d.torrents || {}
  if (d.full_update) {
    const incoming = Object.keys(list)
    const seen = new Set(incoming)
    for (const k of [...torrents.keys()]) if (!seen.has(k)) torrents.delete(k)
    for (const k of incoming) torrents.set(k, normalizeTorrent(list[k], k))
    for (const k of Object.keys(categories)) delete categories[k]
    for (const [k, v] of Object.entries(d.categories || {})) {
      categories[k] = { name: (v as any)?.name || k, savePath: (v as any)?.savePath || '' }
    }
    tags.value = Array.isArray(d.tags) ? [...d.tags].sort() : []
    for (const k of [...tHist.keys()]) if (!seen.has(k)) tHist.delete(k)
  } else {
    for (const k of Object.keys(list)) {
      const patch: any = list[k]
      const prev = torrents.get(k)
      if (prev) {
        // 实测 qBittorrent 5.1.2：增量响应里的 torrent 可能只带发生变化的字段（例如只有 reannounce / seeding_time / last_activity），
        // 必须合并到旧对象上；直接替换会把 name、state、size 等字段弄丢，表现为分组数量对不上、出现“其他”
        const next: Torrent = { ...prev, ...patch }
        if (!next.hash) next.hash = next.infohash_v1 || next.infohash_v2 || k
        torrents.set(k, next)
      } else {
        torrents.set(k, normalizeTorrent({ ...patch }, k))
      }
    }
    for (const k of d.torrents_removed || []) {
      torrents.delete(k)
      tHist.delete(k)
    }
    for (const [k, v] of Object.entries(d.categories || {})) {
      categories[k] = { name: (v as any)?.name || k, savePath: (v as any)?.savePath || '' }
    }
    for (const k of d.categories_removed || []) delete categories[k]
    if (d.tags || d.tags_removed) {
      const set = new Set(tags.value)
      for (const t of d.tags || []) set.add(t)
      for (const t of d.tags_removed || []) set.delete(t)
      tags.value = [...set].sort()
    }
  }
  if (d.server_state) {
    Object.assign(server, d.server_state)
    netHist.dl.push(Number(d.server_state.dl_info_speed || 0))
    netHist.up.push(Number(d.server_state.up_info_speed || 0))
    if (netHist.dl.length > 180) {
      netHist.dl.splice(0, netHist.dl.length - 180)
      netHist.up.splice(0, netHist.up.length - 180)
    }
  }
  if (typeof d.rid === 'number') rid = d.rid

  // 清理已被移除任务的多选状态
  for (const h of [...selection]) {
    if (!torrents.has(h)) selection.delete(h)
  }
  // 正在查看详情的任务被外部删除时，切回列表
  if (view.detailHash && !torrents.has(view.detailHash)) {
    view.detailHash = ''
    if (location.hash.startsWith('#/t/')) history.replaceState(null, '', location.pathname + location.search)
  }

  speedHist.dl.push(server.dl_info_speed || 0)
  if (speedHist.dl.length > HISTORY) speedHist.dl.shift()
  speedHist.up.push(server.up_info_speed || 0)
  if (speedHist.up.length > HISTORY) speedHist.up.shift()

  for (const t of torrents.values()) {
    const h = getTHist(t.hash)
    h.d.push(t.dlspeed || 0)
    if (h.d.length > THISTORY) h.d.shift()
    h.u.push(t.upspeed || 0)
    if (h.u.length > THISTORY) h.u.shift()
  }
  loadedOnce.value = true
  tick.value++
}

// 调试/自动化测试用只读句柄（不参与业务逻辑）
if (typeof window !== 'undefined') {
  applyUiPrefs()
;(window as any).__qb = { view, dialogs, ui, promptState, torrents, selection, get sync() { return { state: syncState.value, fails, rid, running, timer: timer !== null, hidden: document.hidden, gen } } }
}

// 本地模拟 qBittorrent WebUI API v2 的服务端，用于开发调试与界面预览。
// 用法：node mock/server.mjs            （默认 127.0.0.1:8080，免登录）
//      MOCK_AUTH=1 node mock/server.mjs（需要登录，账号 admin / adminadmin）
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT || 8080)
const AUTH = process.env.MOCK_AUTH === '1'
const USERNAME = process.env.MOCK_USER || 'admin'
const PASSWORD = process.env.MOCK_PASSWORD || 'adminadmin'
const SESSION_COOKIE = 'SID'
const SESSION_VALUE = 'mock-session-' + crypto.createHash('md5').update(PASSWORD).digest('hex').slice(0, 12)

const now = () => Math.floor(Date.now() / 1000)
const GB = 1024 ** 3
const MB = 1024 * 1024

// ---------- 工具 ----------

function sha1(s) {
  return crypto.createHash('sha1').update(s).digest('hex')
}
function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex')
}
function rng(seed) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return function () {
    h += 0x6d2b79f5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers })
  res.end(body)
}
function sendText(res, status, text) {
  send(res, status, text, { 'Content-Type': 'text/plain; charset=utf-8' })
}
function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' })
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------- 基础数据 ----------

const categories = {
  影音: { name: '影音', savePath: '/data/downloads/media' },
  系统镜像: { name: '系统镜像', savePath: '/data/iso' },
  归档: { name: '归档', savePath: '/data/downloads/archive' },
  文档: { name: '文档', savePath: '/data/downloads/docs' },
}

const SPECS = [
  { name: 'Debian 13.2 全量镜像 amd64 DVD 合集', cat: '系统镜像', tags: ['镜像', '已校验'], sizeGB: 86, progress: 0.76, state: 'downloading', dl: 38.2, up: 1.1, days: 1, ratio0: 0.35 },
  { name: 'Ubuntu 26.04 LTS 桌面版与服务器版', cat: '系统镜像', tags: ['镜像'], sizeGB: 12.8, progress: 0.41, state: 'downloading', dl: 4.6, up: 0.2, days: 2, ratio0: 0.12 },
  { name: 'Fedora Workstation 43 全量安装包', cat: '系统镜像', tags: ['镜像'], sizeGB: 5.2, progress: 0.08, state: 'downloading', dl: 1.2, up: 0.1, days: 0.2, ratio0: 0.05 },
  { name: 'Arch Linux 2026.12 月度镜像与校验文件', cat: '系统镜像', tags: ['镜像'], sizeGB: 1.6, progress: 0.62, state: 'stalledDL', dl: 0.5, up: 0.02, days: 0.5, ratio0: 0.2 },
  { name: '某纪录片 4K HDR 合集（1950–2025）', cat: '影音', tags: ['收藏'], sizeGB: 640, progress: 0.63, state: 'error', dl: 0, up: 0, days: 9, ratio0: 0.18 },
  { name: 'ThinkPad X1 Carbon 系统恢复盘', cat: '系统镜像', tags: ['镜像', '收藏'], sizeGB: 18.5, progress: 1, state: 'uploading', dl: 0, up: 3.5, days: 14, ratio0: 2.4 },
  { name: '2026 年度归档资料包（01–12 月）', cat: '归档', tags: ['归档', '冷备份'], sizeGB: 920, progress: 1, state: 'uploading', dl: 0, up: 1.8, days: 30, ratio0: 1.36 },
  { name: '开源字体合集 Noto CJK 全字重', cat: '归档', tags: ['字体'], sizeGB: 4.8, progress: 1, state: 'uploading', dl: 0, up: 0.9, days: 22, ratio0: 5.12 },
  { name: 'Linux 内核源码 6.18 完整 tarball', cat: '归档', tags: ['源码'], sizeGB: 1.9, progress: 1, state: 'uploading', dl: 0, up: 0.3, days: 6, ratio0: 1.02 },
  { name: '电子书库 Calibre 1000 册', cat: '文档', tags: ['收藏'], sizeGB: 38, progress: 1, state: 'stoppedUP', dl: 0, up: 2.1, days: 45, ratio0: 0.35 },
  { name: 'Blender 开源电影 4K 原片合集', cat: '影音', tags: ['收藏', '开源'], sizeGB: 120, progress: 1, state: 'forcedUP', dl: 0, up: 2.2, days: 18, ratio0: 3.8 },
  { name: 'Ubuntu 24.04.3 旧版镜像', cat: '系统镜像', tags: ['镜像'], sizeGB: 5.6, progress: 0.27, state: 'stoppedDL', dl: 0, up: 0, days: 60, ratio0: 0.4 },
  { name: 'Proxmox VE 9.1 ISO 与离线包', cat: '系统镜像', tags: ['镜像'], sizeGB: 2.1, progress: 1, state: 'uploading', dl: 0, up: 0.6, days: 11, ratio0: 1.85 },
  { name: '家庭照片备份 2026 下半年（加密压缩包）', cat: '归档', tags: ['归档'], sizeGB: 210, progress: 0.45, state: 'downloading', dl: 12.4, up: 0.4, days: 3, ratio0: 0.08 },
  { name: '某游戏 4K 材质包', cat: '影音', tags: [], sizeGB: 1.2, progress: 0, state: 'metaDL', dl: 0, up: 0, days: 0.1, ratio0: 0 },
  { name: '论文与判例资料归档 2026', cat: '文档', tags: ['归档'], sizeGB: 3.4, progress: 0.92, state: 'queuedDL', dl: 3, up: 0.1, days: 0.3, ratio0: 0.1 },
  { name: '电影原声 FLAC 合集', cat: '影音', tags: ['收藏'], sizeGB: 26, progress: 1, state: 'stalledUP', dl: 0, up: 0.4, days: 26, ratio0: 1.76 },
  { name: 'macOS 兼容测试 ISO 合集', cat: '系统镜像', tags: ['镜像'], sizeGB: 9.4, progress: 0.95, state: 'downloading', dl: 6.8, up: 0.3, days: 0.8, ratio0: 0.3 },
]

const torrents = new Map()
const sims = new Map()
const dirty = new Set()
let removedSince = []

function makeTorrent(spec, i) {
  const hash = sha1(spec.name)
  const size = Math.round(spec.sizeGB * GB)
  const added = now() - Math.round(spec.days * 86400)
  const downloaded = Math.round(size * spec.progress)
  const uploaded = Math.round(downloaded * spec.ratio0)
  const complete = spec.progress >= 1
  return {
    hash,
    name: spec.name,
    size,
    total_size: size,
    progress: spec.progress,
    dlspeed: 0,
    upspeed: 0,
    state: spec.state,
    category: spec.cat,
    tags: spec.tags.join(', '),
    save_path: categories[spec.cat]?.savePath || '/data/downloads',
    added_on: added,
    completion_on: complete ? added + 5400 : 0,
    ratio: downloaded > 0 ? uploaded / downloaded : 0,
    eta: 8640000,
    num_seeds: 8 + Math.round(rng(spec.name + 's')() * 40),
    num_complete: 20 + Math.round(rng(spec.name + 'c')() * 120),
    num_leechs: 2 + Math.round(rng(spec.name + 'l')() * 18),
    num_incomplete: 10 + Math.round(rng(spec.name + 'i')() * 80),
    amount_left: Math.max(0, size - downloaded),
    downloaded,
    uploaded,
    priority: 1,
    seq_dl: false,
    force_start: spec.state === 'forcedUP',
    dl_limit: -1,
    up_limit: -1,
    ratio_limit: -2,
    seeding_time_limit: -2,
    inactive_seeding_time_limit: -2,
    seeding_time: complete ? 3600 * 6 + i * 2400 : 0,
    time_active: 3600 * 12 + i * 3600,
    tracker: 'tracker.example.org',
    availability: complete ? 12.4 : 1.6 + spec.progress * 3,
    last_activity: now() - 3,
    content_path: `${categories[spec.cat]?.savePath || '/data/downloads'}/${spec.name}`,
    auto_tmm: false,
    f_l_piece_prio: false,
    super_seeding: false,
    reannounce: 42 + i,
    magnet_uri: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(spec.name)}`,
  }
}

SPECS.forEach((spec, i) => {
  const t = makeTorrent(spec, i)
  torrents.set(t.hash, t)
  sims.set(t.hash, {
    dlAmp: spec.dl * MB,
    upAmp: spec.up * MB,
    phase: (i * 1.71) % 6.28,
    seedBase: t.num_seeds,
    leechBase: t.num_leechs,
    checkUntil: 0,
  })
})

// ---------- 仿真 ----------

let simClock = 0
let lastSim = Date.now()
let totalDlData = 3.42 * 1024 * GB
let totalUpData = 1.18 * 1024 * GB
let alltimeDl = 12.84 * 1024 * GB
let alltimeUp = 5.62 * 1024 * GB
let freeDisk = 318 * GB
let altSpeed = false
let dhtNodes = 318
// 常用偏好设置（速度限制单位为字节/秒，0 或 -1 表示不限）
const prefStore = {
  alt_dl_limit: 2 * MB,
  alt_up_limit: 512 * 1024,
  dl_limit: 0,
  up_limit: 0,
  save_path: '/data/downloads',
  temp_path_enabled: false,
  temp_path: '/data/downloads/temp',
  queueing_enabled: false,
  max_active_downloads: 3,
  max_active_uploads: 3,
  max_active_torrents: 5,
  listen_port: 61241,
  scheduler_enabled: false,
  schedule_from_hour: 8,
  schedule_from_min: 0,
  schedule_to_hour: 20,
  schedule_to_min: 0,
  // 选项-下载
  preallocate_all: false,
  incomplete_files_ext: false,
  auto_tmm_enabled: false,
  add_stopped_enabled: false,
  torrent_content_layout: 'Original',
  add_to_top_of_queue: false,
  dont_count_slow_torrents: false,
  max_active_checking_torrents: 999,
  add_trackers_enabled: false,
  add_trackers: '',
  add_trackers_from_url_enabled: false,
  add_trackers_url: '',
  // 选项-连接
  random_port: false,
  upnp: false,
  bittorrent_protocol: 0,
  max_connec: -1,
  max_connec_per_torrent: -1,
  max_uploads: -1,
  max_uploads_per_torrent: -1,
  limit_lan_peers: false,
  proxy_type: 'None',
  proxy_ip: '',
  proxy_port: 8080,
  ip_filter_enabled: false,
  ip_filter_path: '',
  // 选项-速度
  max_ratio_enabled: false,
  max_ratio: -1,
  max_ratio_act: 0,
  max_seeding_time_enabled: false,
  max_seeding_time: -1,
  max_inactive_seeding_time_enabled: false,
  max_inactive_seeding_time: -1,
  // 选项-BitTorrent
  dht: true,
  pex: true,
  lsd: true,
  anonymous_mode: false,
  encryption: 0,
  resolve_peer_countries: true,
  announce_to_all_tiers: true,
  announce_to_all_trackers: true,
  // 选项-RSS
  rss_processing_enabled: false,
  rss_auto_downloading_enabled: false,
  rss_download_repack_proper_episodes: true,
  rss_refresh_interval: 30,
  rss_max_articles_per_feed: 50,
  // 选项-Web UI
  web_ui_port: 8080,
  web_ui_session_timeout: 3600,
  web_ui_max_auth_fail_count: 5,
  web_ui_ban_duration: 3600,
  web_ui_clickjacking_protection_enabled: false,
  web_ui_csrf_protection_enabled: false,
  web_ui_host_header_validation_enabled: false,
  web_ui_secure_cookie_enabled: true,
  web_ui_reverse_proxy_enabled: false,
  // 选项-高级
  disk_cache: -1,
  disk_cache_ttl: 60,
  async_io_threads: 10,
  hashing_threads: 1,
  file_pool_size: 100,
  checking_memory_use: 32,
  disk_queue_size: 1048576,
  confirm_torrent_deletion: true,
  confirm_torrent_recheck: true,
  enable_embedded_tracker: false,
  embedded_tracker_port: 9000,
  alternative_webui_enabled: false,
  scan_dirs: {},
  web_ui_username: 'admin',
  web_ui_password: '',
  confirm_torrent_deletion: true,
  confirm_torrent_recheck: true,
  max_ratio: -1,
  max_seeding_time: -1,
  max_inactive_seeding_time: -1,
}

// 额外的 Tracker 修改（增/改/删后覆盖默认列表）
const trackerOverrides = new Map()
const rssFeeds = new Map()
const rssItemMap = new Map() // full path -> { folder?: true, url?, articles?, updated? }
const rssRulesMap = new Map()
let searchSeq = 0
const searchJobs = new Map()
const searchPluginsList = [
  { name: 'mock', fullName: 'Mock 演示站点', version: '1.0', description: '模拟搜索插件', enabled: true, supportedCategories: [{ id: 'all', name: '全部' }, { id: 'movies', name: '电影' }, { id: 'music', name: '音乐' }] },
]
const fileRenameOverride = new Map()
const folderRenameOverride = new Map()

function simulate(dt) {
  simClock += dt
  let sumDl = 0
  let sumUp = 0
  for (const t of torrents.values()) {
    const s = sims.get(t.hash)
    if (!s) continue
    if (s.checkUntil) {
      if (Date.now() >= s.checkUntil) {
        s.checkUntil = 0
        t.state = t.progress >= 1 ? 'uploading' : 'downloading'
      } else {
        t.dlspeed = 0
        t.upspeed = 0
        t.eta = 8640000
        continue
      }
    }
    const g = t.state
    if (g === 'downloading' || g === 'forcedDL') {
      const w1 = 0.66 + 0.26 * Math.sin(simClock * 0.33 + s.phase) + 0.1 * Math.sin(simClock * 0.83 + s.phase * 2.1)
      t.dlspeed = Math.max(0, Math.round(s.dlAmp * Math.max(0.18, w1)))
      const w2 = 0.7 + 0.3 * Math.sin(simClock * 0.21 + s.phase * 1.7)
      t.upspeed = Math.max(0, Math.round(s.upAmp * Math.max(0.2, w2)))
      t.downloaded = Math.min(t.size, t.downloaded + t.dlspeed * dt)
      t.uploaded += t.upspeed * dt
      t.progress = Math.min(1, t.downloaded / t.size)
      t.amount_left = Math.max(0, t.size - t.downloaded)
      if (t.progress >= 1) {
        t.progress = 1
        t.amount_left = 0
        t.state = 'uploading'
        t.completion_on = now()
        t.dlspeed = 0
        s.phase += 1.3
      }
      t.eta = t.dlspeed > 0 ? Math.round(t.amount_left / t.dlspeed) : 8640000
      t.ratio = t.downloaded > 0 ? t.uploaded / t.downloaded : 0
      t.time_active += dt
      t.last_activity = now()
    } else if (g === 'uploading' || g === 'forcedUP' || g === 'stalledUP' || g === 'queuedUP') {
      const seeded = g === 'uploading' || g === 'forcedUP'
      const w = 0.62 + 0.34 * Math.sin(simClock * 0.27 + s.phase) + 0.08 * Math.sin(simClock * 0.71 + s.phase)
      t.upspeed = seeded ? Math.max(0, Math.round(s.upAmp * Math.max(0.15, w))) : 0
      t.dlspeed = 0
      t.uploaded += t.upspeed * dt
      t.ratio = t.downloaded > 0 ? t.uploaded / t.downloaded : 0
      t.seeding_time += dt
      t.time_active += dt
      t.last_activity = now()
      t.eta = 8640000
    } else {
      t.dlspeed = 0
      t.upspeed = 0
      if (t.progress >= 1) t.eta = 8640000
    }
    if (g === 'downloading' || g === 'uploading' || g === 'forcedUP') {
      t.num_seeds = Math.max(0, s.seedBase + Math.round(3 * Math.sin(simClock * 0.5 + s.phase)))
      t.num_leechs = Math.max(0, s.leechBase + Math.round(2 * Math.cos(simClock * 0.4 + s.phase)))
    }
    sumDl += t.dlspeed
    sumUp += t.upspeed
  }
  totalDlData += sumDl * dt
  totalUpData += sumUp * dt
  alltimeDl += sumDl * dt
  alltimeUp += sumUp * dt
  freeDisk = Math.max(0, freeDisk - sumDl * dt * 0.35)
  dhtNodes = 300 + Math.round(18 * Math.sin(simClock * 0.11) + 10 * Math.sin(simClock * 0.37))
  return { sumDl, sumUp }
}

function severState() {
  let sumDl = 0
  let sumUp = 0
  for (const t of torrents.values()) {
    sumDl += t.dlspeed
    sumUp += t.upspeed
  }
  return {
    dl_info_speed: sumDl,
    up_info_speed: sumUp,
    dl_info_data: Math.round(totalDlData),
    up_info_data: Math.round(totalUpData),
    alltime_dl: Math.round(alltimeDl),
    alltime_ul: Math.round(alltimeUp),
    dl_rate_limit: altSpeed ? prefStore.alt_dl_limit : prefStore.dl_limit,
    up_rate_limit: altSpeed ? prefStore.alt_up_limit : prefStore.up_limit,
    dht_nodes: dhtNodes,
    connection_status: 'connected',
    free_space_on_disk: Math.round(freeDisk),
    use_alt_speed_limits: altSpeed,
    queueing: true,
    refresh_interval: 1500,
  }
}

function tickSim() {
  const t = Date.now()
  const dt = Math.min(5, Math.max(0.05, (t - lastSim) / 1000))
  lastSim = t
  return simulate(dt)
}

// 先跑一下，把初始速度填上
simulate(0.01)

// ---------- 详情生成 ----------

function pieceInfo(t) {
  const pieceSize = t.size > 200 * GB ? 16 * MB : t.size > 20 * GB ? 8 * MB : 4 * MB
  const pieces = Math.max(12, Math.round(t.size / pieceSize))
  return { pieceSize, pieces }
}

function buildProperties(t) {
  const s = sims.get(t.hash)
  const { pieceSize, pieces } = pieceInfo(t)
  const have = Math.round(pieces * t.progress)
  return {
    hash: t.hash,
    name: t.name,
    infohash_v1: t.hash,
    infohash_v2: sha256(t.name),
    save_path: t.save_path,
    addition_date: t.added_on,
    completion_date: t.completion_on,
    creation_date: t.added_on - 86400 * 21,
    created_by: 'qBittorrent 5.3.1 (mock)',
    comment: t.category === '影音' ? '模拟数据：用于界面调试，无实际内容' : '',
    piece_size: pieceSize,
    pieces_num: pieces,
    pieces_have: t.progress >= 1 ? pieces : have,
    is_private: false,
    private: false,
    total_wasted: Math.round(t.downloaded * 0.004),
    dl_speed: t.dlspeed,
    up_speed: t.upspeed,
    dl_speed_avg: Math.round((s.dlAmp || 1) * 0.64),
    up_speed_avg: Math.round((s.upAmp || 1) * 0.58),
    eta: t.eta,
    last_seen: now() - 2,
    peers: Math.max(1, Math.round(t.num_leechs * 0.7)),
    peers_total: 30 + Math.round(rng(t.name + 'pt')() * 60),
    seeds: Math.max(1, Math.round(t.num_seeds * 0.6)),
    seeds_total: t.num_complete,
    nb_connections: 12 + Math.round(rng(t.name + 'nc')() * 60),
    nb_connections_limit: 500,
    time_elapsed: Math.round(t.time_active),
    seeding_time: Math.round(t.seeding_time),
    share_ratio: Math.round(t.ratio * 100) / 100,
    dl_limit: -1,
    up_limit: -1,
    total_size: t.size,
    total_downloaded: Math.round(t.downloaded),
    total_downloaded_session: Math.round(t.downloaded * 0.18),
    total_uploaded: Math.round(t.uploaded),
    total_uploaded_session: Math.round(t.uploaded * 0.12),
    reannounce: 42,
  }
}

const FILE_LAYOUTS = {
  系统镜像: (t) => [
    { name: `${t.name}.iso`, w: 0.9999 },
    { name: 'SHA256SUMS', w: 0.00003 },
    { name: 'SHA256SUMS.sig', w: 0.00002 },
    { name: 'README.txt', w: 0.00005 },
  ],
  影音: (t) => [
    { name: `${t.name}/disc01.mkv`, w: 0.46 },
    { name: `${t.name}/disc02.mkv`, w: 0.42 },
    { name: `${t.name}/disc03.mkv`, w: 0.09 },
    { name: `${t.name}/subtitles/zh-Hans.ass`, w: 0.002 },
    { name: `${t.name}/poster.jpg`, w: 0.001 },
  ],
  归档: (t) => [
    { name: `${t.name}/part01.tar.zst`, w: 0.6 },
    { name: `${t.name}/part02.tar.zst`, w: 0.399 },
    { name: `${t.name}/manifest.sha256`, w: 0.001 },
  ],
  文档: (t) => [
    { name: `${t.name}.pdf`, w: 0.7 },
    { name: `${t.name}-附件.zip`, w: 0.29 },
    { name: 'index.csv', w: 0.01 },
  ],
}

const filePrioOverride = new Map()

function buildFiles(t) {
  const layout = (FILE_LAYOUTS[t.category] || FILE_LAYOUTS['文档'])(t)
  const { pieceSize } = pieceInfo(t)
  const totalW = layout.reduce((a, b) => a + b.w, 0)
  const doneBytes = t.size * t.progress
  let offset = 0
  const overrides = filePrioOverride.get(t.hash)
  const fileRen = fileRenameOverride.get(t.hash)
  const folderRen = folderRenameOverride.get(t.hash)
  return layout.map((f, idx) => {
    const size = Math.max(1024, Math.round((f.w / totalW) * t.size))
    const p = size > 0 ? Math.max(0, Math.min(1, (doneBytes - offset) / size)) : 1
    const range = [Math.floor(offset / pieceSize), Math.max(0, Math.floor((offset + size - 1) / pieceSize))]
    let nm = f.name
    if (fileRen && fileRen.has(f.name)) nm = fileRen.get(f.name)
    if (folderRen) {
      for (const [o, n] of folderRen) {
        if (nm === o) nm = n
        else if (nm.startsWith(o + '/')) nm = n + nm.slice(o.length)
      }
    }
    const item = {
      index: idx,
      name: nm,
      size,
      progress: p,
      priority: overrides && overrides.has(idx) ? overrides.get(idx) : 1,
      is_seed: t.progress >= 1,
      piece_range: range,
      availability: t.progress >= 1 ? 1 : 0.6 + 0.4 * rng(t.name + idx)(),
    }
    offset += size
    return item
  })
}

function buildTrackers(t) {
  if (trackerOverrides.has(t.hash)) return trackerOverrides.get(t.hash)
  const r = rng(t.name + 'trk')
  const jitter = (base, span) => base + Math.round(r() * span)
  return [
    { url: 'https://tracker.example.org/announce', status: 2, tier: 0, num_peers: jitter(640, 380), num_seeds: jitter(280, 160), num_leeches: jitter(18, 24), num_downloaded: jitter(8000, 6000), msg: '', next_announce: 48 + Math.round(r() * 40), min_announce: 1800 },
    { url: 'https://backup.example.net/announce', status: 1, tier: 0, num_peers: -1, num_seeds: -1, num_leeches: -1, num_downloaded: -1, msg: '' },
    { url: 'udp://open.stealth.si:80/announce', status: 2, tier: 1, num_peers: jitter(60, 40), num_seeds: jitter(40, 50), num_leeches: jitter(2, 8), num_downloaded: jitter(1500, 2500), msg: '', next_announce: 120 + Math.round(r() * 60), min_announce: 1800 },
    { url: 'udp://tracker.opentrackr.org:1337/announce', status: 4, tier: 1, num_peers: -1, num_seeds: -1, num_leeches: -1, num_downloaded: -1, msg: 'connection timed out' },
    { url: '** [DHT] **', status: 0, tier: -1, num_peers: dhtNodes, num_seeds: -1, num_leeches: -1, num_downloaded: -1, msg: '' },
    { url: '** [PeX] **', status: 0, tier: -1, num_peers: jitter(20, 30), num_seeds: -1, num_leechs: -1, num_downloaded: -1, msg: '' },
    { url: '** [LSD] **', status: 0, tier: -1, num_peers: 0, num_seeds: -1, num_leeches: -1, num_downloaded: -1, msg: '' },
  ]
}

function buildWebseeds(t) {
  if (t.category === '系统镜像') {
    return [{ url: `https://mirror.example.org/${encodeURIComponent(t.name.split(' ')[0].toLowerCase())}/` }]
  }
  return []
}

function buildPieceStates(t) {
  const { pieces } = pieceInfo(t)
  const done = Math.floor(pieces * t.progress)
  const window = t.state === 'downloading' || t.state === 'forcedDL' ? 5 : 0
  const out = new Array(pieces)
  for (let i = 0; i < pieces; i++) {
    if (i < done) out[i] = 2
    else if (i < done + window) out[i] = 1
    else out[i] = 0
  }
  if (t.progress >= 1) out.fill(2)
  return out
}

const PEER_CLIENTS = ['qBittorrent 5.3.1', 'qBittorrent 4.6.7', 'Transmission 4.1.5', 'libTorrent 2.0.9', 'Deluge 2.1.1', 'Tixati 3.29', 'rTorrent 0.16.2']

function buildPeers(t) {
  const r = rng(t.name + 'peer' + Math.floor(simClock / 30))
  const active = t.state === 'downloading' || t.state === 'forcedDL' || t.state === 'uploading' || t.state === 'forcedUP' || t.state === 'stalledUP'
  const count = active ? 14 + Math.round(r() * 10) : 5 + Math.round(r() * 4)
  const peers = {}
  let totalDl = 0
  for (let i = 0; i < count; i++) {
    const ip = `${[45, 78, 91, 103, 141, 185, 193, 200][Math.floor(r() * 8)]}.${Math.floor(r() * 255)}.${Math.floor(r() * 255)}.${1 + Math.floor(r() * 253)}`
    const port = 6881 + Math.floor(r() * 40000)
    const seed = r() < 0.32
    const progress = seed ? 1 : 0.15 + r() * 0.8
    const client = PEER_CLIENTS[Math.floor(r() * PEER_CLIENTS.length)]
    const incoming = r() < 0.38
    const encrypted = r() > 0.12
    const utp = r() > 0.35
    const conntype = utp ? 'μTP' : 'TCP'
    const tokens = []
    if (t.state === 'downloading' || t.state === 'forcedDL') {
      if (!seed && r() < 0.7) tokens.push('D')
      else if (!seed) tokens.push('d')
    }
    if (seed && r() < 0.5) tokens.push('U')
    if (incoming) tokens.push('I')
    if (encrypted) tokens.push('E')
    if (utp) tokens.push('P')
    let dl = 0
    let up = 0
    if (active && tokens.includes('D')) dl = Math.round((0.2 + r() * 3.4) * MB)
    if (active && tokens.includes('U')) up = Math.round((0.05 + r() * 0.7) * MB)
    if (active) totalDl += dl
    peers[`${ip}:${port}`] = {
      ip,
      port,
      connection: conntype,
      flags: 0,
      flags_desc: tokens.join(' '),
      client,
      peer_id_client: client,
      progress,
      dl_speed: dl,
      up_speed: up,
      downloaded: Math.round(r() * t.size * 0.4),
      uploaded: Math.round(r() * t.size * 0.1),
      relevance: Math.round(r() * 1.0 * 100) / 100,
      country: '',
    }
  }
  // 让 peer 的下载速度之和贴近种子自身的下载速度
  if ((t.state === 'downloading' || t.state === 'forcedDL') && totalDl > 0 && t.dlspeed > 0) {
    const k = t.dlspeed / totalDl
    for (const p of Object.values(peers)) p.dl_speed = Math.round(p.dl_speed * k)
  }
  return peers
}

// ---------- API ----------

function isAuthed(req) {
  if (!AUTH) return true
  return String(req.headers.cookie || '').includes(`${SESSION_COOKIE}=${SESSION_VALUE}`)
}

async function readBody(req, limit = 8 * MB) {
  const chunks = []
  let len = 0
  for await (const c of req) {
    len += c.length
    if (len > limit) throw new Error('body too large')
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '')
  const fields = {}
  const files = []
  if (!m) return { fields, files }
  const boundary = '--' + (m[1] || m[2]).trim()
  const parts = buf.toString('latin1').split(boundary).slice(1)
  for (const part of parts) {
    if (part.startsWith('--')) break
    const idx = part.indexOf('\r\n\r\n')
    if (idx < 0) continue
    const head = part.slice(0, idx)
    const body = part.slice(idx + 4).replace(/\r\n$/, '')
    const nameM = /name="([^"]*)"/.exec(head)
    if (!nameM) continue
    const fileM = /filename="([^"]*)"/.exec(head)
    if (fileM) {
      files.push({ field: nameM[1], filename: Buffer.from(fileM[1], 'latin1').toString('utf8'), size: body.length })
    } else {
      fields[nameM[1]] = Buffer.from(body, 'latin1').toString('utf8')
    }
  }
  return { fields, files }
}

let mainRid = 0
let publishedTags = new Set()
let publishedCats = new Set()
let peersRidSeq = 0

// 模拟 qBittorrent 5.x 的列表对象：没有 hash 字段，只有 infohash_v1 / infohash_v2
function publicTorrent(t) {
  const { hash, ...rest } = t
  return { ...rest, infohash_v1: hash, infohash_v2: sha256(t.name) }
}

// 模拟真实 qBittorrent 5.1.2 的增量行为：已存在任务的增量更新只带发生变化的字段（部分对象），
// 新加入的任务第一次出现时带完整对象。这样前端的增量合并逻辑能被测试覆盖到。
const bornSinceFull = new Set()
const PARTIAL_FIELDS = [
  'state', 'dlspeed', 'upspeed', 'progress', 'downloaded', 'uploaded', 'ratio', 'eta', 'amount_left',
  'num_seeds', 'num_leechs', 'num_complete', 'num_incomplete', 'seeding_time', 'time_active', 'last_activity',
  'completion_on', 'availability', 'force_start', 'reannounce',
  'name', 'category', 'tags', 'save_path', 'content_path', 'dl_limit', 'up_limit', 'seq_dl', 'super_seeding',
  'auto_tmm', 'priority', 'ratio_limit', 'seeding_time_limit', 'inactive_seeding_time_limit', 'save_path_changed',
]
function partialTorrent(t) {
  const out = {}
  for (const k of PARTIAL_FIELDS) if (k in t) out[k] = t[k]
  return out
}

function activeState(s) {
  return ['downloading', 'forcedDL', 'stalledDL', 'metaDL', 'forcedMetaDL', 'queuedDL', 'checkingDL', 'checkingUP', 'allocating', 'moving', 'checkingResumeData', 'uploading', 'forcedUP', 'stalledUP', 'queuedUP'].includes(s)
}

async function handleApi(req, res, u, sub) {
  const method = req.method || 'GET'

  if (sub === 'auth/login' && method === 'POST') {
    const body = new URLSearchParams((await readBody(req)).toString('utf8'))
    await sleep(150)
    if (body.get('username') === USERNAME && body.get('password') === PASSWORD) {
      return send(res, 204, '', { 'Set-Cookie': `${SESSION_COOKIE}=${SESSION_VALUE}; Path=/; SameSite=Strict` })
    }
    return sendText(res, 401, 'Unauthorized')
  }
  if (sub === 'auth/logout') {
    return send(res, 200, '', { 'Set-Cookie': `${SESSION_COOKIE}=; Path=/; Max-Age=0` })
  }
  if (!isAuthed(req)) {
    // 与真实 qBittorrent 5.1.2 一致：未认证的 API 请求返回 403 Forbidden
    return sendText(res, 403, 'Forbidden')
  }

  if (sub === 'app/version') return sendText(res, 200, 'v5.3.1')
  if (sub === 'app/webapiVersion') return sendText(res, 200, '2.15.1')

  if (sub === 'app/preferences') {
    return sendJson(res, 200, {
      ...prefStore,
      web_ui_port: PORT,
      alternative_webui_enabled: false,
    })
  }
  if (sub === 'app/setPreferences' && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    try {
      const patch = JSON.parse(form.get('json') || '{}')
      for (const k of Object.keys(patch)) {
        if (!(k in prefStore)) continue
        const cur = prefStore[k]
        if (typeof cur === 'number') {
          const n = Number(patch[k])
          if (Number.isFinite(n)) prefStore[k] = Math.max(0, Math.round(n))
        } else if (typeof cur === 'boolean') {
          prefStore[k] = !!patch[k]
        } else if (typeof cur === 'string') {
          prefStore[k] = String(patch[k])
        }
      }
    } catch {
      return sendText(res, 400, 'Bad Request')
    }
    return send(res, 200, '')
  }

  if (sub === 'log/main') {
    const nowS = Math.floor(Date.now() / 1000)
    return sendJson(res, 200, [
      { id: 1, message: 'qBittorrent v5.3.1（模拟）已启动。', timestamp: nowS - 3600, type: 1 },
      { id: 2, message: '正在侦听端口 61241（模拟）。', timestamp: nowS - 3599, type: 1 },
      { id: 3, message: `已还原 ${torrents.size} 个任务（模拟）。`, timestamp: nowS - 3500, type: 2 },
      { id: 4, message: 'Tracker：udp://tracker.example.net 连接超时（模拟警告）。', timestamp: nowS - 1800, type: 4 },
    ])
  }

  if (sub === 'rss/items') {
    const tree = {}
    const ensureFolder = (parts) => {
      let cur = tree
      for (const seg of parts) {
        if (!cur[seg]) cur[seg] = { isFolder: true, children: {} }
        if (!cur[seg].children) cur[seg].children = {}
        cur = cur[seg].children
      }
      return cur
    }
    for (const [path, it] of rssItemMap) {
      const parts = path.split('\\').filter(Boolean)
      if (!parts.length) continue
      if (it.folder) {
        ensureFolder(parts)
        continue
      }
      const name = parts[parts.length - 1]
      const host = ensureFolder(parts.slice(0, -1))
      const articles = {}
      ;(it.articles || []).forEach((a, i) => {
        articles[String(a.id || i + 1)] = { ...a }
      })
      host[name] = {
        uid: path,
        url: it.url,
        hasError: false,
        isLoading: false,
        lastBuildDate: new Date(it.updated || Date.now()).toUTCString(),
        articles,
      }
    }
    return sendJson(res, 200, tree)
  }
  if (sub === 'rss/rules') {
    return sendJson(res, 200, Object.fromEntries(rssRulesMap))
  }
  if ((sub === 'rss/setRule' || sub === 'rss/renameRule' || sub === 'rss/removeRule' || sub === 'rss/addFolder' || sub === 'rss/addFeed' || sub === 'rss/removeItem' || sub === 'rss/moveItem' || sub === 'rss/refreshItem' || sub === 'rss/markAsRead') && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    if (sub === 'rss/addFolder') {
      const path = String(form.get('path') || '').trim().replace(/\//g, '\\')
      if (!path) return sendText(res, 400, 'Bad Request')
      if (rssItemMap.has(path)) return sendText(res, 409, 'Conflict')
      rssItemMap.set(path, { folder: true, updated: Date.now() })
      return send(res, 200, '')
    }
    if (sub === 'rss/addFeed') {
      const url = String(form.get('url') || '').trim()
      if (!/^https?:\/\//i.test(url)) return sendText(res, 400, 'Bad Request')
      let base = 'RSS 订阅'
      try {
        base = new URL(url).hostname.replace(/^www\./, '')
      } catch {}
      let path = String(form.get('path') || '').trim().replace(/\//g, '\\')
      if (!path) {
        let name = base
        let n = 2
        while (rssItemMap.has(name)) name = `${base} ${n++}`
        path = name
      }
      // 自动创建父级文件夹条目
      const segs = path.split('\\').filter(Boolean)
      for (let i = 1; i < segs.length; i++) {
        const fp = segs.slice(0, i).join('\\')
        if (!rssItemMap.has(fp)) rssItemMap.set(fp, { folder: true, updated: Date.now() })
      }
      const arts = [1, 2, 3].map((i) => ({
        id: `${path}-${i}`,
        title: `${base} 示例条目 ${i}：2026 资源合集`,
        link: `https://mock.example/article/${i}`,
        torrentURL: `magnet:?xt=urn:btih:${sha1(path + i)}&dn=${encodeURIComponent(`${base}-示例-${i}`)}`,
        date: new Date(Date.now() - i * 3600 * 1000).toUTCString(),
        author: 'mock',
        isRead: false,
      }))
      rssItemMap.set(path, { url, articles: arts, updated: Date.now() })
      return send(res, 200, '')
    }
    if (sub === 'rss/removeItem') {
      const path = String(form.get('path') ?? form.get('itemPath') ?? '').trim()
      if (!path) return sendText(res, 400, 'Bad Request')
      for (const k of [...rssItemMap.keys()]) {
        if (k === path || k.startsWith(path + '\\')) rssItemMap.delete(k)
      }
      return send(res, 200, '')
    }
    if (sub === 'rss/moveItem') {
      const from = String(form.get('itemPath') ?? form.get('origItemPath') ?? '').trim()
      const to = String(form.get('destPath') ?? form.get('newItemPath') ?? '').trim().replace(/\//g, '\\')
      if (!from || !to) return sendText(res, 400, 'Bad Request')
      for (const k of [...rssItemMap.keys()]) {
        if (k === from || k.startsWith(from + '\\')) {
          const v = rssItemMap.get(k)
          rssItemMap.delete(k)
          rssItemMap.set(to + k.slice(from.length), v)
        }
      }
      return send(res, 200, '')
    }
    if (sub === 'rss/refreshItem') {
      const path = String(form.get('itemPath') ?? form.get('path') ?? '').trim()
      for (const [k, v] of rssItemMap) {
        if (k === path || k.startsWith(path + '\\')) v.updated = Date.now()
      }
      return send(res, 200, '')
    }
    if (sub === 'rss/markAsRead') {
      const path = String(form.get('itemPath') ?? form.get('path') ?? '').trim()
      const articleId = form.get('articleId')
      const it = rssItemMap.get(path)
      if (it && it.articles) {
        if (articleId !== null && articleId !== '') {
          for (const a of it.articles) if (String(a.id) === String(articleId)) a.isRead = true
        } else {
          for (const a of it.articles) a.isRead = true
        }
      }
      return send(res, 200, '')
    }
    if (sub === 'rss/setRule') {
      const ruleName = String(form.get('ruleName') || '').trim()
      if (!ruleName) return sendText(res, 400, 'Bad Request')
      let def = {}
      try {
        def = JSON.parse(String(form.get('ruleDef') || '{}'))
      } catch {
        return sendText(res, 400, 'Bad Request')
      }
      rssRulesMap.set(ruleName, def)
      return send(res, 200, '')
    }
    if (sub === 'rss/renameRule') {
      const from = String(form.get('origRuleName') ?? form.get('ruleName') ?? '').trim()
      const to = String(form.get('newRuleName') ?? form.get('newName') ?? '').trim()
      if (!from || !to) return sendText(res, 400, 'Bad Request')
      if (rssRulesMap.has(from)) {
        rssRulesMap.set(to, rssRulesMap.get(from))
        rssRulesMap.delete(from)
      }
      return send(res, 200, '')
    }
    if (sub === 'rss/removeRule') {
      const ruleName = String(form.get('ruleName') || '').trim()
      rssRulesMap.delete(ruleName)
      return send(res, 200, '')
    }
  }
  if (sub === 'rss/matchingArticles') {
    const ruleName = String(u.searchParams.get('ruleName') || '').trim()
    const rule = rssRulesMap.get(ruleName) || {}
    const must = String(rule.mustContain || '')
    const not = String(rule.mustNotContain || '')
    const out = {}
    for (const [path, it] of rssItemMap) {
      if (it.folder || !it.articles) continue
      if (Array.isArray(rule.affectedFeeds) && rule.affectedFeeds.length && !rule.affectedFeeds.includes(it.url)) continue
      const matched = it.articles.filter((a) => {
        const t = String(a.title || '')
        let ok = true
        if (must) {
          if (rule.useRegex) {
            try {
              ok = new RegExp(must).test(t)
            } catch {
              ok = t.includes(must)
            }
          } else ok = t.includes(must)
        }
        if (ok && not) {
          if (rule.useRegex) {
            try {
              if (new RegExp(not).test(t)) ok = false
            } catch {
              if (t.includes(not)) ok = false
            }
          } else if (t.includes(not)) ok = false
        }
        return ok
      })
      if (!matched.length) continue
      const articles = {}
      matched.forEach((a, i) => {
        articles[String(a.id || i + 1)] = a
      })
      out[path] = { uid: path, url: it.url, hasError: false, isLoading: false, lastBuildDate: new Date().toUTCString(), articles }
    }
    return sendJson(res, 200, out)
  }

  if (sub === 'search/plugins') {
    return sendJson(res, 200, searchPluginsList)
  }
  if (sub === 'search/installPlugin' && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    const src = String(form.get('sources') || '')
    const lines = src.split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean)
    if (!lines.length) return sendText(res, 400, 'Bad Request')
    for (const line of lines) {
      let name = line
      try {
        const p = new URL(line)
        name = (p.pathname.split('/').filter(Boolean).pop() || line).replace(/\.py$/i, '')
      } catch {}
      if (!searchPluginsList.some((p) => p.name === name)) {
        searchPluginsList.push({ name, fullName: name, version: '1.0', description: '模拟安装的插件', enabled: true, supportedCategories: [{ id: 'all', name: '全部' }, { id: 'movies', name: '电影' }] })
      }
    }
    return send(res, 200, '')
  }
  if (sub === 'search/uninstallPlugin' && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    const names = String(form.get('names') || '').split(/[\r\n|,]+/).map((x) => x.trim()).filter(Boolean)
    for (let i = searchPluginsList.length - 1; i >= 0; i--) if (names.includes(searchPluginsList[i].name)) searchPluginsList.splice(i, 1)
    return send(res, 200, '')
  }
  if (sub === 'search/enablePlugin' && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    const names = String(form.get('names') || '').split(/[\r\n|,]+/).map((x) => x.trim()).filter(Boolean)
    const enable = String(form.get('enable')) === 'true'
    for (const p of searchPluginsList) if (names.includes(p.name)) p.enabled = enable
    return send(res, 200, '')
  }
  if (sub === 'search/updatePlugins' && method === 'POST') {
    return send(res, 200, '')
  }
  if (sub === 'search/start' && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    const p = String(form.get('pattern') || '').trim() || 'demo'
    const cat = String(form.get('category') || 'all')
    const plugs = String(form.get('plugins') || 'all')
    const id = ++searchSeq
    const results = [1, 2, 3].map((i) => ({
      fileName: `${p}.S01E0${i}.2160p.WEB-DL.mkv`,
      fileUrl: `https://mock.example/${encodeURIComponent(p)}-${i}.torrent`,
      fileSize: (i * 1.7 + 0.6) * GB,
      nbSeeders: 120 - i * 23,
      nbLeechers: 6 * i,
      siteUrl: 'mock.example',
      descLink: `https://mock.example/details/${encodeURIComponent(p)}-${i}`,
      pubDate: Date.now(),
    }))
    searchJobs.set(id, results)
    void cat
    void plugs
    return sendJson(res, 200, { id })
  }
  if (sub === 'search/results') {
    const id = Number(u.searchParams.get('id') || 0)
    const all = searchJobs.get(id) || []
    const limit = Math.max(1, Number(u.searchParams.get('limit') || 100))
    const offset = Math.max(0, Number(u.searchParams.get('offset') || 0))
    return sendJson(res, 200, { status: 'Finished', results: all.slice(offset, offset + limit), total: all.length })
  }
  if ((sub === 'search/stop' || sub === 'search/delete') && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    if (sub === 'search/delete') searchJobs.delete(Number(form.get('id') || 0))
    return send(res, 200, '')
  }
  if (sub === 'transfer/banPeers' && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    if (!String(form.get('peers') || '').trim()) return sendText(res, 400, 'Bad Request')
    return send(res, 200, '')
  }

  if (sub === 'sync/maindata') {
    tickSim()
    const clientRid = Number(u.searchParams.get('rid') || 0)
    const full = clientRid === 0 || clientRid !== mainRid
    const out = {}
    if (full) {
      for (const t of torrents.values()) out[t.hash] = publicTorrent(t)
    } else {
      for (const t of torrents.values()) {
        if (dirty.has(t.hash) || activeState(t.state)) {
          out[t.hash] = bornSinceFull.has(t.hash) ? publicTorrent(t) : partialTorrent(t)
        }
      }
    }
    mainRid++
    dirty.clear()
    if (!full) bornSinceFull.clear()
    const payload = { rid: mainRid, full_update: full, torrents: out }
    const allTags = [...new Set([...torrents.values()].flatMap((t) => String(t.tags || '').split(',').map((s) => s.trim()).filter(Boolean)))].sort()
    const removedTags = [...publishedTags].filter((x) => !allTags.includes(x))
    publishedTags = new Set(allTags)
    const removedCats = [...publishedCats].filter((c) => !(c in categories))
    publishedCats = new Set(Object.keys(categories))
    if (full) {
      payload.torrents_removed = []
      payload.categories = categories
      payload.categories_removed = []
      payload.tags = allTags
      payload.tags_removed = []
    } else {
      payload.torrents_removed = removedSince
      payload.categories = categories
      payload.categories_removed = removedCats
      payload.tags = allTags
      payload.tags_removed = removedTags
    }
    removedSince = []
    payload.server_state = severState()
    return sendJson(res, 200, payload)
  }

  if (sub === 'sync/torrentPeers') {
    const hash = u.searchParams.get('hash') || ''
    const t = torrents.get(hash)
    if (!t) return sendText(res, 404, 'Not Found')
    const rid = Number(u.searchParams.get('rid') || 0)
    const r = rng(t.name + 'prid')
    void r
    return sendJson(res, 200, { rid: ++peersRidSeq, full_update: true, peers: buildPeers(t), peers_removed: [] })
  }

  if (sub === 'torrents/properties') {
    const t = torrents.get(u.searchParams.get('hash') || '')
    if (!t) return sendText(res, 404, 'Not Found')
    tickSim()
    return sendJson(res, 200, buildProperties(t))
  }
  if (sub === 'torrents/files') {
    const t = torrents.get(u.searchParams.get('hash') || '')
    if (!t) return sendText(res, 404, 'Not Found')
    return sendJson(res, 200, buildFiles(t))
  }
  if (sub === 'torrents/trackers') {
    const t = torrents.get(u.searchParams.get('hash') || '')
    if (!t) return sendText(res, 404, 'Not Found')
    return sendJson(res, 200, buildTrackers(t))
  }
  if (sub === 'torrents/webseeds') {
    const t = torrents.get(u.searchParams.get('hash') || '')
    if (!t) return sendText(res, 404, 'Not Found')
    return sendJson(res, 200, buildWebseeds(t))
  }
  if (sub === 'torrents/pieceStates') {
    const t = torrents.get(u.searchParams.get('hash') || '')
    if (!t) return sendText(res, 404, 'Not Found')
    return sendJson(res, 200, buildPieceStates(t))
  }
  if (sub === 'torrents/export') {
    const t = torrents.get(u.searchParams.get('hash') || '')
    if (!t) return sendText(res, 404, 'Not Found')
    const { pieceSize, pieces } = pieceInfo(t)
    const bstr = (v) => {
      const b = Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8')
      return Buffer.concat([Buffer.from(`${b.length}:`), b])
    }
    const bi = (n) => Buffer.from(`i${Math.round(n)}e`)
    const infoParts = [bstr('length'), bi(t.size), bstr('name'), bstr(t.name), bstr('piece length'), bi(pieceSize), bstr('pieces'), bstr(Buffer.alloc(pieces * 20, 0x11))]
    const info = Buffer.concat([Buffer.from('d'), ...infoParts, Buffer.from('e')])
    const root = Buffer.concat([Buffer.from('d'), bstr('announce'), bstr('https://tracker.example.org/announce'), bstr('info'), info, Buffer.from('e')])
    res.writeHead(200, { 'Content-Type': 'application/x-bittorrent', 'Content-Length': root.length })
    return res.end(root)
  }
  if (sub === 'torrents/pieceHashes') {
    const t = torrents.get(u.searchParams.get('hash') || '')
    if (!t) return sendText(res, 404, 'Not Found')
    const { pieces } = pieceInfo(t)
    return sendJson(res, 200, new Array(pieces).fill('0123456789abcdef0123456789abcdef01234567'))
  }

  if (sub === 'transfer/toggleSpeedLimitsMode') {
    altSpeed = !altSpeed
    return send(res, 200, '')
  }

  if (sub === 'torrents/add' && method === 'POST') {
    const buf = await readBody(req)
    const ct = String(req.headers['content-type'] || '')
    let fields = {}
    let files = []
    if (ct.includes('multipart/form-data')) ({ fields, files } = parseMultipart(buf, ct))
    else fields = Object.fromEntries(new URLSearchParams(buf.toString('utf8')))
    const added = []
    const category = fields.category || ''
    const tags = fields.tags || ''
    const savepathField = String(fields.savepath || '').trim()
    const stopped = fields.stopped === 'true'
    const sequential = fields.sequentialDownload === 'true'
    const urls = String(fields.urls || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    urls.forEach((url) => {
      let name = ''
      if (/^magnet:/i.test(url)) {
        const dm = /[?&]dn=([^&]+)/i.exec(url)
        name = dm ? decodeURIComponent(dm[1].replace(/\+/g, ' ')) : `磁力任务 ${hash4(url)}`
      } else {
        try {
          const p = new URL(url).pathname.split('/').filter(Boolean).pop() || ''
          name = decodeURIComponent(p) || `下载任务 ${hash4(url)}`
          name = name.replace(/\.torrent$/i, '')
        } catch {
          name = `下载任务 ${hash4(url)}`
        }
      }
      added.push({ name, category, tags, savepath: savepathField })
    })
    files
      .filter((f) => f.field === 'torrents')
      .forEach((f) => added.push({ name: f.filename.replace(/\.torrent$/i, '') || '新种子', category, tags, savepath: savepathField }))

    let i = 0
    for (const a of added) {
      i++
      const hash = sha1(a.name + Date.now() + i + Math.random())
      const size = Math.round((0.8 + rng(a.name)() * 9) * GB)
      const t = {
        hash,
        name: a.name,
        size,
        total_size: size,
        progress: 0,
        dlspeed: 0,
        upspeed: 0,
        state: stopped ? 'stoppedDL' : 'downloading',
        category: a.category,
        tags: a.tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean).join(', '),
        save_path: a.savepath || categories[a.category]?.savePath || '/data/downloads',
        added_on: now(),
        completion_on: 0,
        ratio: 0,
        eta: 8640000,
        num_seeds: 12,
        num_complete: 30,
        num_leechs: 4,
        num_incomplete: 20,
        amount_left: size,
        downloaded: 0,
        uploaded: 0,
        priority: 1,
        seq_dl: sequential,
        force_start: false,
        dl_limit: -1,
        up_limit: -1,
        ratio_limit: -2,
        seeding_time_limit: -2,
        inactive_seeding_time_limit: -2,
        seeding_time: 0,
        time_active: 0,
        tracker: 'tracker.example.org',
        availability: 1.2,
        last_activity: now(),
        content_path: `${a.savepath || categories[a.category]?.savePath || '/data/downloads'}/${a.name}`,
        auto_tmm: false,
        f_l_piece_prio: false,
        super_seeding: false,
        reannounce: 60,
        magnet_uri: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(a.name)}`,
      }
      torrents.set(hash, t)
      sims.set(hash, { dlAmp: (2 + rng(a.name + 'dl')() * 6) * MB, upAmp: 0.2 * MB, phase: Math.random() * 6.28, seedBase: 12, leechBase: 4, checkUntil: 0 })
      dirty.add(hash)
      bornSinceFull.add(hash)
    }
    if (!added.length) return sendText(res, 409, 'Fails.')
    return sendText(res, 200, 'Ok.')
  }

  if (sub.startsWith('torrents/') && method === 'POST') {
    const form = new URLSearchParams((await readBody(req)).toString('utf8'))
    const hashList = String(form.get('hashes') || '')
      .split('|')
      .filter(Boolean)
    const action = sub.slice('torrents/'.length)
    const singleHash = String(form.get('hash') || '')

    if (action === 'renameFile' || action === 'renameFolder') {
      const t = torrents.get(singleHash)
      if (!t) return sendText(res, 404, 'Not Found')
      const oldPath = String(form.get('oldPath') || '')
      const newPath = String(form.get('newPath') || '').trim()
      if (!newPath) return sendText(res, 400, 'Bad Request')
      const map = action === 'renameFile' ? fileRenameOverride : folderRenameOverride
      let m = map.get(singleHash)
      if (!m) {
        m = new Map()
        map.set(singleHash, m)
      }
      m.set(oldPath, newPath)
      dirty.add(singleHash)
      return send(res, 200, '')
    }
    if (action === 'addPeers') {
      const peers = String(form.get('peers') || '').split(/[\r\n|]+/).map((x) => x.trim()).filter(Boolean)
      if (!peers.length) return sendText(res, 400, 'Bad Request')
      return send(res, 200, '')
    }
    if (action === 'filePrio') {
      const ft = torrents.get(singleHash)
      if (!ft) return sendText(res, 404, 'Not Found')
      const ftPrio = Number(form.get('priority') ?? 1)
      let map = filePrioOverride.get(singleHash)
      if (!map) {
        map = new Map()
        filePrioOverride.set(singleHash, map)
      }
      for (const id of String(form.get('id') || '').split('|').filter(Boolean)) map.set(Number(id), ftPrio)
      dirty.add(singleHash)
      return send(res, 200, '')
    }

    // ---- 分类 / 标签 ----
    if (action === 'createCategory') {
      const name = String(form.get('category') || '').trim()
      if (!name) return sendText(res, 400, 'Bad Request')
      if (categories[name]) return sendText(res, 409, 'Category already exists')
      categories[name] = { name, savePath: String(form.get('savePath') || '') }
      return send(res, 200, '')
    }
    if (action === 'editCategory') {
      const name = String(form.get('category') || '').trim()
      if (!categories[name]) return sendText(res, 409, 'Category does not exist')
      categories[name].savePath = String(form.get('savePath') || '')
      return send(res, 200, '')
    }
    if (action === 'removeCategories') {
      for (const c of String(form.get('categories') || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
        delete categories[c]
        for (const t of torrents.values()) {
          if (t.category === c) {
            t.category = ''
            dirty.add(t.hash)
          }
        }
      }
      return send(res, 200, '')
    }
    if (action === 'createTags') return send(res, 200, '')
    if (action === 'deleteTags') {
      const tags = String(form.get('tags') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
      for (const t of torrents.values()) {
        const cur = String(t.tags || '').split(',').map((s) => s.trim()).filter(Boolean)
        const next = cur.filter((x) => !tags.includes(x))
        if (next.length !== cur.length) {
          t.tags = next.join(', ')
          dirty.add(t.hash)
        }
      }
      return send(res, 200, '')
    }
    if (action === 'addTags' || action === 'removeTags') {
      const tags = String(form.get('tags') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean)
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        const cur = String(t.tags || '').split(',').map((s) => s.trim()).filter(Boolean)
        t.tags = (action === 'addTags' ? [...new Set([...cur, ...tags])] : cur.filter((x) => !tags.includes(x))).join(', ')
        dirty.add(h)
      }
      return send(res, 200, '')
    }
    if (action === 'setCategory') {
      const cat = String(form.get('category') || '').trim()
      if (cat && !categories[cat]) return sendText(res, 409, 'Category does not exist')
      for (const h of hashList) {
        const t = torrents.get(h)
        if (t) {
          t.category = cat
          dirty.add(h)
        }
      }
      return send(res, 200, '')
    }

    // ---- 重命名 / 位置 ----
    if (action === 'rename') {
      const t = torrents.get(singleHash)
      if (!t) return sendText(res, 404, 'Not Found')
      const name = String(form.get('name') || '').trim()
      if (!name) return sendText(res, 400, 'Bad Request')
      t.name = name
      dirty.add(t.hash)
      return send(res, 200, '')
    }
    if (action === 'setLocation') {
      const loc = String(form.get('location') || '').trim()
      if (!loc) return sendText(res, 400, 'Bad Request')
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        t.save_path = loc
        t.content_path = `${loc}/${t.name}`
        dirty.add(h)
      }
      return send(res, 200, '')
    }

    // ---- Tracker 编辑 ----
    if (action === 'addTrackers' || action === 'editTracker' || action === 'removeTrackers') {
      const t = torrents.get(singleHash)
      if (!t) return sendText(res, 404, 'Not Found')
      const base = buildTrackers(t).map((x) => ({ ...x }))
      if (action === 'addTrackers') {
        const urls = String(form.get('urls') || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        for (const url of urls) base.push({ url, status: 2, tier: 1, num_peers: 0, num_seeds: 0, num_leeches: 0, num_downloaded: 0, msg: '' })
      } else if (action === 'editTracker') {
        // 兼容 WebAPI <2.13 的 origUrl 与 >=2.13 的 url
        const orig = String(form.get('origUrl') ?? form.get('url') ?? '')
        const nw = String(form.get('newUrl') || '').trim()
        const item = base.find((x) => x.url === orig)
        if (!item) return sendText(res, 404, 'Not Found')
        if (!/^(https?|udp|wss?):\/\//i.test(nw)) return sendText(res, 400, 'Bad Request')
        item.url = nw
      } else {
        const rem = String(form.get('urls') || '').split(/[|\n\r]+/).map((s) => s.trim()).filter(Boolean)
        for (let i = base.length - 1; i >= 0; i--) if (rem.includes(base[i].url)) base.splice(i, 1)
      }
      trackerOverrides.set(singleHash, base)
      dirty.add(singleHash)
      return send(res, 200, '')
    }

    // ---- 限速 / 做种限制 ----
    if (action === 'setDownloadLimit' || action === 'setUploadLimit') {
      const limit = Number(form.get('limit'))
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        if (action === 'setDownloadLimit') t.dl_limit = limit
        else t.up_limit = limit
        dirty.add(h)
      }
      return send(res, 200, '')
    }
    if (action === 'setShareLimits') {
      const rRaw = form.get('ratioLimit')
      const sRaw = form.get('seedingTimeLimit')
      const iRaw = form.get('inactiveSeedingTimeLimit')
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        if (rRaw !== null) t.ratio_limit = Number(rRaw)
        if (sRaw !== null) t.seeding_time_limit = Number(sRaw)
        if (iRaw !== null) t.inactive_seeding_time_limit = Number(iRaw)
        dirty.add(h)
      }
      return send(res, 200, '')
    }

    // ---- 强制继续 / 队列 / 开关项 ----
    if (action === 'setForceStart') {
      const val = String(form.get('value')) === 'true'
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        t.force_start = val
        if (val && ['stoppedDL', 'stoppedUP', 'pausedDL', 'pausedUP', 'queuedDL', 'queuedUP'].includes(t.state)) {
          t.state = t.progress >= 1 ? 'forcedUP' : 'forcedDL'
        } else if (!val && String(t.state).startsWith('forced')) {
          t.state = t.progress >= 1 ? 'uploading' : 'downloading'
        }
        dirty.add(h)
      }
      return send(res, 200, '')
    }
    if (action === 'topPrio' || action === 'bottomPrio' || action === 'increasePrio' || action === 'decreasePrio') {
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        const p = Number(t.priority ?? 1)
        t.priority = action === 'topPrio' ? 0 : action === 'bottomPrio' ? 9999 : action === 'increasePrio' ? Math.max(0, p - 1) : p + 1
        dirty.add(h)
      }
      return send(res, 200, '')
    }
    if (action === 'toggleSequentialDownload') {
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        t.seq_dl = !t.seq_dl
        dirty.add(h)
      }
      return send(res, 200, '')
    }
    if (action === 'setSuperSeeding') {
      const val = String(form.get('value')) === 'true'
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        t.super_seeding = val
        dirty.add(h)
      }
      return send(res, 200, '')
    }
    if (action === 'setAutoManagement') {
      const val = String(form.get('enable')) === 'true'
      for (const h of hashList) {
        const t = torrents.get(h)
        if (!t) continue
        t.auto_tmm = val
        dirty.add(h)
      }
      return send(res, 200, '')
    }

    for (const h of hashList) {
      const t = torrents.get(h)
      if (!t) continue
      const s = sims.get(h)
      if (action === 'stop' || action === 'pause') {
        t.state = t.progress >= 1 ? 'stoppedUP' : 'stoppedDL'
        t.dlspeed = 0
        t.upspeed = 0
        dirty.add(h)
      } else if (action === 'start' || action === 'resume') {
        t.state = t.progress >= 1 ? 'uploading' : t.progress > 0 || t.state !== 'metaDL' ? 'downloading' : 'metaDL'
        if (t.progress >= 1) t.eta = 8640000
        dirty.add(h)
      } else if (action === 'delete') {
        torrents.delete(h)
        sims.delete(h)
        trackerOverrides.delete(h)
        removedSince.push(h)
      } else if (action === 'recheck') {
        t.state = t.progress >= 1 ? 'checkingUP' : 'checkingDL'
        t.dlspeed = 0
        t.upspeed = 0
        if (s) s.checkUntil = Date.now() + 3500
        dirty.add(h)
      } else if (action === 'reannounce') {
        // 无状态变化
      } else {
        return sendText(res, 404, 'Not Found')
      }
    }
    return send(res, 200, '')
  }

  return sendText(res, 404, 'Not Found')
}

function hash4(s) {
  return sha1(s).slice(0, 4).toUpperCase()
}

// ---------- 静态文件 ----------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
}

function serveStatic(pathname, res) {
  if (!fs.existsSync(DIST)) {
    return sendText(res, 503, 'dist 还没有构建。请先在 qb-webui 目录运行 npm run build。')
  }
  let rel = decodeURIComponent(pathname)
  if (rel === '/') rel = '/index.html'
  const file = path.resolve(DIST, '.' + rel)
  if (!file.startsWith(DIST)) return sendText(res, 403, 'Forbidden')
  fs.readFile(file, (err, data) => {
    if (err) return sendText(res, 404, 'Not Found')
    const ext = path.extname(file).toLowerCase()
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
    })
    res.end(data)
  })
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    if (u.pathname === '/native-test') {
      // 模拟 qBittorrent 原生 WebUI 页面（供油猴脚本开发验证）
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(`<!doctype html><html><head><title>qBittorrent</title></head><body><div id="native-root"><h1>qBittorrent 原生 WebUI 模拟页</h1><p>native</p></div><script>setInterval(() => { fetch('/api/v2/app/version').then(r => r.text()).then(t => { document.getElementById('native-root').dataset.v = t }) }, 400)<\/script></body></html>`)
    }
    if (u.pathname === '/plain-test') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end('<!doctype html><html><head><title>普通页面</title></head><body><h1>普通页面</h1></body></html>')
    }
    if (u.pathname.startsWith('/api/v2/')) {
      await handleApi(req, res, u, u.pathname.slice('/api/v2/'.length))
    } else {
      serveStatic(u.pathname, res)
    }
  } catch (e) {
    if (!res.headersSent) sendText(res, 500, 'Mock error: ' + (e?.message || e))
    else res.end()
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[qb-webui mock] http://127.0.0.1:${PORT}`)
  console.log(`[qb-webui mock] auth=${AUTH ? 'on (' + USERNAME + ' / ' + PASSWORD + ')' : 'off（免登录）'}`)
  console.log(`[qb-webui mock] static dir: ${DIST}`)
})

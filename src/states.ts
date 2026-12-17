import { fmtEta } from './format'

export type StateGroup = 'downloading' | 'seeding' | 'stopped' | 'error' | 'other'

export interface StateInfo {
  label: string
  group: StateGroup
  color: string
  /** 是否处于停止/出错状态（按钮显示“开始”） */
  canStart: boolean
}

const STATE_MAP: Record<string, { label: string; group: StateGroup; color: string }> = {
  error: { label: '错误', group: 'error', color: 'var(--c-red)' },
  missingFiles: { label: '文件丢失', group: 'error', color: 'var(--c-red)' },
  unknown: { label: '状态同步中', group: 'other', color: 'var(--c-amber)' },

  uploading: { label: '做种中', group: 'seeding', color: 'var(--c-teal)' },
  forcedUP: { label: '强制做种', group: 'seeding', color: 'var(--c-teal)' },
  stalledUP: { label: '做种中', group: 'seeding', color: 'var(--c-teal)' },
  queuedUP: { label: '排队做种', group: 'seeding', color: 'var(--c-teal)' },
  checkingUP: { label: '校验中', group: 'seeding', color: 'var(--c-amber)' },
  stoppedUP: { label: '已暂停', group: 'stopped', color: 'var(--c-mute)' },
  pausedUP: { label: '已暂停', group: 'stopped', color: 'var(--c-mute)' },

  downloading: { label: '下载中', group: 'downloading', color: 'var(--c-dl)' },
  metaDL: { label: '获取元数据', group: 'downloading', color: 'var(--c-dl)' },
  forcedMetaDL: { label: '获取元数据', group: 'downloading', color: 'var(--c-dl)' },
  stalledDL: { label: '等待数据', group: 'downloading', color: 'var(--c-dl)' },
  queuedDL: { label: '排队中', group: 'downloading', color: 'var(--c-dl)' },
  checkingDL: { label: '校验中', group: 'downloading', color: 'var(--c-amber)' },
  forcedDL: { label: '强制下载', group: 'downloading', color: 'var(--c-dl)' },
  allocating: { label: '分配空间', group: 'downloading', color: 'var(--c-amber)' },
  checkingResumeData: { label: '校验断点', group: 'downloading', color: 'var(--c-amber)' },
  moving: { label: '移动文件', group: 'downloading', color: 'var(--c-amber)' },
  stoppedDL: { label: '已暂停', group: 'stopped', color: 'var(--c-mute)' },
  pausedDL: { label: '已暂停', group: 'stopped', color: 'var(--c-mute)' },
}

export function stateInfo(state: string): StateInfo {
  const m = STATE_MAP[state] || { label: state || '未知', group: 'other' as StateGroup, color: 'var(--c-mute)' }
  return { ...m, canStart: m.group === 'stopped' || m.group === 'error' }
}

export function stateGroup(state: string): StateGroup {
  return stateInfo(state).group
}

/** 进度列第二行的人话说明 */
export function progressNote(t: { state: string; progress: number; eta: number; seeding_time: number }): string {
  const info = stateInfo(t.state)
  if (t.progress >= 1) {
    if (info.group === 'seeding' && (t.state === 'uploading' || t.state === 'stalledUP' || t.state === 'forcedUP')) {
      return `已做种 ${fmtDurShort(t.seeding_time)}`
    }
    if (info.group === 'stopped') return '已完成 · 已暂停'
    if (info.group === 'error') return info.label
    return info.label
  }
  if (info.group === 'downloading') {
    if (t.state === 'metaDL' || t.state === 'forcedMetaDL') return '正在获取种子信息'
    if (t.state === 'stalledDL') return '等待可用数据'
    if (['checkingDL', 'allocating', 'checkingResumeData', 'moving', 'queuedDL'].includes(t.state)) return info.label
    const eta = fmtEta(t.eta)
    return eta === '时间未知' ? '正在估算剩余时间' : eta
  }
  if (info.group === 'stopped') return '已暂停'
  return info.label
}

function fmtDurShort(sec: number): string {
  if (!sec || sec < 0) return '0 秒'
  if (sec < 60) return `${Math.floor(sec)} 秒`
  if (sec < 3600) return `${Math.floor(sec / 60)} 分钟`
  if (sec < 86400) {
    const h = Math.floor(sec / 3600)
    const m = Math.floor((sec % 3600) / 60)
    return m ? `${h} 小时 ${m} 分` : `${h} 小时`
  }
  return `${Math.floor(sec / 86400)} 天`
}

export type Tone = 'ok' | 'off' | 'warn' | 'err' | 'info'

export function trackerStatus(s: number): { label: string; tone: Tone } {
  switch (s) {
    case 0:
      return { label: '已禁用', tone: 'off' }
    case 1:
      return { label: '未联系', tone: 'off' }
    case 2:
      return { label: '工作中', tone: 'ok' }
    case 3:
      return { label: '更新中', tone: 'info' }
    case 4:
      return { label: '未工作', tone: 'err' }
    case 5:
      return { label: 'Tracker 报错', tone: 'err' }
    case 6:
      return { label: '不可达', tone: 'err' }
    default:
      return { label: `状态 ${s}`, tone: 'off' }
  }
}

export interface PeerView {
  key: string
  addr: string
  country: string
  client: string
  progress: number
  dl: number
  up: number
  downloaded: number
  uploaded: number
  tags: string[]
  rawFlags: string
  incoming: boolean
  seed: boolean
}

const CLIENT_FALLBACK = '未知客户端'

/** 把 qBittorrent 的标记串翻译成中文小标签，认不出的原始标记放进悬浮提示 */
export function describePeer(key: string, p: any): PeerView {
  const raw = String(p.flags_desc || '').trim()
  const tokens = raw.split(/[\s,]+/).filter(Boolean)
  const single = tokens.filter((t) => t.length === 1)
  const inc = single.includes('I')
  const enc = single.includes('E')
  const tags: string[] = []
  if (single.length) tags.push(inc ? '传入' : '传出')
  if (enc) tags.push('加密')
  const conn = String(p.connection || '')
  if (/uTP|μTP|UTP/i.test(conn)) tags.push('μTP')
  else if (/TCP/i.test(conn)) tags.push('TCP')
  const seed = (p.progress || 0) >= 1
  if (seed) tags.push('做种')
  const addr = p.ip ? `${p.ip}:${p.port ?? ''}`.replace(/:$/, '') : p.i2p_dest || p.hostname || '未知地址'
  return {
    key,
    addr,
    country: String(p.country || ''),
    client: p.client || p.peer_id_client || CLIENT_FALLBACK,
    progress: p.progress || 0,
    dl: p.dl_speed || 0,
    up: p.up_speed || 0,
    downloaded: p.downloaded || 0,
    uploaded: p.uploaded || 0,
    tags,
    rawFlags: raw,
    incoming: inc,
    seed,
  }
}

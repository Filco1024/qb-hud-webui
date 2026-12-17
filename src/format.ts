const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']

export interface AmountParts {
  v: string
  u: string
}

export function bytesParts(n: number): AmountParts {
  if (!isFinite(n) || n <= 0) return { v: '0', u: 'B' }
  let i = 0
  let v = n
  while (v >= 1024 && i < BYTE_UNITS.length - 1) {
    v /= 1024
    i++
  }
  let s: string
  if (v >= 100) s = v.toFixed(0)
  else if (v >= 10) s = v.toFixed(1)
  else s = v.toFixed(2)
  if (s.includes('.')) s = s.replace(/\.?0+$/, '')
  return { v: s, u: BYTE_UNITS[i] }
}

export function fmtBytes(n: number): string {
  const p = bytesParts(n)
  return `${p.v} ${p.u}`
}

export function rateParts(n: number): AmountParts {
  const p = bytesParts(n)
  if (p.u === 'B') return { v: p.v, u: 'B/s' }
  return { v: p.v, u: `${p.u}/s` }
}

export function fmtRate(n: number): string {
  const p = rateParts(n)
  return `${p.v} ${p.u}`
}

export function fmtPct(p: number): string {
  const v = Math.max(0, Math.min(1, p || 0))
  return `${Math.round(v * 100)}%`
}

/** ETA 转人话；qBittorrent 用 8640000 秒表示无限 */
export function fmtEta(sec: number): string {
  if (!isFinite(sec) || sec <= 0 || sec >= 8640000) return '时间未知'
  if (sec < 60) return `还差不到 1 分钟`
  if (sec < 3600) return `还差 ${Math.round(sec / 60)} 分钟`
  if (sec < 86400) {
    const h = Math.floor(sec / 3600)
    const m = Math.round((sec % 3600) / 60)
    return m >= 60 ? `还差 ${h + 1} 小时` : m ? `还差 ${h} 小时 ${m} 分钟` : `还差 ${h} 小时`
  }
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  return h ? `还差 ${d} 天 ${h} 小时` : `还差 ${d} 天`
}

export function fmtDur(sec: number): string {
  if (!sec || sec < 0 || !isFinite(sec)) return '0 秒'
  if (sec < 60) return `${Math.floor(sec)} 秒`
  if (sec < 3600) return `${Math.floor(sec / 60)} 分钟`
  if (sec < 86400) {
    const h = Math.floor(sec / 3600)
    const m = Math.floor((sec % 3600) / 60)
    return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`
  }
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  if (d >= 30) return `${Math.floor(d / 30)} 个月`
  return h ? `${d} 天 ${h} 小时` : `${d} 天`
}

export function fmtNum(n: number): string {
  if (n === undefined || n === null || !isFinite(n)) return '—'
  return Math.round(n).toLocaleString('zh-CN')
}

export function fmtRatio(n: number): string {
  if (!isFinite(n)) return '∞'
  return (Math.round(n * 100) / 100).toFixed(2)
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export function fmtDateTime(ts: number): string {
  if (!ts) return '—'
  const d = new Date(ts * 1000)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function fmtAgo(ts: number): string {
  if (!ts) return '—'
  const s = Math.max(0, Date.now() / 1000 - ts)
  if (s < 60) return '刚刚'
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`
  return `${Math.floor(s / 86400)} 天前`
}

const PALETTE = ['var(--c-dl)', 'var(--c-teal)', 'var(--c-amber)', 'var(--c-purple)', 'var(--c-pink)', 'var(--c-green)']

export function colorFor(text: string): string {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export function splitTags(tags: string | string[] | undefined): string[] {
  if (!tags) return []
  const arr = Array.isArray(tags) ? tags : String(tags).split(',')
  return arr.map((s) => s.trim()).filter(Boolean)
}

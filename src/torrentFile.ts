import * as api from './api'
import { torrents } from './store'

const enc = new TextEncoder()

/** 纯 JS SHA-1（不依赖 crypto.subtle，局域网 http 环境也能校验 Info Hash） */
function sha1Hex(data: Uint8Array): string {
  const ml = data.length
  const blocks = (ml + 9 + 63) >> 6
  const buf = new Uint8Array(blocks * 64)
  buf.set(data)
  buf[ml] = 0x80
  const dv = new DataView(buf.buffer)
  dv.setUint32(buf.length - 8, Math.floor(ml / 0x20000000), false)
  dv.setUint32(buf.length - 4, (ml << 3) >>> 0, false)
  let h0 = 0x67452301
  let h1 = 0xefcdab89
  let h2 = 0x98badcfe
  let h3 = 0x10325476
  let h4 = 0xc3d2e1f0
  const w = new Uint32Array(80)
  for (let i = 0; i < buf.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4, false)
    for (let j = 16; j < 80; j++) {
      const x = w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16]
      w[j] = (x << 1) | (x >>> 31)
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    for (let j = 0; j < 80; j++) {
      let f: number
      let k: number
      if (j < 20) {
        f = (b & c) | (~b & d)
        k = 0x5a827999
      } else if (j < 40) {
        f = b ^ c ^ d
        k = 0x6ed9eba1
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d)
        k = 0x8f1bbcdc
      } else {
        f = b ^ c ^ d
        k = 0xca62c1d6
      }
      const t = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[j]) >>> 0
      e = d
      d = c
      c = ((b << 30) | (b >>> 2)) >>> 0
      b = a
      a = t
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
  }
  return [h0, h1, h2, h3, h4].map((n) => n.toString(16).padStart(8, '0')).join('')
}

function cat(parts: Uint8Array[]): Uint8Array {
  let n = 0
  for (const p of parts) n += p.length
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function benc(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return cat([enc.encode(`${v.length}:`), v])
  if (typeof v === 'string') {
    const b = enc.encode(v)
    return cat([enc.encode(`${b.length}:`), b])
  }
  if (typeof v === 'number') return enc.encode(`i${Math.trunc(v)}e`)
  if (Array.isArray(v)) return cat([enc.encode('l'), ...v.map(benc), enc.encode('e')])
  if (v && typeof v === 'object') {
    const obj = v as Record<string, unknown>
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
    return cat([enc.encode('d'), ...keys.flatMap((k) => [benc(k), benc(obj[k])]), enc.encode('e')])
  }
  throw new Error('bencode: 不支持的数据类型')
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length % 2) throw new Error('分片哈希长度不是偶数')
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

/** 利用 WebAPI 的数据在浏览器本地重新组装出一个 .torrent 文件（qBittorrent 没有直接导出的接口） */
export async function buildTorrentFile(hash: string): Promise<{ blob: Blob; fileName: string }> {
  const [props, files, pieceHexArr, trackers, webseeds] = await Promise.all([
    api.getProperties(hash) as Promise<any>,
    api.getFiles(hash) as Promise<any[]>,
    api.getPieceHashes(hash),
    api.getTrackers(hash) as Promise<any[]>,
    api.getWebseeds(hash).catch(() => [] as any[]),
  ])
  if (!props || !props.name) throw new Error('拿不到任务属性')
  if (!Array.isArray(files) || !files.length) throw new Error('拿不到文件列表')
  // 真实的 qBittorrent 5.x properties 带 name；个别旧版/模拟数据没有时从文件列表推断
  const rootName = String(props.name || String(files[0].name || '').split('/')[0] || 'torrent')

  const info: Record<string, unknown> = {
    name: rootName,
    'piece length': Number(props.piece_size) || 262144,
  }
  const piecesHex = Array.isArray(pieceHexArr) ? pieceHexArr.join('') : String(pieceHexArr || '')
  info.pieces = hexToBytes(piecesHex)
  if (!info.pieces.length) throw new Error('拿不到分片哈希（pieceHashes 为空）')
  if (props.private || props.is_private) info.private = 1

  const multi = files.length > 1 || (files[0] && String(files[0].name) !== rootName)
  if (!multi) {
    info.length = Number(files[0]?.size ?? props.total_size ?? 0)
  } else {
    const prefix = `${rootName}/`
    info.files = files.map((f) => {
      let rel = String(f.name || '')
      if (rel.startsWith(prefix)) rel = rel.slice(prefix.length)
      return { length: Number(f.size) || 0, path: rel.split('/').filter(Boolean) }
    })
  }

  const root: Record<string, unknown> = { info }
  const real = (trackers || []).filter((x) => x && typeof x.url === 'string' && x.url && !x.url.startsWith('**'))
  if (real.length) {
    root.announce = real[0].url
    const tiers: Record<number, string[]> = {}
    for (const x of real) {
      const t = Number(x.tier ?? 0)
      ;(tiers[t] ||= []).push(String(x.url))
    }
    root['announce-list'] = Object.keys(tiers)
      .map(Number)
      .sort((a, b) => a - b)
      .map((k) => tiers[k])
  }
  const ws = (webseeds || []).map((w) => w?.url).filter(Boolean)
  if (ws.length) root['url-list'] = ws
  if (props.comment) root.comment = String(props.comment).trim()
  if (props.created_by) root['created by'] = String(props.created_by)
  const cd = Number(props.creation_date || props.addition_date || 0)
  if (cd > 0) root['creation date'] = cd

  // 仅用于旧版本没有 /torrents/export 时的兜底重建：必须保证与原始 Info Hash 一致才允许导出
  const meta = torrents.get(hash)
  const v2 = String(meta?.infohash_v2 || '').trim()
  if (v2 && !/^0+$/.test(v2)) {
    throw new Error('该任务包含 BitTorrent v2/混合元数据，重建无法保证 Info Hash 一致，请用 qBittorrent 桌面端导出')
  }
  const infoBytes = benc(info)
  const v1 = String(meta?.infohash_v1 || meta?.hash || '').trim().toLowerCase()
  if (v1) {
    const rebuilt = sha1Hex(infoBytes)
    if (rebuilt !== v1) {
      throw new Error('重建的元数据与原种子 Info Hash 不一致（种子可能被重命名或含额外字段），已取消导出')
    }
  }
  root.info = info
  const bytes = benc(root)
  const fileName = `${rootName.replace(/[\\/:*?"<>|]+/g, '_')}.torrent`
  return { blob: new Blob([bytes], { type: 'application/x-bittorrent' }), fileName }
}

export async function downloadTorrentFile(hash: string): Promise<void> {
  const { blob, fileName } = await buildTorrentFile(hash)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

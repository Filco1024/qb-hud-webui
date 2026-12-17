import * as api from './api'
import { ApiError } from './api'
import { toast, selection, view, closeDetail, refreshNow, server, torrents, openPrompt, dialogs, prefs } from './store'
import type { Torrent } from './store'
import { buildTorrentFile } from './torrentFile'

function errText(e: any): string {
  const m = e?.message ? String(e.message) : '操作失败'
  return m.length > 100 ? `${m.slice(0, 100)}…` : m
}

function join(hashes: string[]): string {
  return hashes.join('|')
}

export async function actStart(hashes: string[], okMsg?: string) {
  if (!hashes.length) return
  try {
    await api.startTorrents(join(hashes))
    toast(okMsg || `已继续 ${hashes.length} 项`, 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actStop(hashes: string[], okMsg?: string) {
  if (!hashes.length) return
  try {
    await api.stopTorrents(join(hashes))
    toast(okMsg || `已暂停 ${hashes.length} 项`, 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actStartAll() {
  const hs = [...torrents.keys()]
  if (!hs.length) return
  await actStart(hs, '已全部继续')
}

export async function actStopAll() {
  const hs = [...torrents.keys()]
  if (!hs.length) return
  await actStop(hs, '已全部暂停')
}

export async function actForceStart(hashes: string[]) {
  if (!hashes.length) return
  try {
    await api.setForceStart(join(hashes), true)
    toast(`已强制继续 ${hashes.length} 项`, 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

/** 单个任务的“强制继续”是开关：已强制时再次点击可取消 */
export async function actToggleForceStart(t: Torrent) {
  const next = !t.force_start
  try {
    await api.setForceStart(t.hash, next)
    toast(next ? '已强制继续' : '已取消强制继续', 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actDelete(hashes: string[], deleteFiles: boolean) {
  if (!hashes.length) return
  try {
    await api.deleteTorrents(join(hashes), deleteFiles)
    for (const h of hashes) selection.delete(h)
    if (view.detailHash && hashes.includes(view.detailHash)) closeDetail()
    toast(`已删除 ${hashes.length} 项${deleteFiles ? '（含文件）' : ''}`, 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actRecheck(hashes: string[]) {
  if (!hashes.length) return
  // 与 qBittorrent 偏好“强制重新校验时弹出确认”对齐
  if (prefs.confirmRecheck) {
    view.menu.open = false
    view.confirm.mode = 'recheck'
    view.confirm.hashes = [...hashes]
    view.confirm.count = hashes.length
    view.confirm.open = true
    return
  }
  await actRecheckConfirmed(hashes)
}

export async function actRecheckConfirmed(hashes: string[]) {
  if (!hashes.length) return
  try {
    await api.recheckTorrents(join(hashes))
    toast('已开始强制重新校验', 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actReannounce(hashes: string[]) {
  if (!hashes.length) return
  try {
    await api.reannounceTorrents(join(hashes))
    toast('已强制重新汇报', 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

const QUEUE_LABEL = { top: '移至顶部', bottom: '移至底部', increase: '上移', decrease: '下移' } as const

export async function actQueue(kind: keyof typeof QUEUE_LABEL, hashes: string[]) {
  if (!hashes.length) return
  try {
    await api.queuePrio(kind, join(hashes))
    toast(`队列：${QUEUE_LABEL[kind]} ${hashes.length} 项`, 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actToggleSequential(t: Torrent) {
  const next = !t.seq_dl
  try {
    await api.toggleSequentialDownload(t.hash)
    toast(next ? '已开启顺序下载' : '已取消顺序下载', 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actToggleSuperSeeding(t: Torrent) {
  const next = !t.super_seeding
  try {
    await api.setSuperSeeding(t.hash, next)
    toast(next ? '已开启超级做种' : '已取消超级做种', 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actToggleAutoTMM(t: Torrent) {
  const next = !t.auto_tmm
  try {
    await api.setAutoManagement(t.hash, next)
    toast(next ? '已开启自动 Torrent 管理' : '已关闭自动 Torrent 管理', 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actToggleAlt() {
  try {
    const turningOn = !server.use_alt_speed_limits
    await api.toggleAltSpeed()
    toast(turningOn ? '备用限速已开启' : '备用限速已关闭', 'ok')
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

export async function actFilePrio(hash: string, index: number, priority: number) {
  try {
    await api.setFilePrio(hash, index, priority)
    refreshNow()
  } catch (e) {
    toast(errText(e), 'err')
  }
}

// ---- 弹窗入口 ----

export function askDelete(hashes: string[]) {
  if (!hashes.length) return
  view.menu.open = false
  // 偏好关闭“删除时确认”时直接删除（不删文件）
  if (!prefs.confirmDeletion) {
    actDelete(hashes, false)
    return
  }
  view.confirm.mode = 'delete'
  view.confirm.hashes = [...hashes]
  view.confirm.count = hashes.length
  view.confirm.open = true
}

export function actRename(hash: string) {
  const t = torrents.get(hash)
  if (!t) return
  openPrompt({
    title: '重命名 Torrent',
    hint: '修改任务名称；多文件任务会同时改名根文件夹（如勾选了自动 Torrent 管理，保存路径可能随之调整）。',
    label: '新名称',
    value: t.name || '',
    confirmText: '重命名',
    validate: (v) => (!v ? '名称不能为空' : null),
    onSubmit: async (v) => {
      await api.renameTorrent(hash, v)
      toast('已重命名', 'ok')
      refreshNow()
    },
  })
}

export function actSetLocation(hashes: string[]) {
  if (!hashes.length) return
  const t = torrents.get(hashes[0])
  openPrompt({
    title: '设置位置',
    hint: hashes.length > 1 ? `将 ${hashes.length} 个任务的保存位置改为下面的路径，已有文件会随之移动。` : '修改保存位置，已有文件会随之移动（需要 qBittorrent 有目标目录权限）。',
    label: '保存路径',
    value: t?.save_path || '',
    placeholder: '例如 D:\\Downloads\\电影',
    confirmText: '移动',
    validate: (v) => (!v ? '路径不能为空' : null),
    onSubmit: async (v) => {
      await api.setLocation(join(hashes), v)
      toast('已设置保存位置', 'ok')
      refreshNow()
    },
  })
}

export function actOpenLimits(hashes: string[], mode: 'speed' | 'share') {
  if (!hashes.length) return
  dialogs.limits = { hashes: [...hashes], mode }
}

export function actOpenTags(hashes: string[]) {
  if (!hashes.length) return
  dialogs.tags = [...hashes]
}

export function actOpenCategory(hashes: string[]) {
  if (!hashes.length) return
  dialogs.category = { mode: 'assign', hashes: [...hashes] }
}

export function actOpenCategoryManage() {
  dialogs.category = { mode: 'manage' }
}

export async function actExportTorrent(hash: string) {
  try {
    toast('正在导出 .torrent…', 'info')
    const t = torrents.get(hash)
    const fileName = `${String(t?.name || 'torrent').replace(/[\\/:*?"<>|]+/g, '_')}.torrent`
    let blob: Blob
    try {
      // 5.1.2 起 WebAPI 提供 /torrents/export，直接返回原始种子字节，v1/v2/混合种子都能保持原 Info Hash
      blob = await api.exportTorrent(hash)
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        if (!api.hasApi(2, 11, 0)) {
          throw new Error('当前 qBittorrent 版本过旧（需 5.0+ / WebAPI 2.11+）才支持导出原始 .torrent')
        }
        // 旧版本没有导出接口：只能按属性重建；buildTorrentFile 会校验 Info Hash，不一致时拒绝导出
        blob = (await buildTorrentFile(hash)).blob
      } else {
        throw e
      }
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    toast('已导出 .torrent 文件', 'ok')
  } catch (e) {
    toast(`导出失败：${errText(e)}`, 'err')
  }
}

export async function actAddUrls(urls: string): Promise<boolean> {
  try {
    const fd = new FormData()
    fd.append('urls', urls)
    await api.addTorrent(fd)
    toast('已添加到任务列表', 'ok')
    refreshNow()
    return true
  } catch (e) {
    toast(errText(e), 'err')
    return false
  }
}

export function selectAllVisible(hashes: string[]) {
  for (const h of hashes) selection.add(h)
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let unauthorizedHandler: (() => void) | null = null
export function onUnauthorized(fn: () => void) {
  unauthorizedHandler = fn
}

const API = 'api/v2'

interface ReqOpts {
  method?: string
  query?: Record<string, string | number | undefined | null>
  form?: Record<string, string | number | boolean | undefined | null>
  body?: BodyInit | null
  headers?: Record<string, string>
}

async function req(path: string, opts: ReqOpts = {}): Promise<Response> {
  let url = `${API}/${path}`
  if (opts.query) {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== undefined && v !== null) qs.set(k, String(v))
    }
    const s = qs.toString()
    if (s) url += `?${s}`
  }
  let method = opts.method || 'GET'
  let body: BodyInit | null = opts.body ?? null
  const headers: Record<string, string> = { ...(opts.headers || {}) }
  if (opts.form) {
    method = 'POST'
    const f = new URLSearchParams()
    for (const [k, v] of Object.entries(opts.form)) {
      if (v !== undefined && v !== null) f.set(k, String(v))
    }
    body = f.toString()
    headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
  }
  let res: Response
  try {
    res = await fetch(url, { method, body, headers, credentials: 'same-origin', cache: 'no-store' })
  } catch {
    throw new ApiError(0, '无法连接到 qBittorrent')
  }
  if (res.status === 401) {
    const text = await res.text().catch(() => '')
    if (path !== 'auth/login') unauthorizedHandler?.()
    throw new ApiError(401, text || '未登录或会话已过期')
  }
  if (res.status === 403) {
    // 实测 qBittorrent 5.1.2 未登录时会返回 403 Forbidden（不是文档里的 401），这里一并当成掉线处理；
    // 登录接口的 403 是“失败次数过多被封禁”，交给登录逻辑提示，不触发掉线回调
    const text = await res.text().catch(() => '')
    if (path !== 'auth/login') unauthorizedHandler?.()
    throw new ApiError(403, text || '请求被拒绝')
  }
  if (!res.ok) {
    const text = (await res.text().catch(() => '')).trim()
    if (res.status === 404 || res.status === 405) {
      // 旧版 qBittorrent 缺少该接口：给出可读提示而不是裸 404
      throw new ApiError(res.status, '当前 qBittorrent 版本不支持该操作（接口不存在）')
    }
    throw new ApiError(res.status, text || `HTTP ${res.status}`)
  }
  return res
}

export async function login(username: string, password: string): Promise<void> {
  const res = await req('auth/login', { form: { username, password } })
  if (res.status === 200) {
    const text = await res.text().catch(() => '')
    if (/fail/i.test(text) || !/ok/i.test(text)) throw new ApiError(401, '用户名或密码不正确')
  }
}

export async function logout(): Promise<void> {
  await req('auth/logout', { method: 'POST' })
}

export async function getVersion(): Promise<string> {
  return (await req('app/version')).text()
}

export async function getWebApiVersion(): Promise<string> {
  return (await req('app/webapiVersion')).text()
}

export async function maindata(rid: number): Promise<any> {
  return (await req('sync/maindata', { query: { rid } })).json()
}

export async function torrentPeers(hash: string, rid: number): Promise<any> {
  return (await req('sync/torrentPeers', { query: { hash, rid } })).json()
}

export async function getProperties(hash: string): Promise<any> {
  return (await req('torrents/properties', { query: { hash } })).json()
}

export async function getFiles(hash: string): Promise<any[]> {
  return (await req('torrents/files', { query: { hash } })).json()
}

export async function getTrackers(hash: string): Promise<any[]> {
  return (await req('torrents/trackers', { query: { hash } })).json()
}

export async function getWebseeds(hash: string): Promise<any[]> {
  return (await req('torrents/webseeds', { query: { hash } })).json()
}

export async function getPieceStates(hash: string): Promise<number[]> {
  return (await req('torrents/pieceStates', { query: { hash } })).json()
}

export async function getPieceHashes(hash: string): Promise<string[]> {
  return (await req('torrents/pieceHashes', { query: { hash } })).json()
}

/** 导出原始 .torrent（qBittorrent 5.1.2 / WebAPI 2.11.4 已提供 /torrents/export） */
export async function addPeers(hashes: string, peers: string): Promise<void> {
  await req('torrents/addPeers', { form: { hashes, peers } })
}

export async function banPeers(peers: string): Promise<void> {
  await req('transfer/banPeers', { form: { peers } })
}

export async function renameTorrentFile(hash: string, oldPath: string, newPath: string): Promise<void> {
  await req('torrents/renameFile', { form: { hash, oldPath, newPath } })
}

export async function renameTorrentFolder(hash: string, oldPath: string, newPath: string): Promise<void> {
  await req('torrents/renameFolder', { form: { hash, oldPath, newPath } })
}

export async function exportTorrent(hash: string): Promise<Blob> {
  const res = await req('torrents/export', { query: { hash } })
  return res.blob()
}

// ---- 写操作 ----

export async function stopTorrents(hashes: string): Promise<void> {
  // WebAPI 2.11.2 起 pause 改名 stop
  await req(hasApi(2, 11, 2) ? 'torrents/stop' : 'torrents/pause', { form: { hashes } })
}

export async function startTorrents(hashes: string): Promise<void> {
  await req(hasApi(2, 11, 2) ? 'torrents/start' : 'torrents/resume', { form: { hashes } })
}

export async function deleteTorrents(hashes: string, deleteFiles: boolean): Promise<void> {
  await req('torrents/delete', { form: { hashes, deleteFiles: String(deleteFiles) } })
}

export async function recheckTorrents(hashes: string): Promise<void> {
  await req('torrents/recheck', { form: { hashes } })
}

export async function reannounceTorrents(hashes: string): Promise<void> {
  await req('torrents/reannounce', { form: { hashes } })
}

export async function setFilePrio(hash: string, id: number | string, priority: number): Promise<void> {
  // id 支持多个文件 id 用 | 拼接，一次请求批量设置同一优先级
  await req('torrents/filePrio', { form: { hash, id, priority } })
}

export async function toggleAltSpeed(): Promise<void> {
  await req('transfer/toggleSpeedLimitsMode', { method: 'POST' })
}

export async function getPreferences(): Promise<any> {
  return (await req('app/preferences')).json()
}

export async function setPreferences(patch: Record<string, unknown>): Promise<void> {
  await req('app/setPreferences', { form: { json: JSON.stringify(patch) } })
}

// ---- 任务操作（与 PC 端功能对齐） ----

export async function setForceStart(hashes: string, value: boolean): Promise<void> {
  await req('torrents/setForceStart', { form: { hashes, value: String(value) } })
}

export async function queuePrio(kind: 'top' | 'bottom' | 'increase' | 'decrease', hashes: string): Promise<void> {
  await req(`torrents/${kind}Prio`, { form: { hashes } })
}

export async function toggleSequentialDownload(hashes: string): Promise<void> {
  await req('torrents/toggleSequentialDownload', { form: { hashes } })
}

export async function setSuperSeeding(hashes: string, value: boolean): Promise<void> {
  await req('torrents/setSuperSeeding', { form: { hashes, value: String(value) } })
}

export async function setAutoManagement(hashes: string, enable: boolean): Promise<void> {
  await req('torrents/setAutoManagement', { form: { hashes, enable: String(enable) } })
}

export async function renameTorrent(hash: string, name: string): Promise<void> {
  await req('torrents/rename', { form: { hash, name } })
}

export async function setLocation(hashes: string, location: string): Promise<void> {
  await req('torrents/setLocation', { form: { hashes, location } })
}

export async function setDownloadLimit(hashes: string, limit: number): Promise<void> {
  // WebAPI 2.8.15 前使用旧的 POST torrents/downloadLimit 接口
  await req(hasApi(2, 8, 15, 0) ? 'torrents/setDownloadLimit' : 'torrents/downloadLimit', { form: { hashes, limit } })
}

export async function setUploadLimit(hashes: string, limit: number): Promise<void> {
  await req(hasApi(2, 8, 15, 0) ? 'torrents/setUploadLimit' : 'torrents/uploadLimit', { form: { hashes, limit } })
}

export async function setShareLimits(
  hashes: string,
  limits: { ratioLimit?: number; seedingTimeLimit?: number; inactiveSeedingTimeLimit?: number }
): Promise<void> {
  // 只提交被修改的项，避免多选时用第一个任务的值覆盖其他任务
  const form: Record<string, string | number> = { hashes }
  if (limits.ratioLimit !== undefined) form.ratioLimit = limits.ratioLimit
  if (limits.seedingTimeLimit !== undefined) form.seedingTimeLimit = limits.seedingTimeLimit
  if (limits.inactiveSeedingTimeLimit !== undefined) form.inactiveSeedingTimeLimit = limits.inactiveSeedingTimeLimit
  // 后续 WebAPI 的新增参数做前向兼容（5.1.2 / 2.11.4 不发送）
  if (hasApi(2, 12, 0)) form.shareLimitAction = 'Default'
  if (hasApi(2, 16, 2)) form.shareLimitsMode = 'Default'
  await req('torrents/setShareLimits', { form })
}

export async function setCategory(hashes: string, category: string): Promise<void> {
  await req('torrents/setCategory', { form: { hashes, category } })
}

export async function createCategory(category: string, savePath: string): Promise<void> {
  await req('torrents/createCategory', { form: { category, savePath } })
}

export async function editCategory(category: string, savePath: string): Promise<void> {
  await req('torrents/editCategory', { form: { category, savePath } })
}

export async function removeCategories(categories: string): Promise<void> {
  await req('torrents/removeCategories', { form: { categories } })
}

export async function createTags(tags: string): Promise<void> {
  await req('torrents/createTags', { form: { tags } })
}

export async function deleteTags(tags: string): Promise<void> {
  await req('torrents/deleteTags', { form: { tags } })
}

export async function addTags(hashes: string, tags: string): Promise<void> {
  await req('torrents/addTags', { form: { hashes, tags } })
}

export async function removeTags(hashes: string, tags: string): Promise<void> {
  await req('torrents/removeTags', { form: { hashes, tags } })
}

export async function addTrackers(hash: string, urls: string): Promise<void> {
  await req('torrents/addTrackers', { form: { hash, urls } })
}

export async function editTracker(hash: string, origUrl: string, newUrl: string): Promise<void> {
  // WebAPI 2.13.0 起参数名由 origUrl 改为 url
  const form: Record<string, string> = { hash, newUrl }
  form[hasApi(2, 13, 0) ? 'url' : 'origUrl'] = origUrl
  await req('torrents/editTracker', { form })
}

export async function removeTrackers(hash: string, urls: string): Promise<void> {
  await req('torrents/removeTrackers', { form: { hash, urls } })
}

// ---- 日志 / RSS / 搜索 ----

export async function getMainLog(): Promise<any[]> {
  const r = await req('log/main', { query: { last_known_id: -1, info: 'true', normal: 'true', warning: 'true', critical: 'true' } })
  return r.json()
}

export async function rssItems(withData = true): Promise<any> {
  return (await req('rss/items', { query: { withData: String(withData) } })).json()
}

export async function rssAddFeed(url: string, path = ''): Promise<void> {
  const form: Record<string, string> = { url }
  if (path) form.path = path
  await req('rss/addFeed', { form })
}

export async function rssRemoveItem(path: string): Promise<void> {
  await req('rss/removeItem', { form: { path } })
}

export async function rssRefreshItem(itemPath: string): Promise<void> {
  await req('rss/refreshItem', { form: { itemPath } })
}

export async function rssAddFolder(path: string): Promise<void> {
  await req('rss/addFolder', { form: { path } })
}

export async function rssMoveItem(itemPath: string, destPath: string): Promise<void> {
  await req('rss/moveItem', { form: { itemPath, destPath } })
}

export async function rssMarkAsRead(itemPath: string, articleId?: string): Promise<void> {
  const form: Record<string, string> = { itemPath }
  if (articleId !== undefined && articleId !== '') form.articleId = String(articleId)
  await req('rss/markAsRead', { form })
}

export async function rssRules(): Promise<Record<string, any>> {
  return (await req('rss/rules')).json()
}

export async function rssSetRule(ruleName: string, ruleDef: Record<string, any>): Promise<void> {
  await req('rss/setRule', { form: { ruleName, ruleDef: JSON.stringify(ruleDef) } })
}

export async function rssRenameRule(origRuleName: string, newRuleName: string): Promise<void> {
  await req('rss/renameRule', { form: { origRuleName, newRuleName } })
}

export async function rssRemoveRule(ruleName: string): Promise<void> {
  await req('rss/removeRule', { form: { ruleName } })
}

export async function rssMatchingArticles(ruleName: string): Promise<any> {
  return (await req('rss/matchingArticles', { query: { ruleName } })).json()
}

export async function searchPlugins(): Promise<any[]> {
  return (await req('search/plugins')).json()
}

export async function searchStart(pattern: string, plugins = 'all', category = 'all'): Promise<{ id: number }> {
  return (await req('search/start', { form: { pattern, plugins, category } })).json()
}

export async function searchInstallPlugin(sources: string): Promise<void> {
  await req('search/installPlugin', { form: { sources } })
}

export async function searchUninstallPlugin(names: string): Promise<void> {
  await req('search/uninstallPlugin', { form: { names } })
}

export async function searchEnablePlugin(names: string, enable: boolean): Promise<void> {
  await req('search/enablePlugin', { form: { names, enable: String(enable) } })
}

export async function searchUpdatePlugins(): Promise<void> {
  await req('search/updatePlugins', { method: 'POST' })
}

export async function searchResults(id: number, limit = 100, offset = 0): Promise<any> {
  return (await req('search/results', { query: { id, limit, offset } })).json()
}

export async function searchStop(id: number): Promise<void> {
  await req('search/stop', { form: { id } })
}

export async function searchDelete(id: number): Promise<void> {
  await req('search/delete', { form: { id } })
}

export async function addTorrent(form: FormData): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${API}/torrents/add`, { method: 'POST', body: form, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, '无法连接到 qBittorrent')
  }
  const text = await res.text().catch(() => '')
  if (res.status === 401) {
    unauthorizedHandler?.()
    throw new ApiError(401, text || '未登录')
  }
  if (res.status === 403) throw new ApiError(403, text || '请求被拒绝')
  if (!res.ok) throw new ApiError(res.status, text || `HTTP ${res.status}`)
  // HTTP 200 也可能是拒绝：5.1.2 返回正文 "Fails."；WebAPI 2.14+ 返回 JSON 计数
  if (hasApi(2, 14, 0)) {
    try {
      const j = JSON.parse(text)
      if (j && typeof j === 'object') {
        const fail = Number(j.failureCount ?? 0)
        const ok = Number(j.successCount ?? 0)
        const pend = Number(j.pendingCount ?? 0)
        if (fail > 0 && ok === 0 && pend === 0) throw new ApiError(409, 'qBittorrent 拒绝了这些链接或文件')
      }
    } catch (e) {
      if (e instanceof ApiError) throw e
    }
  } else if (/^fail/i.test(text.trim())) {
    throw new ApiError(409, 'qBittorrent 拒绝了这些链接或文件')
  }
  return text
}

// 版本判断由 store 在登录后注入，避免循环依赖
let apiVersion: [number, number, number] = [0, 0, 0]
export function setApiVersion(v: [number, number, number]) {
  apiVersion = v
}
export function hasApi(maj: number, min: number, patch = 0): boolean {
  const [a, b, c] = apiVersion
  if (a !== maj) return a > maj
  if (b !== min) return b > min
  return c >= patch
}

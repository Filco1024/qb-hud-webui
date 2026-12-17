import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const results = []
function check(name, cond, detail = '') {
  results.push([cond ? 'PASS' : 'FAIL', name])
  console.log(cond ? 'PASS' : 'FAIL', name, detail || '')
}
const s = await launch({ width: 1440, height: 900, port: 9360 })
const ev = (x) => s.evaluate(x)
const sleep = (ms) => s.sleep(ms)
const md = async () => (await fetch(BASE + 'api/v2/sync/maindata?rid=0')).json()
const prefs = async () => (await fetch(BASE + 'api/v2/app/preferences')).json()
const setVal = (sel, val) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
const clickText = (sel, text) => ev(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => x.textContent.replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(text)})); if (!b) return false; b.click(); return true })()`)
const esc = () => ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)

async function openMenuByTitle(title) {
  const found = await ev(`(() => { const r = [...document.querySelectorAll('.trow')].find(x => x.querySelector('.nm-title')?.textContent === ${JSON.stringify(title)}); if (!r) return false; r.scrollIntoView({ block: 'center' }); return true })()`)
  if (!found) return false
  // 滚动会收起已打开的菜单，先滚到中间等滚动结束再发右键事件
  await sleep(300)
  return ev(`(() => { const r = [...document.querySelectorAll('.trow')].find(x => x.querySelector('.nm-title')?.textContent === ${JSON.stringify(title)}); if (!r) return false; r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 520, clientY: 300 })); return true })()`)
}
const clickMenu = (text) =>
  ev(`(() => { const b = [...document.querySelectorAll('.menu button')].find(x => x.textContent.replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(text)})); if (!b) return false; b.click(); return true })()`)
async function findByHash(hash) {
  const d = await md()
  return d.torrents[hash]
}
async function waitFor(fn, tries = 20, gap = 250) {
  for (let i = 0; i < tries; i++) {
    const v = await fn()
    if (v) return v
    await sleep(gap)
  }
  return null
}

try {
  await s.goto(BASE, 3600)
  const d0 = await md()
  const entry = Object.entries(d0.torrents).find(([, t]) => t.name.startsWith('Debian 13.2'))
  const DEB_HASH = entry ? entry[0] : ''
  const deb = entry ? entry[1] : null
  check('准备：找到 Debian 下载中任务', !!deb, deb?.name)
  let DEB_NAME = deb.name

  // 详情头部命名（先看按钮名）
  await s.goto(`${BASE}#/t/${DEB_HASH}/overview`, 2200)
  const acts = await ev(`[...document.querySelectorAll('.d-actions .pill-btn')].map(x => x.textContent.trim())`)
  check('详情按钮使用 PC 名称', acts.includes('强制重新校验') && acts.includes('强制重新汇报') && acts.includes('更多…'), JSON.stringify(acts))
  await esc()
  await sleep(500)

  // 1. 强制继续
  await openMenuByTitle(DEB_NAME)
  console.log('DBG menu:', JSON.stringify(await ev(`({ menu: !!document.querySelector('.menu'), items: [...document.querySelectorAll('.menu button')].map(b => b.textContent.replace(/\\s+/g, ' ').trim()) })`)))
  check('右键菜单项齐全', await ev(`['强制继续','强制重新校验','强制重新汇报','移至顶部','顺序下载','超级做种','自动 Torrent 管理','限速…','做种限制…','重命名…','设置位置…','分类…','标签…','导出 .torrent','复制磁力链接'].every(t => [...document.querySelectorAll('.menu button')].some(b => b.textContent.replace(/\\s+/g,' ').trim().startsWith(t)))`))
  await clickMenu('强制继续')
  await sleep(1000)
  let t = await findByHash(DEB_HASH)
  check('强制继续生效', t.force_start === true, `force_start=${t.force_start}`)

  // 2. 顺序下载
  await openMenuByTitle(DEB_NAME)
  await clickMenu('顺序下载')
  await sleep(900)
  t = await findByHash(DEB_HASH)
  check('顺序下载生效', t.seq_dl === true, `seq_dl=${t.seq_dl}`)

  // 3. 限速
  await openMenuByTitle(DEB_NAME)
  await clickMenu('限速')
  await sleep(400)
  check('限速弹窗出现', await ev(`!!document.querySelector('.speed-modal #lim-dl')`))
  await setVal('#lim-dl', '512')
  await setVal('#lim-up', '128')
  await ev(`document.querySelector('.speed-modal .btn.primary').click()`)
  await sleep(900)
  t = await findByHash(DEB_HASH)
  check('单任务限速生效', t.dl_limit === 512 * 1024 && t.up_limit === 128 * 1024, `dl=${t.dl_limit} up=${t.up_limit}`)

  // 4. 做种限制
  await openMenuByTitle(DEB_NAME)
  await clickMenu('做种限制')
  await sleep(400)
  await setVal('#lim-ratio', '2.5')
  await setVal('#lim-seed', '120')
  await ev(`document.querySelector('.speed-modal .btn.primary').click()`)
  await sleep(900)
  t = await findByHash(DEB_HASH)
  check('做种限制生效', t.ratio_limit === 2.5 && t.seeding_time_limit === 120, `ratio=${t.ratio_limit} time=${t.seeding_time_limit}`)

  // 5. 重命名
  await openMenuByTitle(DEB_NAME)
  await clickMenu('重命名')
  await sleep(380)
  await setVal('#pr-input', 'Debian 改名测试')
  await ev(`document.querySelector('.modal .btn.primary').click()`)
  await sleep(1000)
  t = await findByHash(DEB_HASH)
  DEB_NAME = 'Debian 改名测试'
  check('重命名生效', t.name === DEB_NAME && (await ev(`[...document.querySelectorAll('.trow .nm-title')].some(x => x.textContent === 'Debian 改名测试')`)), t.name)

  // 6. 设置位置
  await openMenuByTitle(DEB_NAME)
  await clickMenu('设置位置')
  await sleep(380)
  await setVal('#pr-input', '/data/moved')
  await ev(`document.querySelector('.modal .btn.primary').click()`)
  await sleep(900)
  t = await findByHash(DEB_HASH)
  check('设置位置生效', t.save_path === '/data/moved', t.save_path)

  // 7. 分类管理 + 设置分类
  await openMenuByTitle(DEB_NAME)
  await clickMenu('分类')
  await sleep(380)
  check('分类弹窗（分配模式）出现', await ev(`!!document.querySelector('.cat-modal') && [...document.querySelectorAll('.cat-modal .chip')].some(x => x.textContent.includes('未分类'))`))
  await clickText('.cat-modal .chip', '管理分类')
  await sleep(300)
  await clickText('.cat-modal .btn.primary', '新建分类')
  await sleep(250)
  await setVal('#cat-name', '测试分类')
  await setVal('#cat-path', '/data/testcat')
  await ev(`document.querySelector('.cat-form .btn.primary').click()`)
  await sleep(900)
  let dmd = await md()
  check('新建分类生效', dmd.categories?.['测试分类']?.savePath === '/data/testcat', JSON.stringify(dmd.categories?.['测试分类'] || null))
  await clickText('.cat-modal .btn.ghost', '关闭')
  await sleep(300)
  await openMenuByTitle(DEB_NAME)
  await clickMenu('分类')
  await sleep(380)
  await clickText('.cat-modal .chip', '测试分类')
  await sleep(1000)
  t = await findByHash(DEB_HASH)
  check('设置任务分类生效', t.category === '测试分类', t.category)
  check('侧栏出现新分类', await ev(`[...document.querySelectorAll('.sidebar .nav-item')].some(x => x.textContent.includes('测试分类'))`))
  await ev(`(() => { const b = [...document.querySelectorAll('.sidebar .nav-item')].find(x => x.textContent.includes('管理分类')); if (!b) return false; b.click(); return true })()`)
  await sleep(380)
  await ev(`(() => { const row = [...document.querySelectorAll('.cat-modal .cat-row')].find(r => r.textContent.includes('测试分类')); if (!row) return false; row.querySelector('.pill-btn.danger').click(); return true })()`)
  await sleep(900)
  dmd = await md()
  t = await findByHash(DEB_HASH)
  check('移除分类生效且任务回到未分类', !('测试分类' in (dmd.categories || {})) && t.category === '', `cats=${Object.keys(dmd.categories || {})} cat=${t.category}`)
  await esc()
  await sleep(400)

  // 8. 标签
  await openMenuByTitle(DEB_NAME)
  await clickMenu('标签')
  await sleep(400)
  check('标签弹窗出现', await ev(`!!document.querySelector('.tags-modal')`))
  await setVal('.tags-modal .tag-add-row .inp', '单元测试')
  await sleep(120)
  await ev(`document.querySelector('.tags-modal .tag-add-row .btn').click()`)
  await sleep(250)
  await ev(`document.querySelector('.tags-modal .btn.primary').click()`)
  await sleep(950)
  t = await findByHash(DEB_HASH)
  check('添加标签生效', String(t.tags).includes('单元测试'), t.tags)
  await openMenuByTitle(DEB_NAME)
  const tagMenuOk = await clickMenu('标签')
  await sleep(400)
  const tagItems = await ev(`[...document.querySelectorAll('.tags-modal .tag-item')].map(x => x.textContent.replace(/\\s+/g,' ').trim())`)
  console.log('DBG tags reopen:', tagMenuOk, JSON.stringify(tagItems))
  const tagClicked = await ev(`(() => { const item = [...document.querySelectorAll('.tags-modal .tag-item')].find(x => x.textContent.includes('单元测试')); if (!item) return false; item.querySelector('input[type=checkbox]').click(); return true })()`)
  await sleep(200)
  if (tagClicked) await ev(`document.querySelector('.tags-modal .btn.primary').click()`)
  await sleep(950)
  t = await findByHash(DEB_HASH)
  check('移除标签生效', !String(t.tags).includes('单元测试'), t.tags || '(空)')

  // 9. 队列优先级
  await openMenuByTitle(DEB_NAME)
  await ev(`(() => { const b = [...document.querySelectorAll('.menu-grid button')].find(x => x.textContent.trim() === '移至顶部'); b.click(); return true })()`)
  await sleep(800)
  t = await findByHash(DEB_HASH)
  check('队列移至顶部', t.priority === 0, `priority=${t.priority}`)
  await openMenuByTitle(DEB_NAME)
  await ev(`(() => { const b = [...document.querySelectorAll('.menu-grid button')].find(x => x.textContent.trim() === '移至底部'); b.click(); return true })()`)
  await sleep(800)
  t = await findByHash(DEB_HASH)
  check('队列移至底部', t.priority === 9999, `priority=${t.priority}`)

  // 10. 导出 .torrent
  await ev(`(() => { window.__exp = null; window.__blob = null; window.__origClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__exp = { name: this.download }; return } return window.__origClick.call(this) }; URL.createObjectURL = (b) => { window.__blob = b; return 'blob:test-export' }; return true })()`)
  await openMenuByTitle(DEB_NAME)
  await clickMenu('导出 .torrent')
  await sleep(1500)
  const ex = await ev(`(async () => { const b = window.__blob; if (!b) return null; const buf = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < 60; i++) s += String.fromCharCode(buf[i]); return { name: window.__exp?.name, size: buf.length, head: s } })()`)
  check('导出 .torrent 文件', !!ex && ex.name === 'Debian 改名测试.torrent' && ex.size > 100000 && ex.head.startsWith('d8:announce'), JSON.stringify({ name: ex?.name, size: ex?.size, head: ex?.head?.slice(0, 24) }))
  await ev(`(() => { HTMLAnchorElement.prototype.click = window.__origClick; window.__blob = null; return true })()`)

  // 11. 全部暂停 / 全部继续
  await ev(`document.querySelector('[aria-label="全部暂停"]').click()`)
  await sleep(1200)
  let allStopped = Object.values((await md()).torrents).every((x) => String(x.state).startsWith('stopped'))
  check('全部暂停生效', allStopped)
  await ev(`document.querySelector('[aria-label="全部继续"]').click()`)
  await sleep(1300)
  const noneStopped = Object.values((await md()).torrents).every((x) => !String(x.state).startsWith('stopped') && !String(x.state).startsWith('paused'))
  check('全部继续生效', noneStopped)

  // 12. Tracker 添加 / 编辑 / 移除
  await s.goto(`${BASE}#/t/${DEB_HASH}/trackers`, 2400)
  await ev(`document.querySelector('.trk-tools .pill-btn').click()`)
  await sleep(380)
  await setVal('#pr-input', 'https://new.example.org/announce')
  await ev(`document.querySelector('.modal .btn.primary').click()`)
  await sleep(1000)
  let urls = await ev(`[...document.querySelectorAll('.trk-url')].map(x => x.textContent.trim())`)
  check('添加 Tracker 生效', urls.includes('https://new.example.org/announce'), JSON.stringify(urls.slice(-2)))
  await ev(`(() => { const row = [...document.querySelectorAll('.trk')].find(r => r.textContent.includes('https://new.example.org/announce')); row.querySelectorAll('.trk-ops .pill-btn')[0].click(); return true })()`)
  await sleep(380)
  check('编辑 Tracker 弹窗预填原地址', (await ev(`document.querySelector('#pr-input')?.value`)) === 'https://new.example.org/announce')
  await setVal('#pr-input', 'https://edited.example.org/announce')
  await ev(`document.querySelector('.modal .btn.primary').click()`)
  await sleep(1000)
  urls = await ev(`[...document.querySelectorAll('.trk-url')].map(x => x.textContent.trim())`)
  check('编辑 Tracker 生效', urls.includes('https://edited.example.org/announce') && !urls.includes('https://new.example.org/announce'))
  await ev(`(() => { const row = [...document.querySelectorAll('.trk')].find(r => r.textContent.includes('https://edited.example.org/announce')); row.querySelectorAll('.trk-ops .pill-btn')[1].click(); return true })()`)
  await sleep(900)
  urls = await ev(`[...document.querySelectorAll('.trk-url')].map(x => x.textContent.trim())`)
  check('移除 Tracker 生效', !urls.includes('https://edited.example.org/announce') && urls.length >= 2)
  await esc()
  await sleep(450)

  // 13. 统计与执行日志
  await clickText('.side-foot .pill-btn', '统计')
  await sleep(500)
  const info = await ev(`({ stats: document.querySelectorAll('.info-modal .stat-card').length, text: (document.querySelector('.info-modal')?.textContent || '').replace(/\\s+/g, ' ').slice(0, 160) })`)
  check('统计弹窗显示数据', info.stats >= 10 && info.text.includes('累计下载'), JSON.stringify({ stats: info.stats }))
  await clickText('.info-tabs .d-tab', '执行日志')
  await sleep(800)
  const logs = await ev(`({ n: document.querySelectorAll('.log-row').length, t: document.querySelector('.log-row')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 50) })`)
  check('执行日志弹窗显示日志', logs.n >= 3, JSON.stringify(logs))
  await esc()
  await sleep(350)
  check('Esc 关闭统计日志弹窗', await ev(`!document.querySelector('.info-modal')`))

  // 14. 选项（7 个标签页，对齐原始 WebUI 设置的常见项）
  await clickText('.side-foot .pill-btn', '选项')
  await sleep(650)
  const st0 = await ev(`({ tabs: [...document.querySelectorAll('.opt-tabs .d-tab')].map(x => x.textContent.trim()), save: document.querySelector('#st-save_path')?.value, md: document.querySelector('#st-max_active_downloads')?.value })`)
  check('选项弹窗有完整标签页并读取当前配置', ['下载','连接','速度','BitTorrent','RSS','Web UI','高级'].every(t => st0.tabs.includes(t)) && st0.save === '/data/downloads' && st0.md === '3', JSON.stringify(st0))
  await s.shot('.shots/f-options.png')
  await setVal('#st-save_path', '/data/new-save')
  await setVal('#st-max_active_downloads', '7')
  await clickText('.opt-tabs .d-tab', '连接')
  await sleep(300)
  check('连接页显示监听端口与协议', (await ev(`document.querySelector('#st-listen_port')?.value`)) === '61241' && (await ev(`!!document.querySelector('#st-bittorrent_protocol')`)))
  await clickText('.opt-tabs .d-tab', 'BitTorrent')
  await sleep(300)
  await ev(`(() => { const l = [...document.querySelectorAll('.opt-check')].find(x => x.textContent.includes('启用 DHT')); l.querySelector('input').click(); return true })()`)
  await sleep(120)
  await ev(`document.querySelector('.settings-modal .btn.primary').click()`)
  await sleep(1100)
  const p1 = await prefs()
  check('保存选项生效（含 BitTorrent 页开关）', p1.save_path === '/data/new-save' && p1.max_active_downloads === 7 && p1.dht === false, `save=${p1.save_path} md=${p1.max_active_downloads} dht=${p1.dht}`)

  console.log('DBG stage before rss:', JSON.stringify(await ev(`({ n: window.__qb.torrents.size, sync: window.__qb.sync })`)))
  // 15. RSS
  await clickText('.side-foot .pill-btn', 'RSS')
  await sleep(500)
  await setVal('.rss-modal .tag-add-row .inp', 'https://mock.example/feed.xml')
  await sleep(120)
  await ev(`document.querySelector('.rss-modal .tag-add-row .btn.primary').click()`)
  await waitFor(async () => (await ev(`document.querySelectorAll('.rss-feed').length`)) > 0, 12, 300)
  await sleep(300)
  const rss = await ev(`({ feeds: document.querySelectorAll('.rss-feed').length, arts: document.querySelectorAll('.rss-art').length })`)
  check('RSS 订阅并展示条目', rss.feeds === 1 && rss.arts === 3, JSON.stringify(rss))
  await ev(`document.querySelector('.rss-art .pill-btn').click()`)
  await sleep(1000)
  const rssAdd = Object.values((await md()).torrents).find((x) => x.name.includes('mock.example-示例-1'))
  check('RSS 条目可添加到任务列表', !!rssAdd, rssAdd?.name || 'not found')
  await ev(`document.querySelector('.rss-feed .pill-btn.danger').click()`)
  await sleep(900)
  check('移除 RSS 订阅', (await ev(`document.querySelectorAll('.rss-feed').length`)) === 0)
  await esc()
  await sleep(350)

  // 16. 搜索
  await clickText('.side-foot .pill-btn', '搜索')
  await sleep(600)
  const sp = await ev(`(document.querySelector('.search-modal')?.textContent || '').replace(/\\s+/g, ' ')`)
  check('搜索弹窗列出插件', sp.includes('Mock 演示站点'), sp.slice(0, 50))
  await setVal('.search-modal .tag-add-row .inp', '测试')
  await sleep(120)
  await ev(`document.querySelector('.search-modal .tag-add-row .btn.primary').click()`)
  await waitFor(async () => (await ev(`document.querySelectorAll('.search-row').length`)) >= 3, 12, 300)
  const sres = await ev(`({ n: document.querySelectorAll('.search-row').length, first: document.querySelector('.search-row')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) })`)
  check('搜索结果展示', sres.n === 3, JSON.stringify(sres))
  await ev(`document.querySelector('.search-row .pill-btn').click()`)
  await sleep(1000)
  const sAdd = Object.values((await md()).torrents).find((x) => x.name === '测试-1')
  check('搜索结果可添加任务', !!sAdd, sAdd?.name || 'not found')
  await esc()
  await sleep(400)

  console.log('DBG stage before picker:', JSON.stringify(await ev(`({ n: window.__qb.torrents.size, sync: window.__qb.sync })`)))
  // 17. 添加种子：顺序下载 + 添加后选择内容
  await ev(`document.querySelector('.add-btn').click()`)
  await sleep(400)
  await setVal('#add-urls', 'magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=' + encodeURIComponent('选择内容测试'))
  await ev(`(() => { for (const l of document.querySelectorAll('.modal .check')) { const t = l.textContent.replace(/\\s+/g, ' '); if (t.includes('顺序下载')) l.querySelector('input').click(); if (t.includes('添加后选择要下载的文件')) l.querySelector('input').click() } return true })()`)
  await sleep(150)
  console.log('DBG before submit:', JSON.stringify(await ev(`({ addModal: !!document.querySelector('form.modal'), checks: [...document.querySelectorAll('.modal .check')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()), btn: !!document.querySelector('.modal .btn.primary'), disabled: document.querySelector('.modal .btn.primary')?.disabled })`)))
  await ev(`document.querySelector('.add-btn') ? document.querySelector('.modal .btn.primary').click() : null`)
  for (let i = 0; i < 8; i++) {
    await sleep(400)
    const dbg = await ev(`({ picker: !!document.querySelector('.picker-modal'), rows: document.querySelectorAll('.picker-row').length, toasts: [...document.querySelectorAll('.toast')].map(x=>x.textContent).join('|'), hasRow: [...document.querySelectorAll('.trow .nm-title')].some(x => x.textContent === '选择内容测试'), qb: window.__qb ? { picker: window.__qb.dialogs.picker, n: window.__qb.torrents.size, last: [...window.__qb.torrents.values()].slice(-3).map(t=>t.name) } : null })`)
    console.log('DBG poll', i, JSON.stringify(dbg))
    if (dbg.rows > 0) break
  }
  await waitFor(async () => (await ev(`document.querySelectorAll('.picker-row').length`)) >= 2, 24, 300)
  console.log('DBG picker rows:', await ev(`document.querySelectorAll('.picker-row').length`), 'has 选择内容测试:', JSON.stringify(Object.values((await md()).torrents).map(t=>t.name).filter(n=>n.includes('选择'))))
  const pk = await ev(`({ rows: document.querySelectorAll('.picker-row').length, name: document.querySelector('.picker-modal h3')?.textContent })`)
  check('添加后弹出内容选择弹窗', pk.rows >= 2, JSON.stringify(pk))
  await s.shot('.shots/f-picker.png')
  check('内容选择弹窗出现且有文件', pk.rows >= 2, JSON.stringify(pk))
  if (pk.rows >= 2) {
    await ev(`document.querySelectorAll('.picker-row')[1].querySelector('input[type=checkbox]').click()`)
    await sleep(200)
    await ev(`document.querySelector('.picker-modal .btn.primary').click()`)
  }
  await sleep(1300)
  const pickEntry = Object.entries((await md()).torrents).find(([, x]) => x.name === '选择内容测试')
  const pickT = pickEntry ? pickEntry[1] : null
  const pickFiles = pickEntry ? await (await fetch(BASE + 'api/v2/torrents/files?hash=' + pickEntry[0])).json() : []
  check('内容选择应用文件优先级并开始', !!pickT && pickFiles[1]?.priority === 0 && pickFiles[0]?.priority === 1 && pickT.seq_dl === true && !String(pickT.state).startsWith('stopped'), JSON.stringify({ prio: pickFiles.map((f) => f.priority), seq: pickT?.seq_dl, state: pickT?.state }))

  // 18. 拖拽 .torrent 到主窗口
  await ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array([100, 56, 58])], '拖拽测试.torrent', { type: 'application/x-bittorrent' })); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return true })()`)
  await sleep(500)
  const dropped = await ev(`({ modal: !!document.querySelector('.modal'), files: [...document.querySelectorAll('.file-pick span')].map(x => x.textContent).join('|') })`)
  check('拖拽 .torrent 到主窗口可添加', dropped.modal && dropped.files.includes('拖拽测试.torrent'), JSON.stringify(dropped))
  await clickText('.modal .btn.ghost', '取消')
  await sleep(350)

  check('无控制台错误', s.errors.length === 0, s.errors.join(' ; '))
  const fails = results.filter((r) => r[0] === 'FAIL')
  console.log(`\n${results.length - fails.length}/${results.length} passed`)
  if (fails.length) process.exitCode = 1
} catch (e) {
  console.error('TEST ERROR', e)
  process.exitCode = 1
} finally {
  await s.close()
}

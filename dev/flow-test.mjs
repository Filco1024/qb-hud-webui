import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const HASH = 'b6c02e74cc01af8eab4abce8103dcc8c95d44a36'
const s = await launch({ width: 1440, height: 900 })
const results = []
function check(name, cond, detail = '') {
  results.push([cond ? 'PASS' : 'FAIL', name])
  console.log(cond ? 'PASS' : 'FAIL', name, detail || '')
}
const ev = (x) => s.evaluate(x)

try {
  await s.goto(BASE, 3800)

  // 1 基线
  const base = await ev(`({ rows: document.querySelectorAll('.trow').length, title: document.querySelector('.lt-title')?.textContent.trim() })`)
  check('列表有种子行', base.rows > 5, JSON.stringify(base))

  // 1a 顶栏：累计流量圆环 + 做种体积
  const tb = await ev(`({ cells: document.querySelectorAll('.topbar .tb-cell').length, total: (document.querySelector('.tb-total')?.textContent || '').replace(/\\s+/g, ' ').trim(), circles: document.querySelectorAll('.tb-total .donut circle').length, seed: (document.querySelector('.tb-seed')?.textContent || '').replace(/\\s+/g, ' ').trim(), seedBar: !!document.querySelector('.tb-seed .share-bar i') })`)
  check('顶栏显示做种体积与累计流量圆环', tb.cells === 6 && tb.total.includes('累计流量') && tb.circles === 3 && tb.seed.includes('做种体积') && tb.seed.includes('做种') && tb.seedBar, JSON.stringify(tb))

  // 1a2 等一轮增量（mock 与真实 qBittorrent 5.x 一样只推变化字段），确认合并后数量与名称都没丢
  await s.sleep(2300)
  const inc = await ev(`(() => {
    const side = {}
    for (const el of document.querySelectorAll('.sidebar .nav-item')) { const m = /^(\\D+?)(\\d+)$/.exec(el.textContent.replace(/\\s+/g, ' ').trim()); if (m) side[m[1].trim()] = +m[2] }
    const names = [...document.querySelectorAll('.trow .nm-title')].map(x => x.textContent.trim())
    return { side, emptyNames: names.filter(n => !n).length }
  })()`)
  const groupSum = (inc.side['下载中'] || 0) + (inc.side['做种中'] || 0) + (inc.side['已暂停'] || 0) + (inc.side['错误'] || 0) + (inc.side['其他'] || 0)
  check('增量部分更新后分组数量与名称不丢', groupSum === inc.side['全部'] && inc.emptyNames === 0 && inc.side['做种中'] === 7 && inc.side['已完成'] === 8, JSON.stringify(inc))

  // 1b 快捷键与工具栏
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))`)
  await s.sleep(250)
  const focusOnSearch = await ev(`document.activeElement === document.querySelector('.search input')`)
  check('按 / 聚焦搜索框', focusOnSearch)
  await ev(`document.querySelector('.search input').blur()`)
  check('工具栏有刷新按钮', await ev(`!!document.querySelector('.refresh-btn')`))
  await ev(`document.querySelector('.refresh-btn').click()`)
  await s.sleep(200)

  // 1c 排序下拉
  await ev(`(() => { const sel = document.querySelector('.sort-select'); sel.value = 'size'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  await s.sleep(350)
  const sortFirst = await ev(`({ first: document.querySelector('.trow .nm-title')?.textContent, dir: document.querySelector('.sort-dir')?.textContent.trim() })`)
  check('工具栏按大小排序', (sortFirst.first || '').includes('2026 年度归档资料包') && (sortFirst.dir || '').includes('降序'), JSON.stringify(sortFirst))
  await ev(`(() => { const sel = document.querySelector('.sort-select'); sel.value = 'added_on'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  await s.sleep(350)

  // 1d 限速设置弹窗
  await ev(`document.querySelector('.gear-btn').click()`)
  await s.sleep(400)
  const sl1 = await ev(`({ modal: !!document.querySelector('.speed-modal'), ad: document.querySelector('#sl-ad')?.value, au: document.querySelector('#sl-au')?.value, nd: document.querySelector('#sl-nd')?.value, sw: !!document.querySelector('.speed-modal .switch') })`)
  check('限速设置弹窗显示当前限速值', sl1.modal && sl1.ad === '2048' && sl1.au === '512' && sl1.nd === '0' && sl1.sw, JSON.stringify(sl1))
  await ev(`(() => { const i = document.querySelector('#sl-ad'); i.value = '4096'; i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await s.sleep(200)
  await ev(`document.querySelector('.speed-modal .btn.primary').click()`)
  await s.sleep(1000)
  const prefsAfter = await (await fetch(BASE + 'api/v2/app/preferences')).json()
  const slClosed = await ev(`!document.querySelector('.speed-modal')`)
  check('保存备用下载限速生效', slClosed && prefsAfter.alt_dl_limit === 4194304, `alt_dl_limit=${prefsAfter.alt_dl_limit}`)
  await ev(`document.querySelector('.gear-btn').click()`)
  await s.sleep(400)
  await ev(`(() => { const i = document.querySelector('#sl-ad'); i.value = '2048'; i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await s.sleep(200)
  await ev(`document.querySelector('.speed-modal .btn.primary').click()`)
  await s.sleep(900)
  await ev(`document.querySelector('.refresh-btn').click()`)
  await s.sleep(1100)
  const altTxt = await ev(`document.querySelector('.tb-alt-limit')?.textContent.trim()`)
  check('顶栏显示备用限速值', (altTxt || '').includes('2 MB/s') && (altTxt || '').includes('512 KB/s'), altTxt)

  // 2 搜索
  await ev(`(() => { const i = document.querySelector('.search input'); i.value = 'Ubuntu'; i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await s.sleep(350)
  const sr = await ev(`({ n: document.querySelectorAll('.trow').length, names: [...document.querySelectorAll('.trow .nm-title')].map(e => e.textContent) })`)
  check('搜索过滤', sr.n === 2 && sr.names.every((n) => n.includes('Ubuntu')), JSON.stringify(sr))
  await ev(`(() => { const i = document.querySelector('.search input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await s.sleep(250)

  // 3 分类筛选
  await ev(`(() => { const b = [...document.querySelectorAll('.nav-item')].find(x => x.textContent.includes('系统镜像')); b.click(); return true })()`)
  await s.sleep(300)
  const cat = await ev(`({ title: document.querySelector('.lt-title')?.textContent.trim(), subs: [...document.querySelectorAll('.trow .nm-sub')].map(e => e.textContent) })`)
  check('分类筛选', cat.subs.length > 0 && cat.subs.every((x) => x.includes('系统镜像')), JSON.stringify({ title: cat.title, n: cat.subs.length }))
  await ev(`(() => { const b = [...document.querySelectorAll('.nav-item')].find(x => x.textContent.trim().startsWith('全部')); b.click(); return true })()`)
  await s.sleep(300)

  // 4 多选
  await ev(`document.querySelector('.trow .cbox').click()`)
  await s.sleep(200)
  let sel = await ev(`document.querySelector('.selbar .count')?.textContent || ''`)
  check('勾选进入多选', sel.includes('已选 1 项'), sel)
  await ev(`(() => { const b = [...document.querySelectorAll('.selbar .pill-btn')].find(x => x.textContent.trim() === '全选'); b.click(); return true })()`)
  await s.sleep(200)
  sel = await ev(`document.querySelector('.selbar .count')?.textContent || ''`)
  check('全选', /已选 (\d+) 项/.test(sel) && parseInt(sel.match(/\d+/)[0], 10) >= 10, sel)
  await ev(`(() => { const b = [...document.querySelectorAll('.selbar .pill-btn')].find(x => x.textContent.trim() === '取消选择'); b.click(); return true })()`)
  await s.sleep(200)
  check('取消选择', await ev(`!document.querySelector('.selbar')`))

  // 4b 键盘操作：行聚焦后 Enter 打开详情、Esc 关闭
  await ev(`(() => { const r = document.querySelector('.trow'); r.focus(); r.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true })()`)
  await s.sleep(700)
  const kbOpen = await ev(`({ detail: !!document.querySelector('.detail'), hash: location.hash })`)
  check('键盘 Enter 打开详情', kbOpen.detail && kbOpen.hash.startsWith('#/t/'), JSON.stringify(kbOpen))
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  await s.sleep(450)

  // 5 打开详情、切标签、Esc 关闭
  await ev(`document.querySelector('.trow .nm-title').click()`)
  await s.sleep(700)
  let det = await ev(`({ hash: location.hash, detail: !!document.querySelector('.detail'), title: document.querySelector('.d-title')?.textContent })`)
  check('点击行打开详情', det.detail && det.hash.startsWith('#/t/'), JSON.stringify(det))
  const extras = await ev(`({ copy: document.querySelectorAll('.copy-btn').length, magnet: [...document.querySelectorAll('.d-actions .pill-btn')].some(b => b.textContent.trim() === '复制磁力') })`)
  check('详情有复制磁力与 infohash 复制', extras.copy >= 1 && extras.magnet, JSON.stringify(extras))
  await ev(`(() => { const b = [...document.querySelectorAll('.d-tab')].find(x => x.textContent.includes('Tracker')); b.click(); return true })()`)
  await s.sleep(600)
  det = await ev(`({ hash: location.hash, trk: document.querySelectorAll('.trk').length, tab: document.querySelector('.d-tab.on')?.textContent.trim(), urlW: (() => { const u = document.querySelector('.trk-url'); return u ? Math.round(u.getBoundingClientRect().width) : 0 })() })`)
  check('切换 Tracker 标签', det.hash.endsWith('/trackers') && det.trk >= 1, JSON.stringify(det))
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  await s.sleep(400)
  det = await ev(`({ detail: !!document.querySelector('.detail'), hash: location.hash })`)
  check('Esc 关闭详情', !det.detail && det.hash === '', JSON.stringify(det))

  // 6 右键菜单 暂停 / 开始
  const firstName = await ev(`document.querySelector('.trow .nm-title').textContent`)
  const openMenu = async () =>
    ev(`(() => { const r = [...document.querySelectorAll('.trow')].find(x => x.querySelector('.nm-title')?.textContent === ${JSON.stringify(firstName)}); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 520, clientY: 260 })); return true })()`)
  const clickItem = async (label) =>
    ev(`(() => { const b = [...document.querySelectorAll('.menu button')].find(x => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true })()`)
  const rowText = async () =>
    ev(`(() => { const r = [...document.querySelectorAll('.trow')].find(x => x.querySelector('.nm-title')?.textContent === ${JSON.stringify(firstName)}); return r ? r.querySelector('.prog-text').textContent : '' })()`)

  await openMenu()
  await s.sleep(250)
  const menuItems = await ev(`[...document.querySelectorAll('.menu button')].map(b => b.textContent.trim())`)
  check('右键菜单出现', menuItems.length >= 5, JSON.stringify(menuItems))
  let clicked = await clickItem('暂停')
  await s.sleep(1400)
  let rt = await rowText()
  check('右键暂停任务', clicked && rt.includes('已暂停'), rt)
  await openMenu()
  await s.sleep(250)
  clicked = await clickItem('继续')
  await s.sleep(1400)
  rt = await rowText()
  check('右键继续任务', clicked && !rt.includes('已暂停'), rt)

  // 7 备用限速
  await ev(`(() => { const b = [...document.querySelectorAll('.topbar .pill-btn')].find(x => x.textContent.includes('备用限速')); b.click(); return true })()`)
  await s.sleep(1500)
  let alt = await ev(`[...document.querySelectorAll('.topbar .pill-btn')].find(x => x.textContent.includes('备用限速')).textContent.trim()`)
  check('切换备用限速', alt.includes('已开'), alt)
  await ev(`(() => { const b = [...document.querySelectorAll('.topbar .pill-btn')].find(x => x.textContent.includes('备用限速')); b.click(); return true })()`)
  await s.sleep(1200)

  // 8 添加种子
  await ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('添加种子')); b.click(); return true })()`)
  await s.sleep(450)
  const ADD_NAME = '测试添加任务-UI检查'
  await ev(`(() => { const ta = document.querySelector('#add-urls'); ta.value = 'magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=' + encodeURIComponent('${ADD_NAME}'); ta.dispatchEvent(new Event('input', { bubbles: true })); const cat = document.querySelector('#add-cat'); cat.value = '文档'; cat.dispatchEvent(new Event('change', { bubbles: true })); const sp = document.querySelector('#add-path'); sp.value = '/data/custom'; sp.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await s.sleep(350)
  await s.shot('.shots/d-add.png')
  await ev(`document.querySelector('.modal .btn.primary').click()`)
  await s.sleep(1600)
  const added = await ev(`({ modal: !!document.querySelector('.modal'), toast: [...document.querySelectorAll('.toast')].map(x => x.textContent).join(' | '), names: [...document.querySelectorAll('.trow .nm-title')].map(e => e.textContent) })`)
  check('添加种子成功', !added.modal && added.names.includes(ADD_NAME), JSON.stringify({ toast: added.toast, found: added.names.includes(ADD_NAME) }))
  const mdAdd = await (await fetch(BASE + 'api/v2/sync/maindata?rid=0')).json()
  const addedT = Object.values(mdAdd.torrents).find((t) => t.name === ADD_NAME)
  check('添加种子支持自定义保存路径', !!addedT && addedT.save_path === '/data/custom', addedT ? addedT.save_path : 'not found')

  // 9 多选删除 + 确认
  await ev(`(() => { const r = [...document.querySelectorAll('.trow')].find(x => x.querySelector('.nm-title')?.textContent === ${JSON.stringify(ADD_NAME)}); r.querySelector('.cbox').click(); return true })()`)
  await s.sleep(300)
  await ev(`(() => { const b = [...document.querySelectorAll('.selbar .pill-btn')].find(x => x.textContent.trim() === '删除'); b.click(); return true })()`)
  await s.sleep(400)
  const conf = await ev(`({ dialog: !!document.querySelector('[role=alertdialog]'), text: document.querySelector('[role=alertdialog]')?.textContent.replace(/\\s+/g, ' ').slice(0, 48) })`)
  check('删除确认弹窗', conf.dialog, JSON.stringify(conf))
  await s.shot('.shots/d-confirm.png')
  await ev(`document.querySelector('[role=alertdialog] .btn.danger').click()`)
  await s.sleep(1500)
  const gone = await ev(`!([...document.querySelectorAll('.trow .nm-title')].some(e => e.textContent === ${JSON.stringify(ADD_NAME)}))`)
  check('删除后从列表消失', gone)

  // 10 文件优先级
  await s.goto(BASE + '#/t/' + HASH + '/files', 2800)
  const nFiles = await ev(`document.querySelectorAll('.f-row').length`)
  const prioBefore = await (await fetch(BASE + 'api/v2/torrents/files?hash=' + HASH)).json()
  await ev(`(() => { const sel = document.querySelector('.f-row select'); sel.value = '0'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  await s.sleep(800)
  const prioAfter = await (await fetch(BASE + 'api/v2/torrents/files?hash=' + HASH)).json()
  check('文件优先级修改生效', nFiles >= 2 && prioBefore[0].priority !== 0 && prioAfter[0].priority === 0, JSON.stringify({ before: prioBefore[0].priority, after: prioAfter[0].priority }))
  await ev(`(() => { const sel = document.querySelector('.f-row select'); sel.value = '1'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  await s.sleep(500)

  await s.goto(BASE + '#/t/' + HASH + '/trackers', 2600)
  await s.shot('.shots/d-trackers.png')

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

import { launch } from './cdp.mjs'

// 只读验证：preview 服务(4173) 把 /api 代理到本机真实 qBittorrent(8080)。
// 只做 GET 与界面查看，不点任何写操作。
const BASE = 'http://127.0.0.1:4173/'
const s = await launch({ width: 1440, height: 900, port: 9337 })
const results = []
function check(name, cond, detail = '') {
  results.push([cond ? 'PASS' : 'FAIL', name])
  console.log(cond ? 'PASS' : 'FAIL', name, detail || '')
}
const ev = (x) => s.evaluate(x)
try {
  await s.goto(BASE, 4200)
  const info = await ev(`({
    rows: document.querySelectorAll('.trow').length,
    title: document.querySelector('.lt-title')?.textContent.replace(/\\s+/g, ' ').trim(),
    ver: document.querySelector('.ver')?.textContent,
    first: document.querySelector('.trow .nm-title')?.textContent,
    firstSub: document.querySelector('.trow .nm-sub')?.textContent,
    nav: [...document.querySelectorAll('.sidebar .nav-item')].slice(0, 6).map(x => x.textContent.replace(/\\s+/g, ' ').trim()),
    errEmpty: !!document.querySelector('.empty'),
  })`)
  console.log(JSON.stringify(info, null, 1))
  await s.shot('.shots/real-desktop.png')
  check('真实数据渲染出列表', info.rows > 3, `rows=${info.rows}`)
  check('版本信息正确', (info.ver || '').includes('v5.1.2') && (info.ver || '').includes('2.11.4'), info.ver)

  // 点第一行打开详情（只触发 GET）
  await ev(`document.querySelector('.trow .nm-title').click()`)
  await s.sleep(1500)
  const ov = await ev(`({
    hash: location.hash,
    title: document.querySelector('.d-title')?.textContent,
    tabs: [...document.querySelectorAll('.d-tab')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()),
    kv: [...document.querySelectorAll('.kv-row')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()).slice(0, 26),
    hasNaN: document.querySelector('.d-body')?.textContent.includes('NaN') || document.querySelector('.d-body')?.textContent.includes('undefined'),
  })`)
  console.log('hash:', ov.hash)
  console.log('tabs:', JSON.stringify(ov.tabs))
  console.log('kv:', JSON.stringify(ov.kv))
  await s.shot('.shots/real-overview.png')
  check('详情概览打开', ov.hash.startsWith('#/t/') && !!ov.title, ov.title)
  check('概览无 NaN/undefined', !ov.hasNaN)

  // Tracker 页（只读 GET）
  await ev(`(() => { const b = [...document.querySelectorAll('.d-tab')].find(x => x.textContent.includes('Tracker')); b.click(); return true })()`)
  await s.sleep(900)
  const trk = await ev(`({
    tab: document.querySelector('.d-tab.on')?.textContent.replace(/\\s+/g, ' ').trim(),
    rows: [...document.querySelectorAll('.trk')].map(x => x.querySelector('.trk-url')?.textContent.trim()),
    body: document.querySelector('.d-body')?.textContent.includes('undefined'),
  })`)
  console.log('trackers:', JSON.stringify(trk))
  await s.shot('.shots/real-trackers.png')
  check('Tracker 页过滤伪条目', trk.rows.length >= 1 && trk.rows.every((u) => !u.startsWith('**')), JSON.stringify(trk.rows))

  // 文件页
  await ev(`(() => { const b = [...document.querySelectorAll('.d-tab')].find(x => x.textContent.includes('文件')); b.click(); return true })()`)
  await s.sleep(700)
  await s.shot('.shots/real-files.png')
  // 分片页
  await ev(`(() => { const b = [...document.querySelectorAll('.d-tab')].find(x => x.textContent.includes('分片')); b.click(); return true })()`)
  await s.sleep(900)
  const pieces = await ev(`({ rects: document.querySelectorAll('.piece-strip rect').length, legend: document.querySelector('.legend')?.textContent.replace(/\\s+/g, ' ').trim() })`)
  console.log('pieces:', JSON.stringify(pieces))
  await s.shot('.shots/real-pieces.png')
  check('分片色带渲染', pieces.rects > 0 && /已下载 \d+ \/ \d+ 片/.test(pieces.legend || ''), pieces.legend)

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

import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2 })
const results = []
function check(name, cond, detail = '') {
  results.push([cond ? 'PASS' : 'FAIL', name])
  console.log(cond ? 'PASS' : 'FAIL', name, detail || '')
}
const ev = (x) => s.evaluate(x)
const sleep = (ms) => s.sleep(ms)

try {
  await s.goto(BASE, 3800)

  const init = await ev(`({ cards: document.querySelectorAll('.mcard').length, chips: [...document.querySelectorAll('.chips .chip')].map(c => c.textContent.replace(/\\s+/g, ' ').trim()) })`)
  check('手机端渲染卡片流', init.cards > 3, JSON.stringify(init))

  const mt = await ev(`({ text: (document.querySelector('.m-totals')?.textContent || '').replace(/\\s+/g, ' ').trim(), donut: document.querySelectorAll('.m-totals .m-donut circle').length })`)
  check('手机顶栏显示累计上下行、做种体积与圆环', (mt.text.match(/累计/g) || []).length === 2 && mt.text.includes('做种') && mt.donut === 4, JSON.stringify(mt))

  // 备用限速胶囊：手机上点开是设置面板（开关 + 四项限速值）
  await ev(`document.querySelector('.m-top .pill-btn').click()`)
  await sleep(450)
  const sp = await ev(`({ modal: !!document.querySelector('.speed-modal'), sw: !!document.querySelector('.switch'), inputs: document.querySelectorAll('.speed-modal .unit-inp input').length })`)
  check('手机端备用限速打开设置面板', sp.modal && sp.sw && sp.inputs === 4, JSON.stringify(sp))
  await s.shot('.shots/m-speed.png')
  await ev(`(() => { const b = document.querySelector('.speed-modal .btn.ghost'); b.click(); return true })()`)
  await sleep(300)
  check('关闭限速面板', await ev(`!document.querySelector('.speed-modal')`))

  // 点卡片打开详情
  await ev(`document.querySelectorAll('.mcard')[0].click()`)
  await sleep(900)
  let d = await ev(`({ hash: location.hash, full: !!document.querySelector('.detail.full'), title: document.querySelector('.d-title')?.textContent })`)
  check('点卡片打开全屏详情', d.full && d.hash.startsWith('#/t/'), JSON.stringify(d))
  await ev(`(() => { const b = [...document.querySelectorAll('.d-tab')].find(x => x.textContent.includes('用户')); b.click(); return true })()`)
  await sleep(2200)
  d = await ev(`({ peers: document.querySelectorAll('.p-row').length, tab: document.querySelector('.d-tab.on')?.textContent.trim(), hash: location.hash })`)
  check('详情切到用户页并有数据', d.peers > 0 && d.hash.endsWith('/peers'), JSON.stringify(d))
  await s.shot('.shots/m-peers.png')
  await ev(`document.querySelector('.d-back').click()`)
  await sleep(500)
  check('返回关闭详情', await ev(`!document.querySelector('.detail') && location.hash === ''`))

  // 长按进入多选
  await ev(`(() => { const c = document.querySelectorAll('.mcard')[1]; c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 120, clientY: 320, pointerType: 'touch' })); return true })()`)
  await sleep(650)
  await ev(`(() => { const c = document.querySelectorAll('.mcard')[1]; c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 120, clientY: 320, pointerType: 'touch' })); c.click(); return true })()`)
  await sleep(300)
  let selTxt = await ev(`document.querySelector('.sel-count')?.textContent || ''`)
  check('长按进入多选', selTxt.includes('已选 1 项'), selTxt)
  await ev(`document.querySelectorAll('.mcard')[2].click()`)
  await sleep(250)
  selTxt = await ev(`document.querySelector('.sel-count')?.textContent || ''`)
  check('多选模式点卡片累加', selTxt.includes('已选 2 项'), selTxt)
  await ev(`(() => { const b = [...document.querySelectorAll('.m-bottom .pill-btn')].find(x => x.textContent.trim() === '暂停'); b.click(); return true })()`)
  await sleep(1400)
  const toast = await ev(`[...document.querySelectorAll('.toast')].map(x => x.textContent).join(' | ')`)
  check('底栏批量暂停', toast.includes('已暂停 2 项'), toast)
  await ev(`document.querySelector('.m-bottom [aria-label="取消选择"]').click()`)
  await sleep(300)
  check('取消选择后恢复加号', await ev(`!!document.querySelector('.m-bottom .fab')`))

  // 分组胶囊
  await ev(`(() => { const b = [...document.querySelectorAll('.chips .chip')].find(x => x.textContent.trim().startsWith('做种')); b.click(); return true })()`)
  await sleep(400)
  const seed = await ev(`({ cards: document.querySelectorAll('.mcard').length, notes: [...document.querySelectorAll('.mc-note')].map(x => x.textContent), ratio: [...document.querySelectorAll('.mcard .mc-ratio')].map(x => x.textContent.trim()) })`)
  check('胶囊筛选做种', seed.cards > 0 && seed.notes.every((n) => n.includes('做种') || n.includes('已完成') || n === '做种中'), JSON.stringify(seed).slice(0, 140))
  check('做种卡片显示分享率', seed.ratio.length === seed.cards && seed.ratio.every((r) => r.startsWith('比例 ')), seed.ratio[0] || '')
  await ev(`(() => { const b = [...document.querySelectorAll('.chips .chip')].find(x => x.textContent.trim().startsWith('全部')); b.click(); return true })()`)
  await sleep(300)

  // 筛选与排序面板
  await ev(`(() => { const b = [...document.querySelectorAll('.btab')].find(x => x.textContent.includes('筛选')); b.click(); return true })()`)
  await sleep(400)
  const sheet = await ev(`({ modal: !!document.querySelector('.modal'), sort: !!document.querySelector('#m-sort') })`)
  check('打开筛选与排序面板', sheet.modal && sheet.sort, JSON.stringify(sheet))
  await s.shot('.shots/m-filters.png')
  await ev(`(() => { const sel = document.querySelector('#m-sort'); sel.value = 'dlspeed'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
  await sleep(200)
  await ev(`(() => { const b = [...document.querySelectorAll('.modal .btn')].find(x => x.textContent.trim() === '完成'); b.click(); return true })()`)
  await sleep(300)
  const sortedFirst = await ev(`({ modal: !!document.querySelector('.modal'), first: document.querySelector('.mcard .mc-name')?.textContent })`)
  check('按速率排序生效', !sortedFirst.modal && !!sortedFirst.first, JSON.stringify(sortedFirst))

  // 搜索
  await ev(`document.querySelector('.m-top .icon-btn').click()`)
  await sleep(300)
  await ev(`(() => { const i = document.querySelector('.m-search input'); i.value = 'Debian'; i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await sleep(400)
  const sr = await ev(`({ n: document.querySelectorAll('.mcard').length, name: document.querySelector('.mcard .mc-name')?.textContent })`)
  check('手机端搜索', sr.n === 1 && (sr.name || '').includes('Debian'), JSON.stringify(sr))
  // 关闭搜索框后，隐藏的搜索词应被清掉，列表恢复完整
  await ev(`document.querySelector('.m-top .icon-btn').click()`)
  await sleep(400)
  const afterClose = await ev(`({ search: !!document.querySelector('.m-search'), cards: document.querySelectorAll('.mcard').length })`)
  check('关闭搜索清空关键词并恢复列表', !afterClose.search && afterClose.cards > 5, JSON.stringify(afterClose))

  // 加号打开添加面板
  await ev(`document.querySelector('.fab').click()`)
  await sleep(400)
  check('加号打开添加面板', await ev(`!!document.querySelector('.modal')`))
  await ev(`(() => { const b = [...document.querySelectorAll('.modal .btn')].find(x => x.textContent.trim() === '取消'); b.click(); return true })()`)
  await sleep(300)
  check('取消关闭添加面板', await ev(`!document.querySelector('.modal')`))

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

// 对真实 qBittorrent（本机 8080，已关闭本机免认证限制时可用）做只读校验：
// 将页面上的分组数量与 API 原始数据逐项比对，并检查顶栏限速值等。不点击任何写操作。
import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const GROUP = {
  error: 'error', missingFiles: 'error',
  uploading: 'seeding', forcedUP: 'seeding', stalledUP: 'seeding', queuedUP: 'seeding', checkingUP: 'seeding',
  stoppedUP: 'stopped', stoppedDL: 'stopped', pausedUP: 'stopped', pausedDL: 'stopped',
  downloading: 'downloading', forcedDL: 'downloading', metaDL: 'downloading', forcedMetaDL: 'downloading',
  stalledDL: 'downloading', queuedDL: 'downloading', checkingDL: 'downloading', checkingResumeData: 'downloading',
  allocating: 'downloading', moving: 'downloading',
}

const results = []
function check(name, cond, detail = '') {
  results.push([cond ? 'PASS' : 'FAIL', name])
  console.log(cond ? 'PASS' : 'FAIL', name, detail || '')
}
const fmtRate = (n) => {
  if (!n || n <= 0) return '不限'
  const u = ['B/s', 'KB/s', 'MB/s', 'GB/s']
  let i = 0
  let v = n
  while (v >= 1024 && i < 3) { v /= 1024; i++ }
  const s = (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
  return `${s} ${u[i]}`
}

const d = await (await fetch(BASE + 'api/v2/sync/maindata?rid=0')).json()
const pref = await (await fetch(BASE + 'api/v2/app/preferences')).json()
const exp = { all: 0, downloading: 0, seeding: 0, stopped: 0, error: 0, other: 0, completed: 0 }
for (const t of Object.values(d.torrents)) {
  exp.all++
  const g = GROUP[t.state] || 'other'
  exp[g]++
  if ((t.progress || 0) >= 1) exp.completed++
}
const catCounts = {}
for (const t of Object.values(d.torrents)) if (t.category) catCounts[t.category] = (catCounts[t.category] || 0) + 1
const altDl = fmtRate(pref.alt_dl_limit)
const altUp = fmtRate(pref.alt_up_limit)
console.log('API 期望:', JSON.stringify(exp), '| 备用限速:', altDl, altUp)

const s = await launch({ width: 1440, height: 900, port: 9351 })
try {
  await s.goto(BASE, 4800)
  const info = await s.evaluate(`({
    login: !!document.querySelector('.login-card'),
    shell: !!document.querySelector('.shell'),
    sidebar: [...document.querySelectorAll('.sidebar .nav-item')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()),
    catTitles: [...document.querySelectorAll('.sidebar .nav-title')].map(x => x.textContent.trim()),
    seedCell: (document.querySelector('.tb-seed')?.textContent || '').replace(/\\s+/g, ' ').trim(),
    totalCell: (document.querySelector('.tb-total')?.textContent || '').replace(/\\s+/g, ' ').trim(),
    altLine: (document.querySelector('.tb-alt-limit')?.textContent || '').trim(),
    gear: !!document.querySelector('.gear-btn'),
    sort: !!document.querySelector('.sort-select'),
    title: (document.querySelector('.lt-title')?.textContent || '').replace(/\\s+/g, ' ').trim(),
    rows: document.querySelectorAll('.trow').length,
    ver: document.querySelector('.ver')?.textContent,
  })`)
  console.log(JSON.stringify(info, null, 1))
  await s.shot('.shots/real-final.png')

  check('真实实例直接进入控制台', info.shell && !info.login)
  const side = {}
  for (const item of info.sidebar) {
    const m = /^(\D+?)(\d+)$/.exec(item)
    if (m) side[m[1].trim()] = parseInt(m[2], 10)
  }
  const map = { 全部: 'all', 下载中: 'downloading', 做种中: 'seeding', 已完成: 'completed', 已暂停: 'stopped', 错误: 'error', 其他: 'other' }
  for (const [label, key] of Object.entries(map)) {
    if (key === 'other' && exp.other === 0) {
      check('无“其他”未识别分组', !(label in side), JSON.stringify(side))
      continue
    }
    check(`侧栏「${label}」与 API 一致 (${exp[key]})`, side[label] === exp[key], `页面=${side[label]}`)
  }
  const KNOWN_EXTRA = new Set(['丢失文件', '停滞', '上传已暂停', '下载已暂停', '活动中', '静止', '校验中', '移动中', '排队中', '获取元数据'])
  const unknownKeys = Object.keys(side).filter((k) => !(k in map) && !KNOWN_EXTRA.has(k))
  check('侧栏没有多余的分组项', unknownKeys.length === 0, JSON.stringify(unknownKeys))
  const zeroCats = Object.entries(catCounts).filter(([, n]) => n === 0).map(([k]) => k)
  const emptyCatShown = info.catTitles.includes('分类') && [...info.sidebar].length > Object.keys(map).length
  check('空分类不显示', zeroCats.length === 0 || !emptyCatShown, `空分类=${JSON.stringify(zeroCats)} 侧栏项=${JSON.stringify(info.sidebar)}`)
  check('做种体积数量与 API 一致', info.seedCell.includes(`${exp.seeding} 个做种`), info.seedCell)
  check('顶栏显示真实备用限速值', info.altLine.includes(altDl) && info.altLine.includes(altUp), info.altLine)
  check('顶栏有累计流量与齿轮按钮、工具栏有排序', info.totalCell.includes('累计流量') && info.gear && info.sort, info.totalCell)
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

import { launch } from './cdp.mjs'
const BASE = 'http://127.0.0.1:8080/'
for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(BASE + 'api/v2/sync/maindata?rid=0')
    if (r.ok) break
  } catch {}
  await new Promise((r) => setTimeout(r, 300))
}
{
  const s = await launch({ width: 1440, height: 900, port: 9368 })
  try {
    await s.goto(BASE, 14000)
    await s.shot('.shots/print-desktop.png')
    console.log('desktop errors:', s.errors)
    await s.evaluate(`[...document.querySelectorAll('.side-foot .pill-btn')].find(x => x.textContent.trim() === '选项').click()`)
    await s.sleep(700)
    await s.shot('.shots/print-options.png')
    await s.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
    await s.sleep(350)
    const md = await (await fetch(BASE + 'api/v2/sync/maindata?rid=0')).json()
    const h = Object.keys(md.torrents).find((k) => md.torrents[k].name.startsWith('Fedora'))
    await s.goto(`${BASE}#/t/${h}/trackers`, 2400)
    await s.shot('.shots/print-detail.png')
  } finally {
    await s.close()
  }
}
{
  const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2, port: 9369 })
  try {
    await s.goto(BASE, 12000)
    await s.shot('.shots/print-mobile.png')
    const info = await s.evaluate(`({ overflow: document.documentElement.scrollWidth > innerWidth })`)
    console.log('mobile:', JSON.stringify(info), 'errors:', s.errors)
  } finally {
    await s.close()
  }
}
// 登录页：退出后截图（mock 不校验登录，退出后仍是登录界面）
{
  const s = await launch({ width: 1440, height: 900, port: 9370 })
  try {
    await s.goto(BASE, 2200)
    await s.evaluate(`document.querySelector('.logout-btn').click()`)
    await s.sleep(600)
    await s.shot('.shots/print-login.png')
    console.log('login shot, errors:', s.errors)
  } finally {
    await s.close()
  }
}

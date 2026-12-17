import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
for (let i = 0; i < 50; i++) {
  try {
    const r = await fetch(BASE + 'api/v2/sync/maindata?rid=0')
    if (r.ok) break
  } catch {}
  await new Promise((r) => setTimeout(r, 300))
}

// 桌面主界面 + 限速设置弹窗
{
  const s = await launch({ width: 1440, height: 900, port: 9348 })
  try {
    await s.goto(BASE, 15000)
    await s.shot('.shots/final-desktop.png')
    await s.evaluate(`document.querySelector('.gear-btn').click()`)
    await s.sleep(600)
    await s.shot('.shots/d-speed.png')
    console.log('desktop errors:', s.errors)
  } finally {
    await s.close()
  }
}

// 1024 窄桌面
{
  const s = await launch({ width: 1024, height: 768, port: 9349 })
  try {
    await s.goto(BASE, 4000)
    await s.shot('.shots/final-desktop-1024.png')
    const info = await s.evaluate(`({ overflow: document.documentElement.scrollWidth > innerWidth, topbarH: Math.round(document.querySelector('.topbar').getBoundingClientRect().height), toolbarOverflow: (() => { const t = document.querySelector('.list-toolbar'); return t ? t.scrollWidth > t.clientWidth : false })() })`)
    console.log('1024:', JSON.stringify(info), 'errors:', s.errors)
  } finally {
    await s.close()
  }
}

// 手机主界面 + 限速面板
{
  const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2, port: 9350 })
  try {
    await s.goto(BASE, 13000)
    await s.shot('.shots/final-mobile.png')
    await s.evaluate(`document.querySelector('.m-top .pill-btn').click()`)
    await s.sleep(500)
    await s.shot('.shots/m-speed.png')
    const info = await s.evaluate(`({ overflow: document.documentElement.scrollWidth > innerWidth, modalH: Math.round(document.querySelector('.speed-modal').getBoundingClientRect().height) })`)
    console.log('mobile:', JSON.stringify(info), 'errors:', s.errors)
  } finally {
    await s.close()
  }
}

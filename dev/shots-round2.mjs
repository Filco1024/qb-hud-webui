import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const HASH = 'b6c02e74cc01af8eab4abce8103dcc8c95d44a36'

// 等待 mock 就绪
for (let i = 0; i < 50; i++) {
  try {
    const r = await fetch(BASE + 'api/v2/sync/maindata?rid=0')
    if (r.ok) break
  } catch {}
  await new Promise((r) => setTimeout(r, 300))
}

{
  const s = await launch({ width: 1440, height: 900, port: 9341 })
  try {
    await s.goto(BASE, 16000)
    await s.shot('.shots/final-desktop.png')
    console.log('desktop errors:', s.errors)
  } finally {
    await s.close()
  }
}

{
  const s = await launch({ width: 1024, height: 768, port: 9342 })
  try {
    await s.goto(BASE, 4000)
    await s.shot('.shots/final-desktop-1024.png')
    const info = await s.evaluate(`({ overflow: document.documentElement.scrollWidth > innerWidth, topbarH: Math.round(document.querySelector('.topbar').getBoundingClientRect().height) })`)
    console.log('1024:', JSON.stringify(info), 'errors:', s.errors)
  } finally {
    await s.close()
  }
}

{
  const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2, port: 9343 })
  try {
    await s.goto(BASE, 14000)
    await s.shot('.shots/final-mobile.png')
    const info = await s.evaluate(`({ overflow: document.documentElement.scrollWidth > innerWidth, topH: Math.round(document.querySelector('.m-top').getBoundingClientRect().height) })`)
    console.log('mobile:', JSON.stringify(info), 'errors:', s.errors)
  } finally {
    await s.close()
  }
}

{
  const s = await launch({ width: 1440, height: 900, port: 9344 })
  try {
    await s.goto(`${BASE}#/t/${HASH}/peers`, 4200)
    await s.shot('.shots/final-detail-peers.png')
    await s.goto(`${BASE}#/t/${HASH}/overview`, 2600)
    await s.shot('.shots/final-detail-overview.png')
  } finally {
    await s.close()
  }
}

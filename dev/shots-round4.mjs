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
  const s = await launch({ width: 1440, height: 900, port: 9366 })
  try {
    await s.goto(BASE, 15000)
    await s.shot('.shots/final-desktop.png')
    const w = await s.evaluate(`({ warn: document.querySelector('.tb-warn')?.textContent.replace(/\\s+/g,' ').trim(), color: document.querySelector('.donut circle:nth-of-type(2)')?.getAttribute('stroke'), pct: document.querySelector('.donut-txt')?.textContent })`)
    console.log('warning:', JSON.stringify(w), 'errors:', s.errors)
    await s.evaluate(`[...document.querySelectorAll('.side-foot .pill-btn')].find(x => x.textContent.trim() === '选项').click()`)
    await s.sleep(700)
    await s.shot('.shots/final-options.png')
    await s.evaluate(`[...document.querySelectorAll('.opt-tabs .d-tab')].find(x => x.textContent.trim() === 'BitTorrent').click()`)
    await s.sleep(350)
    await s.shot('.shots/final-options-bt.png')
  } finally {
    await s.close()
  }
}
{
  const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2, port: 9367 })
  try {
    await s.goto(BASE, 13000)
    await s.shot('.shots/final-mobile.png')
    const w = await s.evaluate(`document.querySelector('.m-warn')?.textContent.replace(/\\s+/g,' ').trim()`)
    console.log('mobile warn:', w, 'errors:', s.errors)
  } finally {
    await s.close()
  }
}

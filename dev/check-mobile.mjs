import { launch } from './cdp.mjs'

const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2 })
try {
  await s.goto('http://127.0.0.1:8080/', 5000)
  await s.shot('.shots/mobile.png')
  const info = await s.evaluate(`({
    mq: matchMedia('(max-width: 860px)').matches,
    cards: document.querySelectorAll('.mcard').length,
    firstCard: (() => { const c = document.querySelector('.mcard'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } })(),
    bottom: (() => { const b = document.querySelector('.m-bottom'); if (!b) return null; const r = b.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) } })(),
    rootClass: document.querySelector('.app-root')?.className,
    bodyW: document.body.scrollWidth, vw: innerWidth, vh: innerHeight,
    listScroll: (() => { const l = document.querySelector('.m-list'); return l ? { ch: l.clientHeight, sh: l.scrollHeight } : null })(),
  })`)
  console.log(JSON.stringify(info, null, 1))
  console.log('errors:', s.errors)
} finally {
  await s.close()
}

import { launch } from './cdp.mjs'

const s = await launch({ width: 1440, height: 900 })
try {
  await s.goto('http://127.0.0.1:8080/', 5200)
  await s.shot('.shots/desktop.png')
  const info = await s.evaluate(`(() => {
    const el = document.elementFromPoint(1435, 500)
    const sc = document.querySelector('.list-scroll')
    const r = sc ? sc.getBoundingClientRect() : null
    return {
      atRight: el ? el.tagName + '.' + el.className : null,
      scroll: sc ? { left: Math.round(r.left), right: Math.round(r.right), cw: sc.clientWidth, ow: sc.offsetWidth, sh: sc.scrollHeight, ch: sc.clientHeight } : null,
      rows: document.querySelectorAll('.trow').length,
      cols: getComputedStyle(document.querySelector('.trow')).gridTemplateColumns,
      vw: innerWidth, vh: innerHeight,
    }
  })()`)
  console.log(JSON.stringify(info, null, 1))
  console.log('errors:', s.errors)
} finally {
  await s.close()
}

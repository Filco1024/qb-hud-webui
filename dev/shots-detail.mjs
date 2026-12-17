import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const HASH = 'b6c02e74cc01af8eab4abce8103dcc8c95d44a36'
const s = await launch({ width: 1440, height: 900 })
try {
  for (const tab of ['overview', 'peers', 'trackers', 'files', 'pieces']) {
    await s.goto(`${BASE}#/t/${HASH}/${tab}`, 3200)
    await s.shot(`.shots/d-${tab}.png`)
    const info = await s.evaluate(`({
      tab: document.querySelector('.d-tab.on')?.textContent.trim(),
      panel: !!document.querySelector('.detail'),
      peers: document.querySelectorAll('.p-row').length,
      trackers: document.querySelectorAll('.trk').length,
      files: document.querySelectorAll('.f-row').length,
      pieces: document.querySelectorAll('.piece-strip rect').length,
      bodyH: (() => { const b = document.querySelector('.d-body'); return b ? { ch: b.clientHeight, sh: b.scrollHeight } : null })(),
    })`)
    console.log(tab, JSON.stringify(info))
  }
  console.log('errors:', s.errors)
} finally {
  await s.close()
}

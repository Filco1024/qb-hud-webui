import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const HASH = 'b6c02e74cc01af8eab4abce8103dcc8c95d44a36'
const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2 })
try {
  const cases = [
    ['m-overview', `#/t/${HASH}/overview`, 3200],
    ['m-peers', `#/t/${HASH}/peers`, 3000],
    ['m-trackers', `#/t/${HASH}/trackers`, 3000],
    ['m-pieces', `#/t/${HASH}/pieces`, 3000],
    ['m-add', '#/add', 1200],
  ]
  for (const [name, hash, wait] of cases) {
    await s.goto(BASE + hash, wait)
    await s.shot(`.shots/${name}.png`)
    const info = await s.evaluate(`({
      detail: !!document.querySelector('.detail.full'),
      addModal: !!document.querySelector('.modal'),
      overflowX: document.documentElement.scrollWidth > innerWidth,
      bodyW: document.querySelector('.d-body') ? document.querySelector('.d-body').scrollWidth + '/' + document.querySelector('.d-body').clientWidth : null,
    })`)
    console.log(name, JSON.stringify(info))
  }
  console.log('errors:', s.errors)
} finally {
  await s.close()
}

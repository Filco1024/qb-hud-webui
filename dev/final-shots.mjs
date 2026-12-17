import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8080/'
const HASH = 'b6c02e74cc01af8eab4abce8103dcc8c95d44a36'

// 桌面主界面：等历史采样攒够 16 秒以上，波形更真实
{
  const s = await launch({ width: 1440, height: 900, port: 9333 })
  try {
    await s.goto(BASE, 17000)
    await s.shot('.shots/final-desktop.png')
    console.log('desktop errors:', s.errors)
  } finally {
    await s.close()
  }
}

// 桌面详情：用户页（先打开面板再等 6 秒，让 peer 速度稳定下来）
{
  const s = await launch({ width: 1440, height: 900, port: 9334 })
  try {
    await s.goto(`${BASE}#/t/${HASH}/peers`, 4000)
    await s.shot('.shots/final-detail-peers.png')
    await s.goto(`${BASE}#/t/${HASH}/overview`, 2500)
    await s.shot('.shots/final-detail-overview.png')
    console.log('detail errors:', s.errors)
  } finally {
    await s.close()
  }
}

// 手机主界面
{
  const s = await launch({ width: 390, height: 844, mobile: true, dsf: 2, port: 9335 })
  try {
    await s.goto(BASE, 16000)
    await s.shot('.shots/final-mobile.png')
    console.log('mobile errors:', s.errors)
  } finally {
    await s.close()
  }
}

// 低功耗模式（prefers-reduced-motion）：退化为不透明面板
{
  const s = await launch({ width: 1440, height: 900, port: 9336 })
  try {
    await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await s.goto(BASE, 3500)
    const cls = await s.evaluate(`document.querySelector('.app-root')?.className`)
    await s.shot('.shots/final-desktop-lite.png')
    console.log('lite class:', cls)
  } finally {
    await s.close()
  }
}

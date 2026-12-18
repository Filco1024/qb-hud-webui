// 开发用：通过 Chrome DevTools Protocol 驱动无头 Edge，做页面检查、交互与截图。
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const EDGE = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function launch({ width = 1440, height = 900, mobile = false, dsf = 1, port = 9333 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'qbui-edge-'))
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ]
  const proc = spawn(EDGE, args, { stdio: 'ignore' })
  let version = null
  for (let i = 0; i < 60; i++) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
      break
    } catch {
      await sleep(200)
    }
  }
  if (!version) throw new Error('Edge 调试端口未就绪')
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = rej
  })
  let seq = 0
  const pending = new Map()
  const listeners = new Map()
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) rej(new Error(JSON.stringify(m.error)))
      else res(m.result)
    } else if (m.method && listeners.has(m.method)) {
      listeners.get(m.method).slice().forEach((fn) => fn(m.params))
    }
  }
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq
      pending.set(id, { res, rej })
      ws.send(JSON.stringify({ id, method, params }))
    })
  const once = (method) =>
    new Promise((res) => {
      const fn = (p) => {
        listeners.set(method, (listeners.get(method) || []).filter((x) => x !== fn))
        res(p)
      }
      listeners.set(method, [...(listeners.get(method) || []), fn])
    })

  const errors = []
  listeners.set('Runtime.exceptionThrown', [
    (p) => errors.push('EXC: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '')),
  ])
  listeners.set('Runtime.consoleAPICalled', [
    (p) => {
      if (p.type === 'error' || p.type === 'warning') {
        errors.push(p.type.toUpperCase() + ': ' + (p.args || []).map((a) => a.value ?? a.description ?? '').join(' '))
      }
    },
  ])
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dsf, mobile })
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  return {
    errors,
    send,
    on(method, fn) {
      listeners.set(method, [...(listeners.get(method) || []), fn])
    },
    async goto(url, waitMs = 2600) {
      const loaded = once('Page.loadEventFired')
      await send('Page.navigate', { url })
      await Promise.race([loaded, sleep(7000)])
      await sleep(waitMs)
    },
    async evaluate(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval error')
      return r.result?.value
    },
    async shot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
    },
    async mouse(x, y, click = true) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
      if (!click) return
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
    },
    sleep,
    async close() {
      try {
        ws.close()
      } catch {}
      try {
        proc.kill()
      } catch {}
      // 清理本次无头浏览器的临时 profile，避免 %TEMP%\qbui-edge-* 越积越多
      await sleep(300)
      for (let i = 0; i < 6; i++) {
        try {
          fs.rmSync(profile, { recursive: true, force: true })
          break
        } catch {
          await sleep(300)
        }
      }
    },
  }
}

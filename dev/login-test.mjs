import { launch } from './cdp.mjs'

const BASE = 'http://127.0.0.1:8090/'
const s = await launch({ width: 1440, height: 900 })
const results = []
function check(name, cond, detail = '') {
  results.push([cond ? 'PASS' : 'FAIL', name])
  console.log(cond ? 'PASS' : 'FAIL', name, detail || '')
}
const ev = (x) => s.evaluate(x)
const sleep = (ms) => s.sleep(ms)
const setInput = (sel, val) =>
  ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)

try {
  await s.goto(BASE, 1800)
  check('未登录显示登录页', await ev(`!!document.querySelector('.login-card') && !document.querySelector('.shell')`))
  check('首次打开不显示报错提示', await ev(`!document.querySelector('.login-err')`), await ev(`document.querySelector('.login-err')?.textContent || ''`))
  await s.shot('.shots/login.png')

  await setInput('#lg-u', 'admin')
  await setInput('#lg-p', 'wrong-password')
  await ev(`document.querySelector('.login-btn').click()`)
  await sleep(900)
  const err = await ev(`document.querySelector('.login-err')?.textContent || ''`)
  check('错误密码提示', err.includes('用户名或密码不正确'), err)
  await s.shot('.shots/login-error.png')

  await setInput('#lg-p', 'adminadmin')
  await ev(`document.querySelector('.login-btn').click()`)
  await sleep(3000)
  const after = await ev(`({ shell: !!document.querySelector('.shell'), rows: document.querySelectorAll('.trow').length, ver: document.querySelector('.ver')?.textContent })`)
  check('正确密码进入控制台', after.shell && after.rows > 3, JSON.stringify(after))
  await s.shot('.shots/after-login.png')

  await s.goto(BASE, 2800)
  const reload = await ev(`({ shell: !!document.querySelector('.shell'), login: !!document.querySelector('.login-card') })`)
  check('刷新后保持会话', reload.shell && !reload.login, JSON.stringify(reload))

  await ev(`document.querySelector('.logout-btn').click()`)
  await sleep(1500)
  const out = await ev(`({ shell: !!document.querySelector('.shell'), login: !!document.querySelector('.login-card') })`)
  check('退出后回到登录页', out.login && !out.shell, JSON.stringify(out))

  check('无控制台错误', s.errors.filter((e) => !e.includes('401')).length === 0, s.errors.join(' ; '))
  const fails = results.filter((r) => r[0] === 'FAIL')
  console.log(`\n${results.length - fails.length}/${results.length} passed`)
  if (fails.length) process.exitCode = 1
} catch (e) {
  console.error('TEST ERROR', e)
  process.exitCode = 1
} finally {
  await s.close()
}

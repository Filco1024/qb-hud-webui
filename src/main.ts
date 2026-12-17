import { createApp } from 'vue'
import App from './App.vue'
import './styles.css'
import { initUi } from './store'

;(window as any).__QB_HUD_APP__ = true
initUi()
createApp(App).mount('#app')


// PWA：注册 Service Worker（仅生产构建；缓存静态外壳，不缓存 /api 请求）
if (import.meta.env.PROD && 'serviceWorker' in navigator && !(window as any).__QBT_NO_SW__) {
  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href
    navigator.serviceWorker.register(swUrl, { scope: './' }).catch(() => {
      /* 非安全上下文或浏览器禁用 SW 时静默降级 */
    })
  })
}

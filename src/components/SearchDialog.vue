<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import * as api from '../api'
import { dialogs, toast } from '../store'
import { actAddUrls } from '../actions'
import { fmtBytes } from '../format'
import Icon from './Icon.vue'

const PAGE = 200
const plugins = ref<any[]>([])
const pluginsLoaded = ref(false)
const showPlugins = ref(false)
const pattern = ref('')
const searchPluginsSel = ref<string[]>([]) // 选中的插件名；空 = 全部
const category = ref('all')
const status = ref<'idle' | 'searching' | 'finished' | 'error'>('idle')
const results = ref<any[]>([])
const total = ref(0)
const loadingMore = ref(false)
const err = ref('')
const installSources = ref('')
const pluginBusy = ref(false)
let searchId: number | null = null
let timer = 0
let jobToken = 0

const enabledPlugins = computed(() => plugins.value.filter((p) => p.enabled !== false))
const categories = computed(() => {
  const map = new Map<string, string>()
  map.set('all', '全部类别')
  for (const p of enabledPlugins.value) {
    const list = Array.isArray(p.supportedCategories) ? p.supportedCategories : []
    for (const c of list) {
      if (c && c.id && c.id !== 'all' && !map.has(String(c.id))) map.set(String(c.id), String(c.name || c.id))
    }
  }
  return [...map.entries()].map(([id, name]) => ({ id, name }))
})

function clearTimer() {
  if (timer) {
    clearTimeout(timer)
    timer = 0
  }
}

async function loadPlugins() {
  try {
    const list = await api.searchPlugins()
    plugins.value = Array.isArray(list) ? list : []
    // 清理已不存在的插件选择
    const names = new Set(plugins.value.map((p) => p.name))
    searchPluginsSel.value = searchPluginsSel.value.filter((n) => names.has(n))
  } catch (e: any) {
    err.value = e?.message || '读取搜索插件失败'
    plugins.value = []
  } finally {
    pluginsLoaded.value = true
  }
}

watch(
  () => dialogs.search,
  (o) => {
    if (o) {
      err.value = ''
      results.value = []
      total.value = 0
      status.value = 'idle'
      showPlugins.value = false
      installSources.value = ''
      jobToken++
      loadPlugins()
    } else {
      jobToken++
      cleanupSearch()
    }
  },
  { immediate: true }
)

async function cleanupSearch() {
  clearTimer()
  const id = searchId
  searchId = null
  if (id !== null) {
    await api.searchStop(id).catch(() => {})
    await api.searchDelete(id).catch(() => {})
  }
}

async function search() {
  const p = pattern.value.trim()
  if (!p) return
  err.value = ''
  jobToken++
  const token = jobToken
  await cleanupSearch()
  if (token !== jobToken) return
  const myToken = ++jobToken
  const pluginParam = searchPluginsSel.value.length ? searchPluginsSel.value.join('|') : 'all'
  try {
    const r = await api.searchStart(p, pluginParam, category.value || 'all')
    const id = r?.id
    if (myToken !== jobToken || !dialogs.search) {
      if (id !== undefined && id !== null) {
        api.searchStop(id).catch(() => {})
        api.searchDelete(id).catch(() => {})
      }
      return
    }
    if (id === undefined || id === null) {
      status.value = 'error'
      err.value = '启动搜索失败'
      return
    }
    searchId = id
    status.value = 'searching'
    results.value = []
    total.value = 0
    poll(myToken)
  } catch (e: any) {
    if (myToken !== jobToken) return
    status.value = 'error'
    err.value = e?.message || '搜索失败（需要 qBittorrent 启用 Python 搜索组件）'
  }
}

async function poll(token: number) {
  if (token !== jobToken || searchId === null || !dialogs.search) return
  const id = searchId
  try {
    const r = await api.searchResults(id, PAGE, 0)
    if (token !== jobToken || searchId !== id) return
    results.value = Array.isArray(r?.results) ? r.results : []
    total.value = Number(r?.total ?? results.value.length) || results.value.length
    const st = String(r?.status || '')
    if (st === 'Running' || st === '') {
      timer = window.setTimeout(() => poll(token), 900)
    } else {
      status.value = 'finished'
    }
  } catch (e: any) {
    if (token !== jobToken) return
    status.value = 'error'
    err.value = e?.message || '获取搜索结果失败'
  }
}

async function loadMore() {
  if (searchId === null || loadingMore.value || status.value !== 'finished') return
  const id = searchId
  const token = jobToken
  loadingMore.value = true
  err.value = ''
  try {
    const r = await api.searchResults(id, PAGE, results.value.length)
    if (token !== jobToken || searchId !== id) return
    const more = Array.isArray(r?.results) ? r.results : []
    results.value = [...results.value, ...more]
    if (r?.total !== undefined) total.value = Number(r.total) || results.value.length
    if (!more.length) total.value = results.value.length
  } catch (e: any) {
    if (token !== jobToken) return
    err.value = e?.message || '加载更多失败'
  } finally {
    loadingMore.value = false
  }
}

async function stop() {
  if (searchId === null) return
  await api.searchStop(searchId).catch(() => {})
  status.value = 'finished'
  clearTimer()
}

async function add(item: any) {
  const url = String(item?.fileUrl || item?.link || '')
  if (!url) return
  await actAddUrls(url)
}

function togglePluginSel(name: string) {
  const i = searchPluginsSel.value.indexOf(name)
  if (i >= 0) searchPluginsSel.value.splice(i, 1)
  else searchPluginsSel.value.push(name)
}

async function installPlugins() {
  const src = installSources.value.trim()
  if (!src) {
    err.value = '请输入插件 URL 或插件名称（每行一个）'
    return
  }
  pluginBusy.value = true
  err.value = ''
  try {
    await api.searchInstallPlugin(src)
    installSources.value = ''
    toast('已提交安装请求，插件列表将刷新', 'ok')
    await loadPlugins()
  } catch (e: any) {
    err.value = e?.message || '安装插件失败（需要 qBittorrent 启用 Python 组件与网络）'
  } finally {
    pluginBusy.value = false
  }
}

async function togglePluginEnabled(p: any, on: boolean) {
  pluginBusy.value = true
  err.value = ''
  try {
    await api.searchEnablePlugin(p.name, on)
    p.enabled = on
    toast(on ? `已启用插件「${p.fullName || p.name}」` : `已停用插件「${p.fullName || p.name}」`, 'ok')
    await loadPlugins()
  } catch (e: any) {
    err.value = e?.message || '切换插件状态失败'
    await loadPlugins()
  } finally {
    pluginBusy.value = false
  }
}

async function uninstallPlugin(p: any) {
  pluginBusy.value = true
  err.value = ''
  try {
    await api.searchUninstallPlugin(p.name)
    toast(`已卸载插件「${p.fullName || p.name}」`, 'ok')
    await loadPlugins()
  } catch (e: any) {
    err.value = e?.message || '卸载插件失败'
  } finally {
    pluginBusy.value = false
  }
}

async function updatePlugins() {
  pluginBusy.value = true
  err.value = ''
  try {
    await api.searchUpdatePlugins()
    toast('已请求更新全部搜索插件', 'ok')
    await loadPlugins()
  } catch (e: any) {
    err.value = e?.message || '更新插件失败'
  } finally {
    pluginBusy.value = false
  }
}

function close() {
  dialogs.search = false
}

onBeforeUnmount(() => {
  jobToken++
  clearTimer()
  if (searchId !== null) {
    const id = searchId
    searchId = null
    api.searchStop(id).catch(() => {})
    api.searchDelete(id).catch(() => {})
  }
})
</script>

<template>
  <div v-if="dialogs.search" class="modal-scrim align-bottom" @click.self="close">
    <div class="modal search-modal" role="dialog" aria-modal="true" aria-label="搜索">
      <div class="sheet-grab"></div>
      <div class="info-head">
        <h3 style="margin: 0">搜索</h3>
        <button class="pill-btn sm" :class="{ on: showPlugins }" @click="showPlugins = !showPlugins">{{ showPlugins ? '收起插件' : '插件管理' }}</button>
        <button class="icon-btn" aria-label="关闭" @click="close">
          <Icon name="close" :size="16" />
        </button>
      </div>

      <div v-if="showPlugins" class="plugin-panel">
        <div class="speed-sec-title">已安装的搜索插件（{{ plugins.length }}）</div>
        <div v-if="!plugins.length" class="mut small" style="padding: 6px 2px">
          还没有插件：qBittorrent 搜索依赖 Python 组件；可在下方粘贴官方插件仓库中的插件 URL（每行一个）或插件名尝试安装，也可在桌面端“搜索 → 搜索插件”里安装。
        </div>
        <div v-for="p in plugins" :key="p.name" class="plugin-row">
          <label class="check">
            <input type="checkbox" :checked="p.enabled !== false" :disabled="pluginBusy" @change="togglePluginEnabled(p, ($event.target as HTMLInputElement).checked)" />
            <span>
              <b>{{ p.fullName || p.name }}</b>
              <span class="muted small">v{{ p.version || '?' }}{{ p.description ? ' · ' + p.description : '' }}</span>
            </span>
          </label>
          <button class="pill-btn sm danger" :disabled="pluginBusy" @click="uninstallPlugin(p)">卸载</button>
        </div>
        <div class="field" style="margin-top: 8px">
          <label for="sp-install">安装插件（URL 或插件名，每行一个）</label>
          <textarea id="sp-install" v-model="installSources" class="inp" rows="2" spellcheck="false" placeholder="https://raw.githubusercontent.com/.../plugin.py" />
        </div>
        <div class="rss-rules-bar" style="margin-top: 6px">
          <button class="pill-btn sm" :disabled="pluginBusy" @click="updatePlugins">更新全部插件</button>
          <button class="btn primary" style="height: 30px" :disabled="pluginBusy || !installSources.trim()" @click="installPlugins">安装插件</button>
        </div>
      </div>

      <div v-if="err" class="login-err">{{ err }}</div>
      <template v-if="plugins.length || !pluginsLoaded || showPlugins">
        <form class="tag-add-row" @submit.prevent="search">
          <input v-model="pattern" class="inp" placeholder="输入关键词搜索" aria-label="搜索关键词" />
          <button type="submit" class="btn primary" :disabled="!pattern.trim() || status === 'searching'">{{ status === 'searching' ? '搜索中…' : '搜索' }}</button>
          <button v-if="status === 'searching'" type="button" class="btn ghost" @click="stop">停止</button>
        </form>
        <div class="search-filters">
          <label class="check">
            <span>类别</span>
            <select v-model="category" class="mini-select" aria-label="搜索类别">
              <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </label>
          <div class="plugin-picks">
            <span class="muted small">插件：</span>
            <label class="check"><input type="checkbox" :checked="!searchPluginsSel.length" @change="searchPluginsSel = []" />全部</label>
            <label v-for="p in enabledPlugins" :key="p.name" class="check">
              <input type="checkbox" :checked="searchPluginsSel.includes(p.name)" @change="togglePluginSel(p.name)" />
              {{ p.fullName || p.name }}
            </label>
          </div>
        </div>
        <div class="search-meta">
          <span class="muted">已启用插件：{{ enabledPlugins.map((p) => p.fullName || p.name).join('、') || '无' }}</span>
          <span class="muted">
            <template v-if="status === 'searching'">正在搜索…</template>
            <template v-else-if="status === 'finished'">共 {{ total }} 条结果<template v-if="results.length < total">（已显示 {{ results.length }} 条）</template></template>
          </span>
        </div>
        <div class="search-list">
          <div v-for="(r, i) in results" :key="i" class="search-row">
            <div class="search-main">
              <div class="ellipsis" :title="r.fileName">{{ r.fileName }}</div>
              <div class="muted small">{{ fmtBytes(Number(r.fileSize) || 0) }} · 做种 {{ r.nbSeeders ?? 0 }} · 下载 {{ r.nbLeechers ?? 0 }} · {{ r.siteUrl || '' }}</div>
            </div>
            <button class="pill-btn sm" @click="add(r)">添加</button>
          </div>
          <div v-if="!results.length && status !== 'searching'" class="d-skel">{{ status === 'finished' ? '没有找到结果' : '输入关键词开始搜索。' }}</div>
        </div>
        <div v-if="status === 'finished' && results.length < total" class="search-more">
          <button type="button" class="pill-btn" :disabled="loadingMore" @click="loadMore">
            {{ loadingMore ? '加载中…' : `加载更多（还有 ${total - results.length} 条）` }}
          </button>
        </div>
      </template>
      <div v-else class="d-skel search-empty">
        本机 qBittorrent 没有可用的搜索插件（`/api/v2/search/plugins` 返回为空）。<br />
        点击右上角「插件管理」可安装/启用插件；搜索功能依赖 qBittorrent 的 Python 组件与站点插件。
      </div>

      <div class="modal-foot">
        <button type="button" class="btn ghost" @click="close">关闭</button>
      </div>
    </div>
  </div>
</template>

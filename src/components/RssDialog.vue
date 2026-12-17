<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import * as api from '../api'
import { categoryList, dialogs, openPrompt, toast } from '../store'
import Icon from './Icon.vue'
import { actAddUrls } from '../actions'
import { fmtDateTime } from '../format'
import { fmtBytes } from '../format'

interface Feed {
  path: string
  url: string
  hasError: boolean
  lastBuildDate: string
  loading: boolean
  articles: any[]
}

const mode = ref<'feeds' | 'rules'>('feeds')
const feeds = ref<Feed[]>([])
const active = ref('')
const loading = ref(false)
const busy = ref(false)
const err = ref('')
const newUrl = ref('')
const newPath = ref('')
let pollTimer = 0

// ---- 自动下载规则 ----
const rules = ref<Record<string, any>>({})
const rulesLoading = ref(false)
const editOpen = ref(false)
const editOrig = ref('')
const editExtra = ref<Record<string, any>>({})
const rf = reactive({
  name: '',
  enabled: true,
  mustContain: '',
  mustNotContain: '',
  useRegex: false,
  episodeFilter: '',
  smartFilter: false,
  ignoreDays: 0,
  addPaused: false,
  assignedCategory: '',
  savePath: '',
  affectedFeeds: [] as string[],
})
const matchOpen = ref('')
const matchLoading = ref(false)
const matchArticles = ref<any[]>([])

function walk(obj: any, out: Feed[], prefix = '') {
  if (!obj || typeof obj !== 'object') return
  for (const [name, v] of Object.entries<any>(obj)) {
    if (!v || typeof v !== 'object') continue
    // qBittorrent 的 RSS 路径用反斜杠分隔，嵌套订阅源必须保留完整的父级文件夹前缀
    const path = prefix ? `${prefix}\\\\${name}` : name
    if (typeof v.url === 'string') {
      const arts = v.articles && typeof v.articles === 'object' ? Object.values<any>(v.articles) : []
      out.push({
        path,
        url: v.url,
        hasError: !!v.hasError,
        lastBuildDate: v.lastBuildDate || '',
        loading: !!v.isLoading,
        articles: Array.isArray(arts) ? arts : [],
      })
    } else if (v.isFolder || (v.children && typeof v.children === 'object') || (v.items && typeof v.items === 'object')) {
      walk(v.children || v.items || {}, out, path)
    } else {
      walk(v, out, path)
    }
  }
}

/** RSS 的 date / lastBuildDate 多为 RFC 2822 字符串，也兼容 Unix 秒/毫秒时间戳 */
function fmtFeedDate(v: any): string {
  if (v === null || v === undefined || v === '') return ''
  let d: Date
  const s = String(v)
  if (/^\d+$/.test(s)) {
    const n = Number(s)
    d = new Date(n > 1e12 ? n : n * 1000)
  } else {
    d = new Date(s)
  }
  if (Number.isNaN(d.getTime())) return s
  return fmtDateTime(Math.floor(d.getTime() / 1000))
}

const isUnread = (a: any) => a && (a.isRead === false || a.unread === true)
const unreadCount = (f: Feed) => f.articles.filter(isUnread).length

async function load() {
  loading.value = true
  err.value = ''
  try {
    const data = await api.rssItems(true)
    const out: Feed[] = []
    walk(data, out)
    out.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'))
    feeds.value = out
    if (!active.value || !out.some((f) => f.path === active.value)) active.value = out[0]?.path || ''
    if (out.some((f) => f.loading)) {
      if (pollTimer) clearTimeout(pollTimer)
      pollTimer = window.setTimeout(() => {
        if (dialogs.rss && mode.value === 'feeds') load()
      }, 1500)
    }
  } catch (e: any) {
    err.value = e?.message || '读取 RSS 失败'
  } finally {
    loading.value = false
  }
}

async function loadRules() {
  rulesLoading.value = true
  err.value = ''
  try {
    const r = await api.rssRules()
    rules.value = r && typeof r === 'object' ? r : {}
  } catch (e: any) {
    err.value = e?.message || '读取 RSS 规则失败'
  } finally {
    rulesLoading.value = false
  }
}

watch(
  () => dialogs.rss,
  (o) => {
    if (o) {
      mode.value = 'feeds'
      active.value = ''
      editOpen.value = false
      matchOpen.value = ''
      err.value = ''
      load()
    } else if (pollTimer) {
      clearTimeout(pollTimer)
    }
  },
  { immediate: true }
)

const cur = ref<Feed | null>(null)
watch(
  [feeds, active],
  () => {
    cur.value = feeds.value.find((f) => f.path === active.value) || feeds.value[0] || null
  },
  { immediate: true }
)

function switchMode(m: 'feeds' | 'rules') {
  mode.value = m
  err.value = ''
  editOpen.value = false
  if (m === 'rules') loadRules()
  else load()
}

async function addFeed() {
  const u = newUrl.value.trim()
  if (!u) {
    err.value = '请输入 RSS 地址（http/https）'
    return
  }
  if (!/^https?:\/\//i.test(u)) {
    err.value = 'RSS 地址需要以 http:// 或 https:// 开头'
    return
  }
  busy.value = true
  err.value = ''
  try {
    // 路径可指定订阅名称与所在文件夹（如 影视\剧集\某站），上级文件夹需先用“新建文件夹”创建
    await api.rssAddFeed(u, newPath.value.trim())
    newUrl.value = ''
    newPath.value = ''
    toast('已添加 RSS 订阅，正在抓取…', 'ok')
    window.setTimeout(() => dialogs.rss && mode.value === 'feeds' && load(), 700)
  } catch (e: any) {
    err.value = e?.message || '添加 RSS 失败'
  } finally {
    busy.value = false
  }
}

function addFolderPrompt() {
  openPrompt({
    title: '新建 RSS 文件夹',
    hint: '多级文件夹用反斜杠分隔，例如 影视\\剧集。',
    label: '文件夹路径',
    value: '',
    placeholder: '影视\\剧集',
    confirmText: '新建',
    validate: (v) => (!v.trim() ? '请输入文件夹路径' : null),
    onSubmit: async (v) => {
      await api.rssAddFolder(v.replace(/\//g, '\\\\'))
      toast('已新建文件夹', 'ok')
      await load()
    },
  })
}

function moveFeedPrompt(f: Feed) {
  openPrompt({
    title: '移动 / 重命名订阅',
    hint: '填写新的完整路径（含文件夹与名称，用反斜杠分隔）。',
    label: '目标路径',
    value: f.path,
    confirmText: '移动',
    validate: (v) => (!v.trim() ? '路径不能为空' : null),
    onSubmit: async (v) => {
      await api.rssMoveItem(f.path, v.replace(/\//g, '\\\\'))
      toast('已移动订阅', 'ok')
      await load()
    },
  })
}

async function refreshFeed(f: Feed) {
  busy.value = true
  err.value = ''
  try {
    await api.rssRefreshItem(f.path)
    toast(`已刷新「${f.path}」`, 'ok')
    window.setTimeout(() => dialogs.rss && mode.value === 'feeds' && load(), 500)
  } catch (e: any) {
    err.value = e?.message || '刷新失败'
  } finally {
    busy.value = false
  }
}

async function removeFeed(f: Feed) {
  busy.value = true
  err.value = ''
  try {
    await api.rssRemoveItem(f.path)
    toast(`已移除 RSS「${f.path}」`, 'ok')
    await load()
  } catch (e: any) {
    err.value = e?.message || '移除失败'
  } finally {
    busy.value = false
  }
}

async function markRead(f: Feed, article?: any) {
  try {
    await api.rssMarkAsRead(f.path, article?.id)
    if (article) article.isRead = true
    else for (const a of f.articles) a.isRead = true
    toast(article ? '已标为已读' : '已全部标为已读', 'ok')
  } catch (e: any) {
    err.value = e?.message || '标记已读失败'
  }
}

async function download(item: any) {
  // qBittorrent 的 Article：torrentURL 才是种子下载地址，link 是文章页面地址；优先 torrentURL，没有时才退回 link
  const link = String(item.torrentURL || item.torrentUrl || item.link || item.url || '')
  if (!link) {
    toast('该条目没有可用的下载链接', 'err')
    return
  }
  await actAddUrls(link)
}

// ---- 规则编辑 ----
function openNewRule() {
  editOrig.value = ''
  editExtra.value = {}
  Object.assign(rf, {
    name: '', enabled: true, mustContain: '', mustNotContain: '', useRegex: false, episodeFilter: '',
    smartFilter: false, ignoreDays: 0, addPaused: false, assignedCategory: '', savePath: '', affectedFeeds: [],
  })
  editOpen.value = true
  err.value = ''
}

function openEditRule(name: string) {
  const d = rules.value[name] || {}
  editOrig.value = name
  editExtra.value = { previouslyMatchedEpisodes: d.previouslyMatchedEpisodes || [], lastMatch: d.lastMatch || '' }
  Object.assign(rf, {
    name,
    enabled: d.enabled !== false,
    mustContain: d.mustContain || '',
    mustNotContain: d.mustNotContain || '',
    useRegex: !!d.useRegex,
    episodeFilter: d.episodeFilter || '',
    smartFilter: !!d.smartFilter,
    ignoreDays: Number(d.ignoreDays) || 0,
    addPaused: !!d.addPaused,
    assignedCategory: d.assignedCategory || '',
    savePath: d.savePath || '',
    affectedFeeds: Array.isArray(d.affectedFeeds) ? [...d.affectedFeeds] : [],
  })
  editOpen.value = true
  err.value = ''
}

function toggleFeedUrl(url: string) {
  const i = rf.affectedFeeds.indexOf(url)
  if (i >= 0) rf.affectedFeeds.splice(i, 1)
  else rf.affectedFeeds.push(url)
}

const allFeedUrls = ref<string[]>([])
watch(
  [feeds, editOpen],
  () => {
    const set = new Set(feeds.value.map((f) => f.url))
    for (const u of rf.affectedFeeds) set.add(u)
    allFeedUrls.value = [...set]
  },
  { immediate: true }
)

async function saveRule() {
  const name = rf.name.trim()
  if (!name) {
    err.value = '规则名不能为空'
    return
  }
  if (!rf.mustContain.trim() && !rf.episodeFilter.trim()) {
    // qBittorrent 允许仅按剧集过滤，这里不强制报错
  }
  busy.value = true
  err.value = ''
  try {
    const def = {
      enabled: rf.enabled,
      mustContain: rf.mustContain,
      mustNotContain: rf.mustNotContain,
      useRegex: rf.useRegex,
      episodeFilter: rf.episodeFilter,
      smartFilter: rf.smartFilter,
      previouslyMatchedEpisodes: editExtra.value.previouslyMatchedEpisodes || [],
      affectedFeeds: [...rf.affectedFeeds],
      ignoreDays: Number(rf.ignoreDays) || 0,
      lastMatch: editExtra.value.lastMatch || '',
      addPaused: rf.addPaused,
      assignedCategory: rf.assignedCategory || '',
      savePath: rf.savePath || '',
    }
    await api.rssSetRule(name, def)
    if (editOrig.value && editOrig.value !== name) {
      try {
        await api.rssRenameRule(editOrig.value, name)
      } catch {
        await api.rssRemoveRule(editOrig.value).catch(() => {})
      }
    }
    toast('规则已保存', 'ok')
    editOpen.value = false
    await loadRules()
  } catch (e: any) {
    err.value = e?.message || '保存规则失败'
  } finally {
    busy.value = false
  }
}

function renameRulePrompt(name: string) {
  openPrompt({
    title: '重命名规则',
    label: '新名称',
    value: name,
    confirmText: '重命名',
    validate: (v) => (!v ? '名称不能为空' : null),
    onSubmit: async (v) => {
      await api.rssRenameRule(name, v)
      toast('已重命名规则', 'ok')
      await loadRules()
    },
  })
}

async function removeRule(name: string) {
  err.value = ''
  try {
    await api.rssRemoveRule(name)
    toast('已删除规则', 'ok')
    await loadRules()
  } catch (e: any) {
    err.value = e?.message || '删除规则失败'
  }
}

async function toggleMatch(name: string) {
  if (matchOpen.value === name) {
    matchOpen.value = ''
    return
  }
  matchOpen.value = name
  matchArticles.value = []
  matchLoading.value = true
  err.value = ''
  try {
    const data = await api.rssMatchingArticles(name)
    const out: Feed[] = []
    walk(data, out)
    matchArticles.value = out.flatMap((f) => f.articles)
  } catch (e: any) {
    err.value = e?.message || '获取匹配条目失败'
  } finally {
    matchLoading.value = false
  }
}

function close() {
  dialogs.rss = false
}
</script>

<template>
  <div v-if="dialogs.rss" class="modal-scrim align-bottom" @click.self="close">
    <div class="modal rss-modal" role="dialog" aria-modal="true" aria-label="RSS">
      <div class="sheet-grab"></div>
      <div class="info-head">
        <div class="d-tabs rss-tabs" role="tablist">
          <button class="d-tab" :class="{ on: mode === 'feeds' }" role="tab" @click="switchMode('feeds')">订阅</button>
          <button class="d-tab" :class="{ on: mode === 'rules' }" role="tab" @click="switchMode('rules')">自动下载规则</button>
        </div>
        <button class="icon-btn" aria-label="刷新" :disabled="loading || rulesLoading" title="刷新" @click="mode === 'feeds' ? load() : loadRules()">
          <Icon name="refresh" :size="15" :sw="1.9" />
        </button>
        <button class="icon-btn" aria-label="关闭" @click="close">
          <Icon name="close" :size="16" />
        </button>
      </div>

      <div v-if="err" class="login-err">{{ err }}</div>

      <!-- 订阅列表 -->
      <template v-if="mode === 'feeds'">
        <form class="tag-add-row rss-add-row" @submit.prevent="addFeed">
          <input v-model="newUrl" class="inp" placeholder="RSS 地址，例如 https://example.com/feed.xml" aria-label="RSS 地址" spellcheck="false" />
          <input v-model="newPath" class="inp rss-path-inp" placeholder="路径/名称（可选，如 影视\\剧集）" aria-label="订阅路径" spellcheck="false" />
          <button type="submit" class="btn primary" :disabled="busy || !newUrl.trim()">订阅</button>
          <button type="button" class="btn ghost" @click="addFolderPrompt">新建文件夹</button>
        </form>
        <p class="hint" style="margin: 8px 2px 0">
          支持订阅、文件夹（用“移动/重命名”归档到文件夹）、刷新、标为已读；自动下载规则在右侧“自动下载规则”页配置（由 qBittorrent 后台按规则自动下载）。
        </p>
        <div v-if="!feeds.length && !loading" class="d-skel rss-empty">还没有 RSS 订阅。</div>
        <div v-else class="rss-body">
          <div class="rss-feeds">
            <div v-for="f in feeds" :key="f.path" class="rss-feed" :class="{ on: cur && cur.path === f.path }" @click="active = f.path">
              <div class="ellipsis rss-feed-name">
                <i class="dot" :style="{ background: f.hasError ? 'var(--c-red)' : f.loading ? 'var(--c-amber)' : 'var(--c-green)' }"></i>
                <span class="ellipsis">{{ f.path }}</span>
                <span v-if="unreadCount(f)" class="rss-unread" :title="`${unreadCount(f)} 条未读`">{{ unreadCount(f) }}</span>
              </div>
              <div class="rss-feed-ops">
                <button class="pill-btn sm" :disabled="busy" title="刷新此订阅" @click.stop="refreshFeed(f)">刷新</button>
                <button class="pill-btn sm" :disabled="busy" title="移动或重命名" @click.stop="moveFeedPrompt(f)">移动</button>
                <button class="pill-btn sm danger" :disabled="busy" title="移除订阅" @click.stop="removeFeed(f)">移除</button>
              </div>
            </div>
          </div>
          <div v-if="cur" class="rss-articles">
            <div class="rss-head">
              <span class="ellipsis">{{ cur.url }}</span>
              <span class="muted">
                {{ cur.lastBuildDate ? `更新于 ${fmtFeedDate(cur.lastBuildDate)}` : '' }}
              </span>
            </div>
            <div class="rss-head-ops">
              <button v-if="unreadCount(cur)" class="pill-btn sm" @click="markRead(cur)">全部标为已读（{{ unreadCount(cur) }}）</button>
            </div>
            <div v-if="cur.hasError" class="login-err">该订阅抓取失败，请检查地址或网络。</div>
            <div v-else-if="!cur.articles.length" class="d-skel">{{ cur.loading ? '正在抓取…' : '暂无条目' }}</div>
            <div v-for="(a, i) in cur.articles" :key="a.id || i" class="rss-art" :class="{ unread: isUnread(a) }">
              <i v-if="isUnread(a)" class="dot rss-dot" title="未读"></i>
              <div class="rss-art-main">
                <div class="ellipsis rss-art-title" :title="a.title">{{ a.title || '(无标题)' }}</div>
                <div class="muted small">{{ a.date ? fmtFeedDate(a.date) : '' }}<template v-if="a.author"> · {{ a.author }}</template></div>
              </div>
              <button v-if="isUnread(a)" class="icon-btn rss-read-btn" title="标为已读" aria-label="标为已读" @click="markRead(cur, a)">
                <Icon name="check" :size="14" :sw="2" />
              </button>
              <button class="pill-btn sm" @click="download(a)">下载</button>
            </div>
          </div>
        </div>
      </template>

      <!-- 自动下载规则 -->
      <template v-else>
        <template v-if="editOpen">
          <div class="speed-sec-title">{{ editOrig ? `编辑规则「${editOrig}」` : '新建自动下载规则' }}</div>
          <div class="field-row">
            <div class="field">
              <label for="rr-name">规则名</label>
              <input id="rr-name" v-model="rf.name" class="inp" placeholder="例如 某剧 1080p" autocomplete="off" />
            </div>
            <div class="field">
              <label for="rr-cat">分类（可选）</label>
              <select id="rr-cat" v-model="rf.assignedCategory" class="inp">
                <option value="">不分类</option>
                <option v-for="c in categoryList" :key="c.name" :value="c.name">{{ c.name }}</option>
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="rr-must">必须包含（支持正则）</label>
              <input id="rr-must" v-model="rf.mustContain" class="inp" placeholder="如 剧名 或 S01" autocomplete="off" />
            </div>
            <div class="field">
              <label for="rr-not">不能包含</label>
              <input id="rr-not" v-model="rf.mustNotContain" class="inp" placeholder="如 720p" autocomplete="off" />
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="rr-ep">剧集过滤（如 1x01-；留空不过滤）</label>
              <input id="rr-ep" v-model="rf.episodeFilter" class="inp" placeholder="1x01-" autocomplete="off" />
            </div>
            <div class="field">
              <label for="rr-ignore">忽略后续匹配的天数</label>
              <input id="rr-ignore" v-model="rf.ignoreDays" class="inp" inputmode="numeric" />
            </div>
          </div>
          <div class="field">
            <label for="rr-save">保存路径（可选，需与自动 TMM 配合或单独指定）</label>
            <input id="rr-save" v-model="rf.savePath" class="inp" placeholder="留空使用默认保存路径" spellcheck="false" />
          </div>
          <div class="rss-checks">
            <label class="check"><input v-model="rf.enabled" type="checkbox" />启用规则</label>
            <label class="check"><input v-model="rf.useRegex" type="checkbox" />使用正则表达式</label>
            <label class="check"><input v-model="rf.smartFilter" type="checkbox" />智能剧集过滤</label>
            <label class="check"><input v-model="rf.addPaused" type="checkbox" />匹配后暂停添加</label>
          </div>
          <div class="field">
            <label>生效的订阅（不勾选则不会匹配任何订阅）</label>
            <div class="rss-feed-checks">
              <label v-for="u in allFeedUrls" :key="u" class="check">
                <input type="checkbox" :checked="rf.affectedFeeds.includes(u)" @change="toggleFeedUrl(u)" />
                <span class="ellipsis" :title="u">{{ feeds.find((f) => f.url === u)?.path || u }}</span>
              </label>
              <div v-if="!allFeedUrls.length" class="mut small">还没有订阅，请先在“订阅”页添加。</div>
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn ghost" :disabled="busy" @click="editOpen = false">取消</button>
            <button type="button" class="btn primary" :disabled="busy" @click="saveRule">{{ busy ? '保存中…' : '保存规则' }}</button>
          </div>
        </template>

        <template v-else>
          <div class="rss-rules-bar">
            <span class="muted small">规则由 qBittorrent 后台执行；支持 {{ Object.keys(rules).length }} 条规则</span>
            <button class="btn primary" @click="openNewRule">新建规则</button>
          </div>
          <div v-if="rulesLoading" class="d-skel">正在读取规则…</div>
          <div v-else-if="!Object.keys(rules).length" class="d-skel rss-empty">还没有自动下载规则。</div>
          <div v-for="(r, name) in rules" :key="name" class="rss-rule-card">
            <div class="rss-rule-head">
              <strong class="rss-rule-name">{{ name }}</strong>
              <span class="rss-rule-state" :class="{ on: r.enabled !== false }">{{ r.enabled !== false ? '已启用' : '已停用' }}</span>
              <span class="muted small">生效订阅 {{ (r.affectedFeeds || []).length }} 个</span>
            </div>
            <div class="rss-rule-meta">
              <span>必须包含：<b>{{ r.mustContain || '（空）' }}</b></span>
              <span>不能包含：<b>{{ r.mustNotContain || '（空）' }}</b></span>
              <span v-if="r.episodeFilter">剧集：<b>{{ r.episodeFilter }}</b></span>
              <span v-if="r.ignoreDays">忽略 {{ r.ignoreDays }} 天</span>
              <span v-if="r.assignedCategory">分类：<b>{{ r.assignedCategory }}</b></span>
              <span v-if="r.savePath">路径：<b>{{ r.savePath }}</b></span>
              <span v-if="r.addPaused">添加后暂停</span>
              <span v-if="r.useRegex">正则</span>
              <span v-if="r.smartFilter">智能过滤</span>
              <span v-if="r.lastMatch">上次匹配：{{ fmtFeedDate(r.lastMatch) }}</span>
            </div>
            <div class="rss-rule-actions">
              <button class="pill-btn sm" @click="openEditRule(name)">编辑</button>
              <button class="pill-btn sm" @click="renameRulePrompt(name)">重命名</button>
              <button class="pill-btn sm" @click="toggleMatch(name)">{{ matchOpen === name ? '收起匹配' : '匹配条目' }}</button>
              <button class="pill-btn sm danger" @click="removeRule(name)">删除</button>
            </div>
            <div v-if="matchOpen === name" class="rss-rule-match">
              <div v-if="matchLoading" class="d-skel">正在获取匹配条目…</div>
              <div v-else-if="!matchArticles.length" class="mut small">当前没有匹配该规则的条目。</div>
              <div v-for="(a, i) in matchArticles" :key="a.id || i" class="rss-art">
                <div class="rss-art-main">
                  <div class="ellipsis rss-art-title" :title="a.title">{{ a.title || '(无标题)' }}</div>
                  <div class="muted small">{{ a.date ? fmtFeedDate(a.date) : '' }}</div>
                </div>
                <button class="pill-btn sm" @click="download(a)">下载</button>
              </div>
            </div>
          </div>
        </template>
      </template>

      <div v-if="mode === 'feeds'" class="modal-foot">
        <button type="button" class="btn ghost" @click="close">关闭</button>
      </div>
    </div>
  </div>
</template>

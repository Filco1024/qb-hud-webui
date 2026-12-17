<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import {
  boot,
  clearRoute,
  closeDetail,
  dialogs,
  filter,
  pendingFiles,
  promptState,
  routeFromLocation,
  session,
  statusCounts,
  toast,
  ui,
  view,
} from './store'
import type { StatusFilter } from './store'
import SpeedBackdrop from './components/SpeedBackdrop.vue'
import LoginView from './components/LoginView.vue'
import SidebarNav from './components/SidebarNav.vue'
import TopBar from './components/TopBar.vue'
import HudStatusBar from './components/HudStatusBar.vue'
import UiPrefsDialog from './components/UiPrefsDialog.vue'
import TorrentList from './components/TorrentList.vue'
import BottomBar from './components/BottomBar.vue'
import DetailPanel from './components/DetailPanel.vue'
import ActionMenu from './components/ActionMenu.vue'
import AddDialog from './components/AddDialog.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import MobileFilters from './components/MobileFilters.vue'
import SpeedLimitDialog from './components/SpeedLimitDialog.vue'
import PromptDialog from './components/PromptDialog.vue'
import CategoryDialog from './components/CategoryDialog.vue'
import TagsDialog from './components/TagsDialog.vue'
import LimitsDialog from './components/LimitsDialog.vue'
import ContentPickerDialog from './components/ContentPickerDialog.vue'
import InfoDialog from './components/InfoDialog.vue'
import SettingsDialog from './components/SettingsDialog.vue'
import RssDialog from './components/RssDialog.vue'
import SearchDialog from './components/SearchDialog.vue'
import Toasts from './components/Toasts.vue'

const baseChips: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'downloading', label: '下载中' },
  { key: 'seeding', label: '做种' },
  { key: 'completed', label: '已完成' },
  { key: 'stopped', label: '暂停' },
  { key: 'error', label: '错误' },
]
const chips = computed(() => {
  const out = [...baseChips]
  if (statusCounts.value.other > 0) out.push({ key: 'other' as StatusFilter, label: '其他' })
  return out
})

function pickChip(k: StatusFilter) {
  filter.status = k
  filter.category = ''
  filter.tag = ''
}

const extraFilter = computed(() => filter.category || (filter.tag ? `#${filter.tag}` : ''))

function onHash() {
  if (session.status === 'in') routeFromLocation()
}

function closeOneDialog(): boolean {
  if (promptState.open) {
    promptState.open = false
    return true
  }
  if (dialogs.picker) {
    dialogs.picker = null
    return true
  }
  if (dialogs.tags) {
    dialogs.tags = null
    return true
  }
  if (dialogs.limits) {
    dialogs.limits = null
    return true
  }
  if (dialogs.category) {
    dialogs.category = null
    return true
  }
  if (dialogs.info) {
    dialogs.info = null
    return true
  }
  if (dialogs.settings) {
    dialogs.settings = false
    return true
  }
  if (dialogs.rss) {
    dialogs.rss = false
    return true
  }
  if (dialogs.search) {
    dialogs.search = false
    return true
  }
  if (dialogs.uiPrefs) {
    dialogs.uiPrefs = false
    return true
  }
  return false
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (view.menu.open) {
    view.menu.open = false
    return
  }
  if (closeOneDialog()) return
  if (view.confirm.open) {
    view.confirm.open = false
    return
  }
  if (ui.speedOpen) {
    ui.speedOpen = false
    return
  }
  if (ui.filtersOpen) {
    ui.filtersOpen = false
    return
  }
  if (view.addOpen) {
    view.addOpen = false
    clearRoute()
    return
  }
  if (view.detailHash) closeDetail()
}

// ---- 把桌面上的 .torrent 拖进主窗口直接添加 ----
function hasFiles(e: DragEvent) {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')
}
function onDragOver(e: DragEvent) {
  if (session.status !== 'in' || !hasFiles(e)) return
  e.preventDefault()
  ui.dragOver = true
}
function onDragLeave(e: DragEvent) {
  if (!e.relatedTarget) ui.dragOver = false
}
function onDrop(e: DragEvent) {
  if (session.status !== 'in' || !hasFiles(e)) return
  e.preventDefault()
  ui.dragOver = false
  const all = Array.from(e.dataTransfer?.files || [])
  const tor = all.filter((f) => /\.torrent$/i.test(f.name))
  if (!tor.length) {
    toast('只支持拖入 .torrent 文件', 'err')
    return
  }
  pendingFiles.value = tor
  view.addOpen = true
}

onMounted(() => {
  boot()
  window.addEventListener('hashchange', onHash)
  window.addEventListener('keydown', onKey)
  window.addEventListener('dragover', onDragOver)
  window.addEventListener('dragleave', onDragLeave)
  window.addEventListener('drop', onDrop)
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', onHash)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('dragover', onDragOver)
  window.removeEventListener('dragleave', onDragLeave)
  window.removeEventListener('drop', onDrop)
})
</script>

<template>
  <div class="app-root" :class="{ lite: ui.lite, mobile: ui.mobile, dragging: ui.dragOver }">
    <div class="backdrop">
      <SpeedBackdrop />
    </div>

    <LoginView v-if="session.status !== 'in'" />

    <div v-else class="shell">
      <SidebarNav v-if="!ui.mobile" />
      <div class="right">
        <TopBar />
        <HudStatusBar />
        <template v-if="ui.mobile">
          <div class="chips" role="tablist" aria-label="任务分组">
            <button
              v-for="c in chips"
              :key="c.key"
              class="chip"
              :class="{ on: filter.status === c.key && !extraFilter }"
              @click="pickChip(c.key)"
            >
              {{ c.label }}<span class="cnt">{{ statusCounts[c.key] }}</span>
            </button>
            <button class="chip" :class="{ on: !!extraFilter }" @click="ui.filtersOpen = true">
              分类筛选<span v-if="extraFilter" class="cnt">{{ extraFilter }}</span>
            </button>
          </div>
          <div v-if="ui.showSearch" class="m-search">
            <input v-model="filter.query" class="inp" placeholder="搜索种子名称" aria-label="搜索种子名称" />
          </div>
        </template>
        <TorrentList />
      </div>
      <BottomBar v-if="ui.mobile" />
    </div>

    <DetailPanel v-if="session.status === 'in' && view.detailHash" :key="view.detailHash" :hash="view.detailHash" />
    <ActionMenu v-if="session.status === 'in'" />
    <AddDialog v-if="session.status === 'in' && view.addOpen" />
    <ConfirmDialog v-if="session.status === 'in' && view.confirm.open" />
    <SpeedLimitDialog v-if="session.status === 'in' && ui.speedOpen" />
    <PromptDialog v-if="session.status === 'in' && promptState.open" />
    <CategoryDialog v-if="session.status === 'in' && dialogs.category" />
    <TagsDialog v-if="session.status === 'in' && dialogs.tags" />
    <LimitsDialog v-if="session.status === 'in' && dialogs.limits" />
    <ContentPickerDialog v-if="session.status === 'in' && dialogs.picker" />
    <InfoDialog v-if="session.status === 'in' && dialogs.info" />
    <SettingsDialog v-if="session.status === 'in' && dialogs.settings" />
    <RssDialog v-if="session.status === 'in' && dialogs.rss" />
    <SearchDialog v-if="session.status === 'in' && dialogs.search" />
    <UiPrefsDialog v-if="session.status === 'in' && dialogs.uiPrefs" />
    <MobileFilters v-if="session.status === 'in' && ui.filtersOpen" />
    <Toasts />

    <div v-if="ui.dragOver" class="drop-overlay" aria-hidden="true">
      <div class="drop-box glass">松开鼠标，添加 .torrent 文件</div>
    </div>
  </div>
</template>

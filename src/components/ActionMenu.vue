<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { selection, toast, torrents, view, openDetail } from '../store'
import {
  actExportTorrent,
  actForceStart,
  actOpenCategory,
  actOpenLimits,
  actOpenTags,
  actQueue,
  actReannounce,
  actRecheck,
  actRename,
  actSetLocation,
  actStart,
  actStop,
  actToggleAutoTMM,
  actToggleForceStart,
  actToggleSequential,
  actToggleSuperSeeding,
  askDelete,
} from '../actions'
import { stateInfo } from '../states'
import { copyText } from '../clipboard'

const bulk = computed(() => view.menu.bulk === true)
const targets = computed(() => {
  if (bulk.value) return [...selection].filter((h) => torrents.has(h))
  return view.menu.hash && torrents.has(view.menu.hash) ? [view.menu.hash] : []
})
const t = computed(() => torrents.get(bulk.value ? targets.value[0] || '' : view.menu.hash))
const info = computed(() => stateInfo(t.value?.state || ''))
const h = () => view.menu.hash
const menuEl = ref<HTMLElement | null>(null)

watch(
  () => [view.menu.open, view.menu.hash, view.menu.bulk, view.menu.x, view.menu.y],
  async () => {
    if (!view.menu.open) return
    await nextTick()
    const el = menuEl.value
    if (!el) return
    const r = el.getBoundingClientRect()
    const maxX = Math.max(8, window.innerWidth - r.width - 8)
    const maxY = Math.max(8, window.innerHeight - r.height - 8)
    const nx = Math.max(8, Math.min(view.menu.x, maxX))
    const ny = Math.max(8, Math.min(view.menu.y, maxY))
    if (nx !== view.menu.x) view.menu.x = nx
    if (ny !== view.menu.y) view.menu.y = ny
  }
)

async function copyMagnet() {
  const tt = t.value
  if (!tt) return
  const text = tt.magnet_uri || `magnet:?xt=urn:btih:${tt.hash}&dn=${encodeURIComponent(tt.name || '')}`
  close()
  const ok = await copyText(text)
  toast(ok ? '已复制磁力链接' : '复制失败，请确认浏览器允许访问剪贴板', ok ? 'ok' : 'err')
}

function close() {
  view.menu.open = false
}
function run(fn: () => void) {
  close()
  fn()
}
function onDoc(e: Event) {
  if (!view.menu.open) return
  const el = e.target as HTMLElement | null
  if (el && el.closest && el.closest('.menu')) return
  close()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}
function onBlur() {
  close()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDoc, true)
  window.addEventListener('keydown', onKey)
  window.addEventListener('blur', onBlur)
  window.addEventListener('resize', onBlur)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDoc, true)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('blur', onBlur)
  window.removeEventListener('resize', onBlur)
})
</script>

<template>
  <div
    v-if="view.menu.open && (bulk ? targets.length > 0 : t)"
    ref="menuEl"
    class="menu glass"
    role="menu"
    :style="{ left: view.menu.x + 'px', top: view.menu.y + 'px' }"
    @wheel.stop
    @pointerdown.stop
  >
    <!-- 批量操作菜单 -->
    <template v-if="bulk">
      <div class="menu-sub">批量操作 · 已选 {{ targets.length }} 项</div>
      <button role="menuitem" @click="run(() => actStart(targets))">继续</button>
      <button role="menuitem" @click="run(() => actForceStart(targets))">强制继续</button>
      <button role="menuitem" @click="run(() => actStop(targets))">暂停</button>
      <button role="menuitem" @click="run(() => actRecheck(targets))">强制重新校验</button>
      <button role="menuitem" @click="run(() => actReannounce(targets))">强制重新汇报</button>
      <div class="menu-sep"></div>
      <div class="menu-sub">队列</div>
      <div class="menu-grid">
        <button role="menuitem" @click="run(() => actQueue('top', targets))">移至顶部</button>
        <button role="menuitem" @click="run(() => actQueue('increase', targets))">上移</button>
        <button role="menuitem" @click="run(() => actQueue('decrease', targets))">下移</button>
        <button role="menuitem" @click="run(() => actQueue('bottom', targets))">移至底部</button>
      </div>
      <div class="menu-sep"></div>
      <button role="menuitem" @click="run(() => actOpenLimits(targets, 'speed'))">限速…</button>
      <button role="menuitem" @click="run(() => actOpenLimits(targets, 'share'))">做种限制…</button>
      <button role="menuitem" @click="run(() => actSetLocation(targets))">设置位置…</button>
      <button role="menuitem" @click="run(() => actOpenCategory(targets))">分类…</button>
      <button role="menuitem" @click="run(() => actOpenTags(targets))">标签…</button>
      <div class="menu-sep"></div>
      <button role="menuitem" class="danger" @click="run(() => askDelete(targets))">删除…</button>
    </template>

    <!-- 单任务菜单 -->
    <template v-else-if="t">
      <button role="menuitem" @click="run(() => openDetail(t!.hash))">查看详情</button>
      <button v-if="info.canStart" role="menuitem" @click="run(() => actStart([h()]))">继续</button>
      <button v-else role="menuitem" @click="run(() => actStop([h()]))">暂停</button>
      <button role="menuitem" :class="{ checked: t.force_start }" @click="run(() => actToggleForceStart(t!))">
        强制继续<em v-if="t.force_start" class="tick">✓</em>
      </button>
      <button role="menuitem" @click="run(() => actRecheck([h()]))">强制重新校验</button>
      <button role="menuitem" @click="run(() => actReannounce([h()]))">强制重新汇报</button>

      <div class="menu-sep"></div>
      <div class="menu-sub">队列</div>
      <div class="menu-grid">
        <button role="menuitem" @click="run(() => actQueue('top', [h()]))">移至顶部</button>
        <button role="menuitem" @click="run(() => actQueue('increase', [h()]))">上移</button>
        <button role="menuitem" @click="run(() => actQueue('decrease', [h()]))">下移</button>
        <button role="menuitem" @click="run(() => actQueue('bottom', [h()]))">移至底部</button>
      </div>
      <button role="menuitem" :class="{ checked: t.seq_dl }" @click="run(() => actToggleSequential(t!))">
        顺序下载<em v-if="t.seq_dl" class="tick">✓</em>
      </button>
      <button role="menuitem" :class="{ checked: t.super_seeding }" @click="run(() => actToggleSuperSeeding(t!))">
        超级做种<em v-if="t.super_seeding" class="tick">✓</em>
      </button>
      <button role="menuitem" :class="{ checked: t.auto_tmm }" @click="run(() => actToggleAutoTMM(t!))">
        自动 Torrent 管理<em v-if="t.auto_tmm" class="tick">✓</em>
      </button>

      <div class="menu-sep"></div>
      <button role="menuitem" @click="run(() => actOpenLimits([h()], 'speed'))">限速…</button>
      <button role="menuitem" @click="run(() => actOpenLimits([h()], 'share'))">做种限制…</button>
      <button role="menuitem" @click="run(() => actRename(h()))">重命名…</button>
      <button role="menuitem" @click="run(() => actSetLocation([h()]))">设置位置…</button>
      <button role="menuitem" @click="run(() => actOpenCategory([h()]))">分类…</button>
      <button role="menuitem" @click="run(() => actOpenTags([h()]))">标签…</button>

      <div class="menu-sep"></div>
      <button role="menuitem" @click="copyMagnet">复制磁力链接</button>
      <button role="menuitem" @click="run(() => actExportTorrent(h()))">导出 .torrent</button>
      <button role="menuitem" @click="run(() => selection.add(h()))">选择此项</button>
      <div class="menu-sep"></div>
      <button role="menuitem" class="danger" @click="run(() => askDelete([h()]))">删除…</button>
    </template>
  </div>
</template>

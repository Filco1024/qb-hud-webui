<script setup lang="ts">
import { computed } from 'vue'
import {
  categoryCounts,
  categoryList,
  dialogs,
  doLogout,
  filter,
  session,
  STATUS_GROUPS,
  statusCounts,
  syncState,
  tagCounts,
  view,
} from '../store'
import { colorFor } from '../format'
import Icon from './Icon.vue'
import type { StatusFilter } from '../store'

// 使用 store 中统一维护的完整状态列表（含停滞/活动中/校验中/移动中/排队/获取元数据/丢失文件等），
// “其他”只在真的出现未识别状态时显示，保证各项数量能对上“全部”
const groups = computed(() => STATUS_GROUPS.filter((g) => g.key !== 'other' || statusCounts.value.other > 0))

// 空分类不展示（例如删光了任务的旧分类），避免侧栏出现“已认领 0”这类噪音；当前选中项始终保留
const visibleCats = computed(() =>
  categoryList.value.filter((c) => (categoryCounts.value[c.name] || 0) > 0 || filter.category === c.name)
)

const tagList = computed(() =>
  Object.entries(tagCounts.value)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
)

function groupOn(k: StatusFilter) {
  return filter.status === k && !filter.category && !filter.tag
}

function clickGroup(k: StatusFilter) {
  filter.status = k
  filter.category = ''
  filter.tag = ''
}

function clickCategory(name: string) {
  const on = filter.category === name
  filter.category = on ? '' : name
  filter.tag = ''
  filter.status = 'all'
}

function clickTag(name: string) {
  const on = filter.tag === name
  filter.tag = on ? '' : name
  filter.category = ''
  filter.status = 'all'
}

const syncText = computed(() => {
  switch (syncState.value) {
    case 'ok':
      return '已同步'
    case 'retry':
      return '重连中…'
    case 'offline':
      return '连接中断'
    default:
      return '同步中…'
  }
})
</script>

<template>
  <aside class="sidebar glass">
    <div class="brand">
      <div class="brand-mark">qB</div>
      <div>
        <div class="brand-name">qBittorrent</div>
        <div class="brand-sub">控制台</div>
      </div>
    </div>

    <button class="add-btn" @click="view.addOpen = true">
      <Icon name="plus" :size="14" />
      添加种子
    </button>

    <div class="nav-scroll">
      <div class="nav-title">任务</div>
      <div class="nav">
        <button v-for="g in groups" :key="g.key" class="nav-item" :class="{ on: groupOn(g.key) }" :title="g.hint" @click="clickGroup(g.key)">
          <span class="dot" :style="{ background: g.color }"></span>
          <span class="ellipsis">{{ g.label }}</span>
          <span class="cnt">{{ statusCounts[g.key] }}</span>
        </button>
      </div>

      <div class="nav-title">分类</div>
      <div class="nav">
        <button
          v-for="c in visibleCats"
          :key="c.name"
          class="nav-item"
          :class="{ on: filter.category === c.name }"
          @click="clickCategory(c.name)"
        >
          <span class="dot" :style="{ background: colorFor(c.name) }"></span>
          <span class="ellipsis">{{ c.name }}</span>
          <span class="cnt">{{ categoryCounts[c.name] || 0 }}</span>
        </button>
        <button class="nav-item" title="新建、编辑或移除分类" @click="dialogs.category = { mode: 'manage' }">
          <span class="hash">＋</span>
          <span class="ellipsis">管理分类…</span>
        </button>
      </div>

      <template v-if="tagList.length">
        <div class="nav-title">标签</div>
        <div class="nav">
          <button
            v-for="tg in tagList"
            :key="tg.name"
            class="nav-item"
            :class="{ on: filter.tag === tg.name }"
            @click="clickTag(tg.name)"
          >
            <span class="hash">#</span>
            <span class="ellipsis">{{ tg.name }}</span>
            <span class="cnt">{{ tg.count }}</span>
          </button>
        </div>
      </template>
    </div>

    <div class="side-foot">
      <div class="foot-row foot-tools">
        <button class="pill-btn sm" title="统计" @click="dialogs.info = { tab: 'stats' }">统计</button>
        <button class="pill-btn sm" title="执行日志" @click="dialogs.info = { tab: 'log' }">日志</button>
        <button class="pill-btn sm" title="RSS 订阅" @click="dialogs.rss = true">RSS</button>
        <button class="pill-btn sm" title="搜索（需搜索插件）" @click="dialogs.search = true">搜索</button>
        <button class="pill-btn sm" title="界面外观（主题 / 密度 / 动效）" @click="dialogs.uiPrefs = true">外观</button>
      </div>
      <div class="foot-row">
        <span class="sync-state" :class="syncState"><i class="dot"></i>{{ syncText }}</span>
        <button class="pill-btn sm" title="选项" @click="dialogs.settings = true">选项</button>
        <button class="logout-btn" title="退出登录" @click="doLogout">
          <Icon name="exit" :size="13" :sw="1.9" />
          退出
        </button>
      </div>
      <div class="ver">{{ session.version || 'qBittorrent' }} · API {{ session.apiVersion || '—' }}</div>
    </div>
  </aside>
</template>

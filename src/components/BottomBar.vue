<script setup lang="ts">
import { computed } from 'vue'
import { selection, ui, view, filter } from '../store'
import { actForceStart, actStart, actStop, askDelete } from '../actions'
import Icon from './Icon.vue'

function openBulkMenu() {
  view.menu = { open: true, hash: '', bulk: true, x: 12, y: 90 }
}

function top() {
  const el = document.querySelector('.m-list')
  if (el) el.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>

<template>
  <div class="m-bottom glass">
    <template v-if="selection.size === 0">
      <button class="btab on" title="回到顶部" aria-label="回到顶部" @click="top">
        <Icon name="top" :size="18" />
        <span>顶部</span>
      </button>
      <button class="fab" aria-label="添加种子" @click="view.addOpen = true">+</button>
      <button class="btab" :class="{ on: !!(filter.category || filter.tag) }" @click="ui.filtersOpen = true">
        <Icon name="filter" :size="18" />
        <span>筛选</span>
      </button>
    </template>

    <template v-else>
      <span class="sel-count">已选 {{ selection.size }} 项</span>
      <span class="spacer"></span>
      <button class="pill-btn" @click="actStart([...selection])">继续</button>
      <button class="pill-btn" @click="actForceStart([...selection])">强制继续</button>
      <button class="pill-btn" @click="actStop([...selection])">暂停</button>
      <button class="pill-btn danger" @click="askDelete([...selection])">删除</button>
      <button class="icon-btn" aria-label="更多批量操作" title="更多批量操作" @click="openBulkMenu">
        <Icon name="dots" :size="16" />
      </button>
      <button class="icon-btn" aria-label="取消选择" @click="selection.clear()">
        <Icon name="close" :size="16" />
      </button>
    </template>
  </div>
</template>

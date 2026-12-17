<script setup lang="ts">
import { computed } from 'vue'
import { categoryCounts, categoryList, dialogs, filter, sort, STATUS_GROUPS, statusCounts, tagCounts, ui } from '../store'
import { colorFor } from '../format'
import { actOpenCategoryManage, actStartAll, actStopAll } from '../actions'

const cats = computed(() =>
  categoryList.value.filter((c) => (categoryCounts.value[c.name] || 0) > 0 || filter.category === c.name)
)

const tagList = computed(() =>
  Object.entries(tagCounts.value)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
)

function pickCat(name: string) {
  filter.category = filter.category === name ? '' : name
  filter.tag = ''
  filter.status = 'all'
}
function pickTag(name: string) {
  filter.tag = filter.tag === name ? '' : name
  filter.category = ''
  filter.status = 'all'
}
function reset() {
  filter.status = 'all'
  filter.category = ''
  filter.tag = ''
  filter.query = ''
  sort.by = 'added_on'
  sort.dir = 'desc'
}
</script>

<template>
  <div class="modal-scrim align-bottom" @click.self="ui.filtersOpen = false">
    <div class="modal glass" role="dialog" aria-modal="true" aria-label="筛选与排序">
      <div class="sheet-grab"></div>
      <h3>筛选与排序</h3>
      <div class="m-status-row">
        <label for="m-status" class="muted small">状态</label>
        <select id="m-status" class="mini-select" :value="filter.status" @change="filter.status = ($event.target as HTMLSelectElement).value as any">
          <option v-for="g in STATUS_GROUPS.filter((x) => x.key !== 'other' || statusCounts.other > 0)" :key="g.key" :value="g.key">{{ g.label }}</option>
        </select>
      </div>
      <div class="m-all-row">
        <button class="pill-btn" @click="actStartAll">全部继续</button>
        <button class="pill-btn" @click="actStopAll">全部暂停</button>
        <button class="pill-btn" @click="ui.filtersOpen = false; actOpenCategoryManage()">管理分类…</button>
        <button class="pill-btn" @click="ui.filtersOpen = false; dialogs.uiPrefs = true">外观…</button>
      </div>

      <div class="field">
        <label for="m-sort">排序方式</label>
        <div style="display: flex; gap: 8px">
          <select id="m-sort" v-model="sort.by" class="inp" style="flex: 1">
            <option value="added_on">添加时间</option>
            <option value="name">名称</option>
            <option value="progress">进度</option>
            <option value="dlspeed">下载速率</option>
            <option value="upspeed">上传速率</option>
            <option value="ratio">比例</option>
            <option value="size">大小</option>
            <option value="eta">剩余时间</option>
          </select>
          <button class="btn ghost" style="flex: none" @click="sort.dir = sort.dir === 'asc' ? 'desc' : 'asc'">
            {{ sort.dir === 'asc' ? '升序 ↑' : '降序 ↓' }}
          </button>
        </div>
      </div>

      <div class="field">
        <label>分类</label>
        <div class="chip-list">
          <button class="chip" :class="{ on: !filter.category }" @click="filter.category = ''; filter.status = 'all'">全部</button>
          <button
            v-for="c in cats"
            :key="c.name"
            class="chip"
            :class="{ on: filter.category === c.name }"
            @click="pickCat(c.name)"
          >
            <span class="dot" :style="{ background: colorFor(c.name) }"></span>{{ c.name }}
            <span class="cnt">{{ categoryCounts[c.name] || 0 }}</span>
          </button>
        </div>
      </div>

      <div v-if="tagList.length" class="field">
        <label>标签</label>
        <div class="chip-list">
          <button
            v-for="tg in tagList"
            :key="tg.name"
            class="chip"
            :class="{ on: filter.tag === tg.name }"
            @click="pickTag(tg.name)"
          >
            #{{ tg.name }} <span class="cnt">{{ tg.count }}</span>
          </button>
        </div>
      </div>

      <div class="modal-foot">
        <button class="btn ghost" @click="reset">重置筛选</button>
        <button class="btn primary" @click="ui.filtersOpen = false">完成</button>
      </div>
    </div>
  </div>
</template>

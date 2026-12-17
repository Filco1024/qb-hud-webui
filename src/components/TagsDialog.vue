<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as api from '../api'
import { dialogs, refreshNow, tagCounts, toast, torrents } from '../store'
import { splitTags } from '../format'

const targets = computed(() => dialogs.tags || [])
const allTags = computed(() =>
  Object.keys(tagCounts.value).sort((a, b) => a.localeCompare(b, 'zh-CN'))
)

const selected = ref<string[]>([])
const fresh = ref<string[]>([])
const newTag = ref('')
const busy = ref(false)
const err = ref('')

watch(
  () => dialogs.tags,
  (v) => {
    if (!v) return
    err.value = ''
    newTag.value = ''
    fresh.value = []
    // 初始选中的是“所有目标任务都带有”的标签
    const lists = v.map((h) => splitTags(torrents.get(h)?.tags))
    const common = lists.length ? lists[0].filter((tag) => lists.every((l) => l.includes(tag))) : []
    selected.value = [...common]
  },
  { immediate: true }
)

function toggle(tag: string) {
  const i = selected.value.indexOf(tag)
  if (i >= 0) selected.value.splice(i, 1)
  else selected.value.push(tag)
}

function addNew() {
  const parts = newTag.value
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (const t of parts) {
    if (!selected.value.includes(t)) selected.value.push(t)
    if (!allTags.value.includes(t) && !fresh.value.includes(t)) fresh.value.push(t)
  }
  newTag.value = ''
  err.value = ''
}

async function removeGlobal(tag: string) {
  busy.value = true
  err.value = ''
  try {
    await api.deleteTags(tag)
    selected.value = selected.value.filter((t) => t !== tag)
    fresh.value = fresh.value.filter((t) => t !== tag)
    toast(`已删除标签「${tag}」`, 'ok')
    refreshNow()
  } catch (e: any) {
    err.value = e?.message || '删除失败'
  } finally {
    busy.value = false
  }
}

async function save() {
  const hs = targets.value
  if (!hs.length) return
  if (selected.value.some((t) => t.includes(','))) {
    err.value = '标签中不能包含逗号'
    return
  }
  busy.value = true
  err.value = ''
  try {
    const toCreate = selected.value.filter((t) => !allTags.value.includes(t))
    if (toCreate.length) await api.createTags(toCreate.join(','))
    // 逐个标签对比哪些任务需要加、哪些需要去
    for (const tag of selected.value) {
      const missing = hs.filter((h) => !splitTags(torrents.get(h)?.tags).includes(tag))
      if (missing.length) await api.addTags(missing.join('|'), tag)
    }
    const currentAll = new Set(hs.flatMap((h) => splitTags(torrents.get(h)?.tags)))
    for (const tag of currentAll) {
      if (selected.value.includes(tag)) continue
      const having = hs.filter((h) => splitTags(torrents.get(h)?.tags).includes(tag))
      if (having.length) await api.removeTags(having.join('|'), tag)
    }
    toast('标签已更新', 'ok')
    dialogs.tags = null
    refreshNow()
  } catch (e: any) {
    err.value = e?.message || '保存失败'
  } finally {
    busy.value = false
  }
}

function close() {
  if (!busy.value) dialogs.tags = null
}
</script>

<template>
  <div v-if="dialogs.tags" class="modal-scrim align-bottom" @click.self="close">
    <div class="modal tags-modal" role="dialog" aria-modal="true" aria-label="设置标签">
      <div class="sheet-grab"></div>
      <h3>设置标签</h3>
      <p class="hint">为选中的 {{ targets.length }} 个任务设置标签（勾选 = 这些任务都加上该标签，取消勾选 = 移除）。</p>

      <div class="tag-list">
        <div v-if="!allTags.length && !fresh.length" class="d-skel">还没有标签，在下方输入新标签名称。</div>
        <div v-for="tag in [...allTags, ...fresh]" :key="tag" class="tag-item">
          <label class="check tag-check">
            <input type="checkbox" :checked="selected.includes(tag)" :disabled="busy" @change="toggle(tag)" />
            <span>#{{ tag }}</span>
            <span class="muted small">{{ tagCounts[tag] || 0 }} 个任务</span>
          </label>
          <button v-if="allTags.includes(tag)" class="icon-btn tag-del" :disabled="busy" :title="`从所有任务移除并删除标签「${tag}」`" @click="removeGlobal(tag)">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </div>

      <div class="tag-add-row">
        <input v-model="newTag" class="inp" placeholder="新标签，多个用逗号分隔" aria-label="新标签" @keydown.enter.prevent="addNew" />
        <button type="button" class="btn ghost" :disabled="!newTag.trim()" @click="addNew">添加</button>
      </div>

      <div v-if="err" class="login-err" role="alert">{{ err }}</div>
      <div class="modal-foot">
        <button type="button" class="btn ghost" :disabled="busy" @click="close">取消</button>
        <button type="button" class="btn primary" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存' }}</button>
      </div>
    </div>
  </div>
</template>

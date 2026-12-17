<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as api from '../api'
import { categoryCounts, categoryList, dialogs, filter, refreshNow, toast } from '../store'

const cfg = computed(() => dialogs.category)
const assignHashes = computed(() => (cfg.value?.mode === 'assign' ? cfg.value.hashes : []))

const name = ref('')
const path = ref('')
const editing = ref<string | null>(null)
const adding = ref(false)
const busy = ref(false)
const err = ref('')

function resetForm() {
  adding.value = false
  editing.value = null
  name.value = ''
  path.value = ''
  err.value = ''
}

watch(
  () => dialogs.category,
  (v) => {
    if (v) resetForm()
  },
  { immediate: true }
)

function startAdd() {
  resetForm()
  adding.value = true
}

function startEdit(c: { name: string; savePath?: string }) {
  adding.value = false
  editing.value = c.name
  name.value = c.name
  path.value = c.savePath || ''
  err.value = ''
}

async function save() {
  const n = name.value.trim()
  const p = path.value.trim()
  if (!n) {
    err.value = '请输入分类名称'
    return
  }
  busy.value = true
  err.value = ''
  try {
    if (adding.value) {
      await api.createCategory(n, p)
      toast(`已创建分类「${n}」`, 'ok')
    } else if (editing.value) {
      await api.editCategory(editing.value, p)
      toast('已保存分类设置', 'ok')
    }
    resetForm()
    refreshNow()
  } catch (e: any) {
    err.value = e?.message || '保存失败'
  } finally {
    busy.value = false
  }
}

async function remove(c: string) {
  busy.value = true
  err.value = ''
  try {
    await api.removeCategories(c)
    if (filter.category === c) filter.category = ''
    if (editing.value === c) resetForm()
    toast(`已移除分类「${c}」，其中的任务变为未分类`, 'ok')
    refreshNow()
  } catch (e: any) {
    err.value = e?.message || '移除失败'
  } finally {
    busy.value = false
  }
}

async function assign(category: string) {
  const hs = assignHashes.value
  if (!hs.length) return
  busy.value = true
  err.value = ''
  try {
    await api.setCategory(hs.join('|'), category)
    toast(category ? `已设置为分类「${category}」` : '已设为未分类', 'ok')
    dialogs.category = null
    refreshNow()
  } catch (e: any) {
    err.value = e?.message || '设置失败'
  } finally {
    busy.value = false
  }
}

function close() {
  if (!busy.value) dialogs.category = null
}
</script>

<template>
  <div v-if="cfg" class="modal-scrim align-bottom" @click.self="close">
    <div class="modal cat-modal" role="dialog" aria-modal="true" :aria-label="assignHashes.length ? '设置分类' : '管理分类'">
      <div class="sheet-grab"></div>
      <template v-if="assignHashes.length">
        <h3>设置分类</h3>
        <p class="hint">将选中的 {{ assignHashes.length }} 个任务归入某个分类；分类的保存路径规则以 qBittorrent 中该分类的设置为准。</p>
        <div class="chip-list" role="listbox">
          <button class="chip" :disabled="busy" @click="assign('')">未分类</button>
          <button v-for="c in categoryList" :key="c.name" class="chip" :disabled="busy" @click="assign(c.name)">
            {{ c.name }}<span class="cnt">{{ categoryCounts[c.name] || 0 }}</span>
          </button>
          <button class="chip" :disabled="busy" @click="dialogs.category = { mode: 'manage' }">管理分类…</button>
        </div>
        <div v-if="err" class="login-err" role="alert">{{ err }}</div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" :disabled="busy" @click="close">取消</button>
        </div>
      </template>

      <template v-else>
        <h3>管理分类</h3>
        <p class="hint">分类用于分组任务并可指定各自的保存路径；修改保存路径不会自动移动已有文件。</p>
        <div class="cat-list">
          <div v-if="!categoryList.length" class="d-skel">还没有分类，点下方“新建分类”创建一个。</div>
          <div v-for="c in categoryList" :key="c.name" class="cat-row">
            <div class="cat-info">
              <div class="cat-name">{{ c.name }}<span class="cnt">{{ categoryCounts[c.name] || 0 }} 个任务</span></div>
              <div class="cat-path mono">{{ c.savePath || '（使用默认保存路径）' }}</div>
            </div>
            <button class="pill-btn sm" :disabled="busy" @click="startEdit(c)">编辑</button>
            <button class="pill-btn sm danger" :disabled="busy" @click="remove(c.name)">移除</button>
          </div>
        </div>

        <form v-if="adding || editing" class="cat-form" @submit.prevent="save">
          <div class="speed-sec-title">{{ adding ? '新建分类' : `编辑「${editing}」的保存路径` }}</div>
          <div class="field">
            <label for="cat-name">分类名称</label>
            <input id="cat-name" v-model="name" class="inp" :disabled="!!editing" placeholder="例如 电影 / 剧集 / 系统镜像" autocomplete="off" />
          </div>
          <div class="field">
            <label for="cat-path">保存路径（可留空，跟随默认）</label>
            <input id="cat-path" v-model="path" class="inp" placeholder="例如 D:\\Downloads\\电影" spellcheck="false" autocomplete="off" />
          </div>
          <div v-if="err" class="login-err" role="alert">{{ err }}</div>
          <div class="modal-foot">
            <button type="button" class="btn ghost" :disabled="busy" @click="resetForm">取消</button>
            <button type="submit" class="btn primary" :disabled="busy">{{ adding ? '创建' : '保存' }}</button>
          </div>
        </form>

        <div v-else class="modal-foot cat-foot">
          <button type="button" class="btn ghost" @click="close">关闭</button>
          <button type="button" class="btn primary" @click="startAdd">新建分类</button>
        </div>
        <div v-if="!adding && !editing && err" class="login-err" role="alert">{{ err }}</div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import * as api from '../api'
import { loadPrefs, prefs, refreshNow, server, toast, ui } from '../store'
import { actToggleAlt } from '../actions'

const altDl = ref('0')
const altUp = ref('0')
const dl = ref('0')
const up = ref('0')
const saving = ref(false)
const err = ref('')
const firstInput = ref<HTMLInputElement | null>(null)

function kb(bytes: number): string {
  return String(Math.max(0, Math.round((bytes || 0) / 1024)))
}

function syncFromPrefs() {
  altDl.value = kb(prefs.alt_dl_limit)
  altUp.value = kb(prefs.alt_up_limit)
  dl.value = kb(prefs.dl_limit)
  up.value = kb(prefs.up_limit)
}

function parseKb(s: string): number | null {
  const t = String(s).trim()
  if (t === '') return 0
  if (!/^\d+$/.test(t)) return null
  const n = parseInt(t, 10)
  if (!isFinite(n) || n > 100000000) return null
  return n
}

function close() {
  if (!saving.value) ui.speedOpen = false
}

watch(
  () => ui.speedOpen,
  async (open) => {
    if (!open) return
    syncFromPrefs()
    err.value = ''
    // 极少数情况下偏好设置还没拉到（比如刚进入就点开），补拉一次
    if (!prefs.loaded) {
      await loadPrefs()
      syncFromPrefs()
    }
    await nextTick()
    firstInput.value?.focus()
  },
  { immediate: true }
)

async function save() {
  const a = parseKb(altDl.value)
  const b = parseKb(altUp.value)
  const c = parseKb(dl.value)
  const d = parseKb(up.value)
  if (a === null || b === null || c === null || d === null) {
    err.value = '请输入非负整数（单位 KB/s，0 表示不限速）'
    return
  }
  saving.value = true
  err.value = ''
  try {
    await api.setPreferences({
      alt_dl_limit: a * 1024,
      alt_up_limit: b * 1024,
      dl_limit: c * 1024,
      up_limit: d * 1024,
    })
    await loadPrefs()
    toast('速度限制已保存', 'ok')
    saving.value = false
    ui.speedOpen = false
    refreshNow()
  } catch (e: any) {
    saving.value = false
    err.value = e?.message || '保存失败'
  }
}
</script>

<template>
  <div class="modal-scrim align-bottom" @click.self="close">
    <form class="modal speed-modal" role="dialog" aria-modal="true" aria-label="速度限制" @submit.prevent="save">
      <div class="sheet-grab"></div>
      <h3>速度限制</h3>
      <p class="hint">单位 KB/s，填 0 表示不限速。备用限速用于临时降速（看视频、打游戏时一键切换）。</p>

      <div class="speed-switch-row">
        <div>
          <div class="ss-title">备用限速</div>
          <div class="ss-sub">{{ server.use_alt_speed_limits ? '当前已开启，正在使用下面的备用限速' : '当前已关闭，使用普通限速' }}</div>
        </div>
        <button
          type="button"
          class="switch"
          :class="{ on: server.use_alt_speed_limits }"
          role="switch"
          :aria-checked="server.use_alt_speed_limits"
          aria-label="切换备用限速"
          @click="actToggleAlt"
        >
          <i></i>
        </button>
      </div>

      <div class="speed-sec-title">备用限速</div>
      <div class="field-row">
        <div class="field">
          <label for="sl-ad">下载上限</label>
          <div class="unit-inp">
            <input id="sl-ad" ref="firstInput" v-model="altDl" class="inp" inputmode="numeric" autocomplete="off" />
            <span>KB/s</span>
          </div>
        </div>
        <div class="field">
          <label for="sl-au">上传上限</label>
          <div class="unit-inp">
            <input id="sl-au" v-model="altUp" class="inp" inputmode="numeric" autocomplete="off" />
            <span>KB/s</span>
          </div>
        </div>
      </div>

      <div class="speed-sec-title">普通限速</div>
      <div class="field-row">
        <div class="field">
          <label for="sl-nd">下载上限</label>
          <div class="unit-inp">
            <input id="sl-nd" v-model="dl" class="inp" inputmode="numeric" autocomplete="off" />
            <span>KB/s</span>
          </div>
        </div>
        <div class="field">
          <label for="sl-nu">上传上限</label>
          <div class="unit-inp">
            <input id="sl-nu" v-model="up" class="inp" inputmode="numeric" autocomplete="off" />
            <span>KB/s</span>
          </div>
        </div>
      </div>

      <div v-if="err" class="login-err" role="alert">{{ err }}</div>

      <div class="modal-foot">
        <button type="button" class="btn ghost" :disabled="saving" @click="close">取消</button>
        <button type="submit" class="btn primary" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
      </div>
    </form>
  </div>
</template>

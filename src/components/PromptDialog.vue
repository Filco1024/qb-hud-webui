<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { promptState } from '../store'

const err = ref('')
const busy = ref(false)
const input = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)

watch(
  () => promptState.open,
  async (o) => {
    if (!o) return
    err.value = ''
    busy.value = false
    await nextTick()
    input.value?.focus()
    const el = input.value as HTMLInputElement | null
    if (el && typeof el.select === 'function' && !promptState.multiline) el.select()
  },
  { immediate: true }
)

function close() {
  if (!busy.value) promptState.open = false
}

async function submit() {
  const v = promptState.value.trim()
  const msg = promptState.validate ? promptState.validate(v) : null
  if (msg) {
    err.value = msg
    return
  }
  busy.value = true
  err.value = ''
  try {
    await promptState.onSubmit?.(v)
    busy.value = false
    promptState.open = false
  } catch (e: any) {
    busy.value = false
    err.value = e?.message || '操作失败'
  }
}
</script>

<template>
  <div v-if="promptState.open" class="modal-scrim" @click.self="close">
    <form class="modal" role="dialog" aria-modal="true" :aria-label="promptState.title" @submit.prevent="submit">
      <div class="sheet-grab"></div>
      <h3>{{ promptState.title }}</h3>
      <p v-if="promptState.hint" class="hint">{{ promptState.hint }}</p>
      <div class="field">
        <label v-if="promptState.label" for="pr-input">{{ promptState.label }}</label>
        <textarea
          v-if="promptState.multiline"
          id="pr-input"
          ref="input"
          v-model="promptState.value"
          class="inp"
          rows="4"
          :placeholder="promptState.placeholder"
          spellcheck="false"
        />
        <input
          v-else
          id="pr-input"
          ref="input"
          v-model="promptState.value"
          class="inp"
          :placeholder="promptState.placeholder"
          spellcheck="false"
          autocomplete="off"
        />
      </div>
      <div v-if="err" class="login-err" role="alert">{{ err }}</div>
      <div class="modal-foot">
        <button type="button" class="btn ghost" :disabled="busy" @click="close">取消</button>
        <button type="submit" class="btn primary" :disabled="busy">{{ busy ? '处理中…' : promptState.confirmText }}</button>
      </div>
    </form>
  </div>
</template>

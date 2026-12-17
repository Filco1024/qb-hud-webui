<script setup lang="ts">
import { ref, watch } from 'vue'
import { view } from '../store'
import { actDelete, actRecheckConfirmed } from '../actions'

const deleteFiles = ref(false)

watch(
  () => view.confirm.open,
  (o) => {
    if (o) deleteFiles.value = false
  }
)

function cancel() {
  view.confirm.open = false
}

async function confirm() {
  const hashes = [...view.confirm.hashes]
  const mode = view.confirm.mode
  view.confirm.open = false
  if (mode === 'recheck') await actRecheckConfirmed(hashes)
  else await actDelete(hashes, deleteFiles.value)
}
</script>

<template>
  <div class="modal-scrim" @click.self="cancel">
    <div class="modal glass" style="max-width: 400px" role="alertdialog" aria-modal="true" :aria-label="view.confirm.mode === 'recheck' ? '强制重新校验确认' : '删除确认'">
      <template v-if="view.confirm.mode === 'recheck'">
        <h3>强制重新校验 {{ view.confirm.count }} 个任务？</h3>
        <p class="hint">qBittorrent 会重新读取并校验已下载的数据，可能需要较长时间，完成后继续做种/下载。</p>
        <div class="modal-foot">
          <button class="btn ghost" @click="cancel">取消</button>
          <button class="btn primary" @click="confirm">强制重新校验</button>
        </div>
      </template>
      <template v-else>
        <h3>删除 {{ view.confirm.count }} 个任务？</h3>
        <p class="hint">任务会从列表中移除，此操作不可撤销。</p>
        <label class="check">
          <input v-model="deleteFiles" type="checkbox" />
          同时删除已下载的文件
        </label>
        <div class="modal-foot">
          <button class="btn ghost" @click="cancel">取消</button>
          <button class="btn danger" @click="confirm">删除</button>
        </div>
      </template>
    </div>
  </div>
</template>

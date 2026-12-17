<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ pieces: number[] }>()
const MAX_BINS = 260

const bins = computed(() => {
  const n = props.pieces.length
  if (!n) return [] as string[]
  const step = Math.max(1, Math.ceil(n / MAX_BINS))
  const out: string[] = []
  for (let i = 0; i < n; i += step) {
    let done = 0
    let dl = 0
    let total = 0
    for (let j = i; j < Math.min(n, i + step); j++) {
      total++
      const s = props.pieces[j]
      // qBittorrent WebAPI：0 = 未下载，1 = 正在下载，2 = 已下载
      if (s === 2) done++
      else if (s === 1) dl++
    }
    out.push(done === total ? 'ps-done' : done > 0 || dl > 0 ? 'ps-part' : 'ps-none')
  }
  return out
})

const counts = computed(() => {
  let done = 0
  let dl = 0
  for (const s of props.pieces) {
    if (s === 2) done++
    else if (s === 1) dl++
  }
  return { done, dl, total: props.pieces.length }
})

defineExpose({ counts })
</script>

<template>
  <div>
    <div v-if="!bins.length" class="mut" style="font-size:12px">暂无分片数据</div>
    <template v-else>
      <svg class="piece-strip" :viewBox="`0 0 ${bins.length * 3} 12`" preserveAspectRatio="none" role="img" aria-label="分片状态分布">
        <rect v-for="(c, i) in bins" :key="i" :x="i * 3" y="0" width="2.4" height="12" rx="0.8" :class="c" />
      </svg>
      <div class="legend">
        <span><i style="background: var(--c-dl)"></i>已下载 {{ counts.done }} / {{ counts.total }} 片</span>
        <span><i style="background: var(--c-amber)"></i>部分已下载{{ counts.dl ? `（${counts.dl} 片正在下载）` : '' }}</span>
        <span><i style="background: var(--track)"></i>未下载</span>
      </div>
    </template>
  </div>
</template>

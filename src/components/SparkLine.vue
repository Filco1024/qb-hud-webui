<script setup lang="ts">
import { computed } from 'vue'

interface Series {
  values: number[]
  color: string
}

const props = withDefaults(
  defineProps<{
    series: Series[]
    height?: number
    capacity?: number
    area?: boolean
  }>(),
  { height: 24, area: false }
)

const W = 100

function buildPath(values: number[], close: boolean): string {
  // 波形始终铺满可用宽度：样本不足容量时按实际样本数拉伸，样本到齐后自然成为滚动的历史曲线
  const cap = Math.max(values.length, 2)
  const h = props.height
  const n = values.length
  if (!n) return ''
  let max = 0
  for (const v of values) if (v > max) max = v
  if (max <= 0) max = 1
  max *= 1.15
  const denom = Math.max(1, cap - 1)
  if (n === 1) {
    const y = h - 1.5 - (values[0] / max) * (h - 3.5)
    const cx = W / 2
    return close ? `M0 ${h} L0 ${y.toFixed(2)} L${W} ${y.toFixed(2)} L${W} ${h} Z` : `M${cx - 0.5} ${y.toFixed(2)} L${cx + 0.5} ${y.toFixed(2)}`
  }
  let d = ''
  for (let i = 0; i < n; i++) {
    const x = (i / denom) * W
    const y = h - 1.5 - (values[i] / max) * (h - 3.5)
    d += `${i === 0 ? 'M' : ' L'}${x.toFixed(2)} ${y.toFixed(2)}`
  }
  if (close) {
    d += ` L${W} ${h} L0 ${h} Z`
  }
  return d
}

const paths = computed(() =>
  props.series.map((s) => {
    // 全程为 0 的序列（暂停、做种空闲等）画成一条贴底的淡灰基线，避免出现抢眼的彩色平线
    const idle = s.values.length === 0 || s.values.every((v) => !v)
    return {
      line: buildPath(s.values, false),
      area: props.area && !idle ? buildPath(s.values, true) : '',
      color: idle ? 'var(--line-strong)' : s.color,
      idle,
    }
  })
)
</script>

<template>
  <svg
    class="spark-svg"
    :viewBox="`0 0 ${W} ${height}`"
    :style="{ height: height + 'px' }"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <template v-for="(p, i) in paths" :key="i">
      <path v-if="area && p.area" :d="p.area" :fill="p.color" opacity="0.15" />
      <path
        v-if="p.line"
        :d="p.line"
        fill="none"
        :stroke="p.color"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        vector-effect="non-scaling-stroke"
      />
    </template>
  </svg>
</template>

<style scoped>
.spark-svg {
  display: block;
  width: 100%;
  overflow: visible;
}
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { HISTORY, speedHist, tick, ui } from '../store'

const cvs = ref<HTMLCanvasElement | null>(null)
let ro: ResizeObserver | null = null
let raf = 0

function rgba(hex: string, a: number): string {
  const m = hex.replace('#', '').trim()
  if (m.length === 6) {
    const r = parseInt(m.slice(0, 2), 16)
    const g = parseInt(m.slice(2, 4), 16)
    const b = parseInt(m.slice(4, 6), 16)
    return `rgba(${r},${g},${b},${a})`
  }
  if (m.length === 3) {
    const r = parseInt(m[0] + m[0], 16)
    const g = parseInt(m[1] + m[1], 16)
    const b = parseInt(m[2] + m[2], 16)
    return `rgba(${r},${g},${b},${a})`
  }
  return `rgba(59,108,240,${a})`
}

function draw() {
  const c = cvs.value
  if (!c || ui.lite) return
  const w = c.clientWidth
  const h = c.clientHeight
  if (!w || !h) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr)
    c.height = Math.round(h * dpr)
  }
  const ctx = c.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  const styles = getComputedStyle(document.documentElement)
  const colDl = styles.getPropertyValue('--c-dl').trim() || '#3b6cf0'
  const colUp = styles.getPropertyValue('--c-teal').trim() || '#0e9384'
  const dl = speedHist.dl
  const up = speedHist.up
  let max = 1
  for (const v of dl) if (v > max) max = v
  for (const v of up) if (v > max) max = v

  const area = (arr: number[], color: string, baseY: number, amp: number, withFill: boolean) => {
    const n = arr.length
    if (n < 2) return
    const off = HISTORY - n
    const denom = HISTORY - 1
    const px = (i: number) => ((off + i) / denom) * w
    const py = (v: number) => baseY - (v / max) * amp

    if (withFill) {
      ctx.beginPath()
      for (let i = 0; i < n; i++) {
        const x = px(i)
        const y = py(arr[i])
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.lineTo(w, h)
      ctx.lineTo(px(0), h)
      ctx.closePath()
      const g = ctx.createLinearGradient(0, baseY - amp, 0, h)
      const m = color.match(/^#([0-9a-fA-F]{6})$/)
      const solid = m ? color : '#3b6cf0'
      g.addColorStop(0, rgba(solid, 0.32))
      g.addColorStop(1, rgba(solid, 0))
      ctx.fillStyle = g
      ctx.fill()
    }
    ctx.beginPath()
    for (let i = 0; i < n; i++) {
      const x = px(i)
      const y = py(arr[i])
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = rgba(color, 0.8)
    ctx.lineWidth = 2
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  area(dl, colDl, h * 0.95, h * 0.86, true)
  area(up, colUp, h * 0.99, h * 0.55, false)
}

function schedule() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(draw)
}

watch(tick, schedule)
watch(() => ui.lite, schedule)

onMounted(() => {
  schedule()
  ro = new ResizeObserver(schedule)
  if (cvs.value) ro.observe(cvs.value)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  ro?.disconnect()
})
</script>

<template>
  <canvas ref="cvs" class="backdrop-canvas" aria-hidden="true"></canvas>
</template>

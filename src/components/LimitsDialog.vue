<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as api from '../api'
import { dialogs, refreshNow, toast, torrents } from '../store'
import type { Torrent } from '../store'

const cfg = computed(() => dialogs.limits)
const isSpeed = computed(() => cfg.value?.mode === 'speed')

type Key = 'dl' | 'up' | 'ratio' | 'seed' | 'inactive'
const keys: Key[] = ['dl', 'up', 'ratio', 'seed', 'inactive']
const fields = ref<Record<Key, string>>({ dl: '', up: '', ratio: '', seed: '', inactive: '' })
const targets = ref<{ hash: string; v: Record<Key, string> }[]>([])
const init = ref<Record<Key, string>>({ dl: '', up: '', ratio: '', seed: '', inactive: '' })
const mixed = ref<Record<Key, boolean>>({ dl: false, up: false, ratio: false, seed: false, inactive: false })
const busy = ref(false)
const err = ref('')

function valOf(k: Key, t: Torrent | undefined): string {
  if (!t) return ''
  if (k === 'dl') return String(t.dl_limit && t.dl_limit > 0 ? Math.round(t.dl_limit / 1024) : 0)
  if (k === 'up') return String(t.up_limit && t.up_limit > 0 ? Math.round(t.up_limit / 1024) : 0)
  if (k === 'ratio') return String(t.ratio_limit ?? -2)
  if (k === 'seed') return String(t.seeding_time_limit ?? -2)
  return String(t.inactive_seeding_time_limit ?? -2)
}

watch(
  () => dialogs.limits,
  (v) => {
    if (!v) return
    err.value = ''
    const ts = v.hashes.map((h) => torrents.get(h))
    targets.value = v.hashes.map((h, idx) => {
      const t = ts[idx]
      return { hash: h, v: { dl: valOf('dl', t), up: valOf('up', t), ratio: valOf('ratio', t), seed: valOf('seed', t), inactive: valOf('inactive', t) } }
    })
    const f: Record<Key, string> = { dl: '', up: '', ratio: '', seed: '', inactive: '' }
    const ini: Record<Key, string> = { dl: '', up: '', ratio: '', seed: '', inactive: '' }
    const mx: Record<Key, boolean> = { dl: false, up: false, ratio: false, seed: false, inactive: false }
    for (const k of keys) {
      const vals = ts.map((t) => valOf(k, t))
      const allSame = vals.every((x) => x === vals[0])
      if (allSame) {
        f[k] = vals[0]
        ini[k] = vals[0]
      } else {
        // 多选且各任务值不同：留空显示“多个值”，不修改则不提交该字段
        f[k] = ''
        ini[k] = ''
        mx[k] = true
      }
    }
    fields.value = f
    init.value = ini
    mixed.value = mx
  },
  { immediate: true }
)

function clampIntText(s: string): string {
  return s.trim()
}

async function save() {
  const v = cfg.value
  if (!v) return
  err.value = ''
  const hashes = v.hashes.join('|')

  const readNonNeg = (k: Key, label: string): { changed: boolean; val: number } | { error: string } => {
    const raw = clampIntText(fields.value[k])
    if (raw === '') {
      if (mixed.value[k]) return { changed: false, val: 0 }
      return { error: `「${label}」不能为空` }
    }
    if (!/^\d+$/.test(raw)) return { error: `「${label}」请填非负整数（单位 KB/s，0 表示不限速）` }
    const val = parseInt(raw, 10)
    return { changed: raw !== init.value[k], val }
  }
  const readShare = (k: Key, label: string, allowFloat: boolean): { changed: boolean; val: number } | { error: string } => {
    const raw = clampIntText(fields.value[k])
    if (raw === '') {
      if (mixed.value[k]) return { changed: false, val: 0 }
      return { error: `「${label}」不能为空（-2 使用全局，-1 不限制，或填写数值）` }
    }
    const re = allowFloat ? /^-?\d+(\.\d+)?$/ : /^-?\d+$/
    if (!re.test(raw)) return { error: `「${label}」请填写数字（-2 使用全局，-1 不限制）` }
    const val = Number(raw)
    if (val < -2) return { error: `「${label}」只能填 -2（使用全局）、-1（不限制）或非负数` }
    return { changed: raw !== init.value[k], val }
  }

  busy.value = true
  try {
    if (v.mode === 'speed') {
      const d = readNonNeg('dl', '下载限速')
      const u = readNonNeg('up', '上传限速')
      if ('error' in d) throw new Error(d.error)
      if ('error' in u) throw new Error(u.error)
      if (!d.changed && !u.changed) {
        busy.value = false
        toast('没有修改任何限速', 'info')
        dialogs.limits = null
        return
      }
      // 只提交被修改的项，避免用第一个任务的值覆盖其他选中任务
      if (d.changed) await api.setDownloadLimit(hashes, d.val > 0 ? d.val * 1024 : -1)
      if (u.changed) await api.setUploadLimit(hashes, u.val > 0 ? u.val * 1024 : -1)
      toast('已保存任务限速', 'ok')
    } else {
      const r = readShare('ratio', '分享率限制', true)
      const s = readShare('seed', '做种时间限制', false)
      const i = readShare('inactive', '非活跃做种时间限制', false)
      if ('error' in r) throw new Error(r.error)
      if ('error' in s) throw new Error(s.error)
      if ('error' in i) throw new Error(i.error)
      if (!r.changed && !s.changed && !i.changed) {
        busy.value = false
        toast('没有修改任何做种限制', 'info')
        dialogs.limits = null
        return
      }
      // 未修改的项用每个任务当前自己的值补全（而不是第一个任务的值），再按“最终三值相同”分组提交，
      // 既避免把其他任务未改的限制覆盖成第一个任务的值，也不依赖后端“只传部分参数”的行为
      const groups = new Map<string, { triple: { ratioLimit: number; seedingTimeLimit: number; inactiveSeedingTimeLimit: number }; hashes: string[] }>()
      for (const tgt of targets.value) {
        const triple = {
          ratioLimit: r.changed ? r.val : Number(tgt.v.ratio),
          seedingTimeLimit: s.changed ? s.val : Number(tgt.v.seed),
          inactiveSeedingTimeLimit: i.changed ? i.val : Number(tgt.v.inactive),
        }
        const key = `${triple.ratioLimit}|${triple.seedingTimeLimit}|${triple.inactiveSeedingTimeLimit}`
        if (!groups.has(key)) groups.set(key, { triple, hashes: [] })
        groups.get(key)!.hashes.push(tgt.hash)
      }
      for (const g of groups.values()) {
        await api.setShareLimits(g.hashes.join('|'), g.triple)
      }
      toast('已保存做种限制', 'ok')
    }
    busy.value = false
    dialogs.limits = null
    refreshNow()
  } catch (e: any) {
    busy.value = false
    err.value = e?.message || '保存失败'
  }
}

function close() {
  if (!busy.value) dialogs.limits = null
}

const multi = computed(() => (cfg.value?.hashes.length || 0) > 1)
</script>

<template>
  <div v-if="cfg" class="modal-scrim align-bottom" @click.self="close">
    <form class="modal speed-modal" role="dialog" aria-modal="true" :aria-label="isSpeed ? '限速设置' : '做种限制'" @submit.prevent="save">
      <div class="sheet-grab"></div>
      <template v-if="isSpeed">
        <h3>限速</h3>
        <p class="hint">
          对选中的 {{ cfg.hashes.length }} 个任务单独限速（单位 KB/s，填 0 表示不限速）。
          <template v-if="multi">多个任务当前值不同时输入框显示为“多个值”，留空表示不修改该项，只提交你改动的限速。</template>
        </p>
        <div class="speed-sec-title">任务限速</div>
        <div class="field-row">
          <div class="field">
            <label for="lim-dl">下载限速</label>
            <div class="unit-inp">
              <input id="lim-dl" v-model="fields.dl" class="inp" inputmode="numeric" autocomplete="off" :placeholder="mixed.dl ? '多个值（不改此项）' : ''" />
              <span>KB/s</span>
            </div>
          </div>
          <div class="field">
            <label for="lim-up">上传限速</label>
            <div class="unit-inp">
              <input id="lim-up" v-model="fields.up" class="inp" inputmode="numeric" autocomplete="off" :placeholder="mixed.up ? '多个值（不改此项）' : ''" />
              <span>KB/s</span>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <h3>做种限制</h3>
        <p class="hint">
          对选中的 {{ cfg.hashes.length }} 个任务设置分享率与做种时间上限：<b>-2</b> = 使用全局设置，<b>-1</b> = 不限制。
          <template v-if="multi">多个任务当前值不同时输入框显示为“多个值”，留空表示不修改该项。</template>
        </p>
        <div class="speed-sec-title">分享率与做种时长</div>
        <div class="field-row">
          <div class="field">
            <label for="lim-ratio">分享率限制</label>
            <input id="lim-ratio" v-model="fields.ratio" class="inp" inputmode="decimal" autocomplete="off" :placeholder="mixed.ratio ? '多个值（不改此项）' : '-2 全局 / -1 不限'" />
          </div>
          <div class="field">
            <label for="lim-seed">做种时间限制（分钟）</label>
            <div class="unit-inp">
              <input id="lim-seed" v-model="fields.seed" class="inp" inputmode="numeric" autocomplete="off" :placeholder="mixed.seed ? '多个值（不改此项）' : '-2 全局 / -1 不限'" />
              <span>分钟</span>
            </div>
          </div>
        </div>
        <div class="field">
          <label for="lim-inactive">非活跃做种时间限制（分钟）</label>
          <div class="unit-inp">
            <input id="lim-inactive" v-model="fields.inactive" class="inp" inputmode="numeric" autocomplete="off" :placeholder="mixed.inactive ? '多个值（不改此项）' : '-2 全局 / -1 不限'" />
            <span>分钟</span>
          </div>
        </div>
      </template>

      <div v-if="err" class="login-err" role="alert">{{ err }}</div>
      <div class="modal-foot">
        <button type="button" class="btn ghost" :disabled="busy" @click="close">取消</button>
        <button type="submit" class="btn primary" :disabled="busy">{{ busy ? '保存中…' : '保存' }}</button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as api from '../api'
import { categoryList, clearRoute, dialogs, pendingFiles, refreshNow, toast, torrents, view } from '../store'

const urls = ref('')
const files = ref<File[]>([])
const fileInput = ref<HTMLInputElement | null>(null)
const category = ref('')
const tagsInput = ref('')
const savePath = ref('')
const stopped = ref(false)
const sequential = ref(false)
const skipCheck = ref(false)
const firstLastPiece = ref(false)
const forced = ref(false)
const addTop = ref(false)
const autoTmm = ref('')
const renameTo = ref('')
const contentLayout = ref('')
const stopCondition = ref('')
const dlLimitKb = ref('')
const upLimitKb = ref('')
const ratioLimit = ref('')
const seedTimeLimit = ref('')
const inactiveTimeLimit = ref('')
const chooseFiles = ref(false)
const submitting = ref(false)
const dragOver = ref(false)
const err = ref('')

const canSubmit = computed(() => (urls.value.trim().length > 0 || files.value.length > 0) && !submitting.value)

function pick(e: Event) {
  const inp = e.target as HTMLInputElement
  addFiles(inp.files)
  inp.value = ''
}

function addFiles(list: FileList | File[] | null) {
  if (!list) return
  err.value = ''
  for (const f of Array.from(list)) {
    if (!/\.torrent$/i.test(f.name)) {
      err.value = `只接受 .torrent 文件：${f.name}`
      continue
    }
    // 不做“文件名+大小”去重：不同内容的种子可能同名同大小，全部保留由 qBittorrent 处理
    files.value.push(f)
  }
}

// 从主窗口拖进来的 .torrent 文件
watch(
  () => pendingFiles.value,
  (arr) => {
    if (!arr.length) return
    addFiles(arr)
    pendingFiles.value = []
  },
  { immediate: true }
)

function onDrop(e: DragEvent) {
  dragOver.value = false
  addFiles(e.dataTransfer?.files || null)
}

function removeFile(i: number) {
  files.value.splice(i, 1)
}

function close() {
  if (submitting.value) return
  view.addOpen = false
  clearRoute()
}

function sleep(ms: number) {
  return new Promise((r) => window.setTimeout(r, ms))
}


/** 等待本次添加产生的新任务全部出现在同步数据里（返回所有新 hash，而不是只取第一个） */
async function waitNewHashes(before: Set<string>, expected: number): Promise<string[]> {
  let found: string[] = []
  for (let i = 0; i < 14; i++) {
    await sleep(220)
    refreshNow()
    found = [...torrents.keys()].filter((h) => !before.has(h))
    if (found.length >= expected) break
  }
  return found
}

async function submit() {
  if (!canSubmit.value) return
  submitting.value = true
  err.value = ''
  try {
    const before = new Set(torrents.keys())
    const fd = new FormData()
    const u = urls.value.trim()
    const urlCount = u ? u.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length : 0
    const expectedCount = Math.max(1, urlCount + files.value.length)
    if (u) fd.append('urls', u)
    for (const f of files.value) fd.append('torrents', f, f.name)
    if (category.value) fd.append('category', category.value)
    const sp = savePath.value.trim()
    if (sp) fd.append('savepath', sp)
    const tg = tagsInput.value
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (tg.length) fd.append('tags', tg.join(','))
    // 选择内容模式下必须让任务先跑起来才能拿到元数据（文件列表），稍后由内容选择弹窗自动暂停
    // WebAPI 2.11.2 (qB 5.1) 起暂停参数由 paused 改为 stopped；旧版本发送 paused 才会生效
    if (stopped.value && !chooseFiles.value) fd.append(api.hasApi(2, 11, 2) ? 'stopped' : 'paused', 'true')
    if (sequential.value) fd.append('sequentialDownload', 'true')
    if (firstLastPiece.value) fd.append('firstLastPiecePrio', 'true')
    if (forced.value) fd.append('forced', 'true')
    if (addTop.value) fd.append('addToTopOfQueue', 'true')
    if (autoTmm.value) fd.append('autoTMM', autoTmm.value)
    if (renameTo.value.trim()) fd.append('rename', renameTo.value.trim())
    if (contentLayout.value) fd.append('contentLayout', contentLayout.value)
    if (stopCondition.value) fd.append('stopCondition', stopCondition.value)
    const dlNum = dlLimitKb.value.trim()
    if (dlNum !== '') {
      if (!/^\d+$/.test(dlNum)) throw new Error('下载限速请填非负整数（KB/s）')
      const n = parseInt(dlNum, 10)
      if (n > 0) fd.append('dlLimit', String(n * 1024))
    }
    const upNum = upLimitKb.value.trim()
    if (upNum !== '') {
      if (!/^\d+$/.test(upNum)) throw new Error('上传限速请填非负整数（KB/s）')
      const n = parseInt(upNum, 10)
      if (n > 0) fd.append('upLimit', String(n * 1024))
    }
    const addNum = (raw: string, label: string, param: string, allowFloat: boolean) => {
      const t = raw.trim()
      if (t === '') return
      if (!(allowFloat ? /^-?\d+(\.\d+)?$/ : /^-?\d+$/).test(t)) throw new Error(`${label}请填写数字`)
      fd.append(param, t)
    }
    addNum(ratioLimit.value, '分享率限制', 'ratioLimit', true)
    addNum(seedTimeLimit.value, '做种时间限制', 'seedingTimeLimit', false)
    addNum(inactiveTimeLimit.value, '非活跃做种时间限制', 'inactiveSeedingTimeLimit', false)
    // WebAPI 2.16 起 skip_checking 更名为 seedMode
    if (skipCheck.value) fd.append(api.hasApi(2, 16, 0) ? 'seedMode' : 'skip_checking', 'true')
    // addTorrent 内部已统一校验 “Fails.” 与 WebAPI 2.14+ 的 JSON 计数，失败会抛错
    await api.addTorrent(fd)
    const fileCount = files.value.length
    view.addOpen = false
    clearRoute()
    refreshNow()
    if (chooseFiles.value) {
      const hashes = await waitNewHashes(before, expectedCount)
      submitting.value = false
      if (!hashes.length) {
        toast('已添加，但没及时取到新任务信息，可稍后在详情页“文件”里调整', 'info')
        return
      }
      // 已经拿到元数据的（通常是 .torrent 文件）立即暂停，避免在挑选其他任务时继续下载全部文件；
      // 磁力链接需短暂运行获取元数据，进入其选择项时先暂停成功才允许挑选
      const ready: string[] = []
      await Promise.all(
        hashes.map(async (h) => {
          try {
            const fl = await api.getFiles(h)
            if (Array.isArray(fl) && fl.length) ready.push(h)
          } catch {
            /* 尚无元数据 */
          }
        })
      )
      if (ready.length) {
        try {
          await api.stopTorrents(ready.join('|'))
        } catch (e: any) {
          toast(`无法暂停新添加的任务，已停止文件选择流程：${e?.message || '请求失败'}`, 'err')
          refreshNow()
          return
        }
      }
      const ordered = [...ready, ...hashes.filter((h) => !ready.includes(h))]
      dialogs.picker = {
        queue: ordered.map((h) => ({ hash: h, name: torrents.get(h)?.name || '新任务' })),
        index: 0,
        resume: true,
      }
      refreshNow()
      return
    }
    toast(`已添加${fileCount ? ` ${fileCount} 个文件` : ''}，稍后出现在任务列表`, 'ok')
  } catch (e: any) {
    err.value = e?.message || '添加失败'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="modal-scrim align-bottom" @click.self="close">
    <form class="modal glass" role="dialog" aria-modal="true" aria-label="添加种子" @submit.prevent="submit">
      <div class="sheet-grab"></div>
      <h3>添加种子</h3>
      <p class="hint">支持磁力链接、HTTP/HTTPS 种子地址与 .torrent 文件，链接可多行粘贴</p>

      <div class="field">
        <label for="add-urls">链接</label>
        <textarea
          id="add-urls"
          v-model="urls"
          class="inp"
          placeholder="magnet:?xt=urn:btih:…&#10;https://example.org/file.torrent"
          spellcheck="false"
        ></textarea>
      </div>

      <div class="field">
        <label>种子文件</label>
        <div
          class="drop"
          :class="{ over: dragOver }"
          role="button"
          tabindex="0"
          @click="fileInput?.click()"
          @keydown.enter.prevent="fileInput?.click()"
          @dragover.prevent="dragOver = true"
          @dragleave.prevent="dragOver = false"
          @drop.prevent="onDrop"
        >
          点击选择或把 .torrent 文件拖到这里（可多选）
          <input ref="fileInput" type="file" accept=".torrent" multiple @change="pick" />
        </div>
        <div v-if="files.length" class="file-pick">
          <span v-for="(f, i) in files" :key="f.name + f.size">
            {{ f.name }}
            <button type="button" aria-label="移除文件" style="color: inherit" @click="removeFile(i)">✕</button>
          </span>
        </div>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="add-cat">分类</label>
          <select id="add-cat" v-model="category" class="inp">
            <option value="">不分类</option>
            <option v-for="c in categoryList" :key="c.name" :value="c.name">{{ c.name }}</option>
          </select>
        </div>
        <div class="field">
          <label for="add-tags">标签</label>
          <input id="add-tags" v-model="tagsInput" class="inp" placeholder="多个用逗号分隔" />
        </div>
      </div>

      <div class="field">
        <label for="add-path">保存路径（可选）</label>
        <input id="add-path" v-model="savePath" class="inp" placeholder="留空则按 qBittorrent 的默认路径保存" spellcheck="false" autocomplete="off" />
      </div>

      <div class="check-grid">
        <label class="check">
          <input v-model="stopped" type="checkbox" :disabled="chooseFiles" />
          添加后暂停（不自动开始下载）
        </label>
        <label class="check">
          <input v-model="sequential" type="checkbox" />
          顺序下载
        </label>
        <label class="check">
          <input v-model="skipCheck" type="checkbox" />
          跳过哈希校验（2.16+ 使用 seedMode）
        </label>
        <label class="check">
          <input v-model="firstLastPiece" type="checkbox" />
          优先下载首尾分片
        </label>
        <label class="check">
          <input v-model="forced" type="checkbox" />
          强制开始（忽略队列限制）
        </label>
        <label class="check">
          <input v-model="addTop" type="checkbox" />
          添加到队列顶部
        </label>
        <label class="check">
          <input v-model="chooseFiles" type="checkbox" />
          添加后选择要下载的文件（自动暂停并打开文件挑选）
        </label>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="add-tmm">Torrent 管理</label>
          <select id="add-tmm" v-model="autoTmm" class="inp">
            <option value="">跟随全局设置</option>
            <option value="true">启用自动 Torrent 管理</option>
            <option value="false">停用（使用保存路径）</option>
          </select>
        </div>
        <div class="field">
          <label for="add-layout">内容布局</label>
          <select id="add-layout" v-model="contentLayout" class="inp">
            <option value="">跟随全局设置</option>
            <option value="Original">原始</option>
            <option value="Subfolder">创建子文件夹</option>
            <option value="NoSubfolder">不创建子文件夹</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="add-rename">添加时重命名（可选，仅单任务生效）</label>
          <input id="add-rename" v-model="renameTo" class="inp" placeholder="留空使用原名" autocomplete="off" />
        </div>
        <div class="field">
          <label for="add-stopcond">停止条件</label>
          <select id="add-stopcond" v-model="stopCondition" class="inp">
            <option value="">跟随全局设置</option>
            <option value="None">不自动停止</option>
            <option value="MetadataReceived">获取元数据后停止</option>
            <option value="FilesChecked">文件校验后停止</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="add-dllim">下载限速（KB/s，留空不限）</label>
          <input id="add-dllim" v-model="dlLimitKb" class="inp" inputmode="numeric" autocomplete="off" placeholder="0 / 留空 = 不限" />
        </div>
        <div class="field">
          <label for="add-uplim">上传限速（KB/s，留空不限）</label>
          <input id="add-uplim" v-model="upLimitKb" class="inp" inputmode="numeric" autocomplete="off" placeholder="0 / 留空 = 不限" />
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="add-ratio">分享率限制（-2 全局 / -1 不限）</label>
          <input id="add-ratio" v-model="ratioLimit" class="inp" inputmode="decimal" autocomplete="off" placeholder="留空跟随全局" />
        </div>
        <div class="field">
          <label for="add-seedt">做种时间限制（分钟，-2 全局 / -1 不限）</label>
          <input id="add-seedt" v-model="seedTimeLimit" class="inp" inputmode="numeric" autocomplete="off" placeholder="留空跟随全局" />
        </div>
      </div>
      <div class="field">
        <label for="add-inact">非活跃做种时间限制（分钟，-2 全局 / -1 不限）</label>
        <input id="add-inact" v-model="inactiveTimeLimit" class="inp" inputmode="numeric" autocomplete="off" placeholder="留空跟随全局" />
      </div>

      <div v-if="err" class="login-err" role="alert">{{ err }}</div>

      <div class="modal-foot">
        <button type="button" class="btn ghost" :disabled="submitting" @click="close">取消</button>
        <button type="submit" class="btn primary" :disabled="!canSubmit">{{ submitting ? '添加中…' : '添加' }}</button>
      </div>
    </form>
  </div>
</template>

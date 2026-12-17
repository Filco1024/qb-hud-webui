<script setup lang="ts">
import { dialogs, saveUiPrefs, uiPrefs } from '../store'
import Icon from './Icon.vue'

function setTheme(t: 'light' | 'dark' | 'auto') {
  uiPrefs.theme = t
  saveUiPrefs()
}
function setDensity(d: 'comfortable' | 'compact') {
  uiPrefs.density = d
  saveUiPrefs()
}
function setMotion(m: 'normal' | 'reduce') {
  uiPrefs.motion = m
  saveUiPrefs()
}
function close() {
  dialogs.uiPrefs = false
}
</script>

<template>
  <div v-if="dialogs.uiPrefs" class="modal-scrim align-bottom" @click.self="close">
    <div class="modal ui-prefs-modal" role="dialog" aria-modal="true" aria-label="界面外观">
      <div class="sheet-grab"></div>
      <div class="info-head">
        <h3 style="margin: 0">界面外观</h3>
        <button type="button" class="icon-btn" aria-label="关闭" @click="close"><Icon name="close" :size="16" /></button>
      </div>
      <p class="hint">以下偏好保存在当前浏览器（localStorage），只影响这个 WebUI 的显示，不会改动服务器端设置。</p>

      <div class="speed-sec-title">主题配色</div>
      <div class="ui-opt-grid">
        <button class="ui-opt" :class="{ on: uiPrefs.theme === 'light' }" @click="setTheme('light')">
          <b>浅色蓝图</b><span>冷白蓝图板 + 深蓝侧栏</span>
        </button>
        <button class="ui-opt" :class="{ on: uiPrefs.theme === 'dark' }" @click="setTheme('dark')">
          <b>深色 HUD</b><span>深海军蓝驾驶舱夜间模式</span>
        </button>
        <button class="ui-opt" :class="{ on: uiPrefs.theme === 'auto' }" @click="setTheme('auto')">
          <b>跟随系统</b><span>随系统深浅色自动切换</span>
        </button>
      </div>

      <div class="speed-sec-title">列表密度</div>
      <div class="ui-opt-grid two">
        <button class="ui-opt" :class="{ on: uiPrefs.density === 'comfortable' }" @click="setDensity('comfortable')">
          <b>舒适</b><span>标准行高，信息更舒展</span>
        </button>
        <button class="ui-opt" :class="{ on: uiPrefs.density === 'compact' }" @click="setDensity('compact')">
          <b>紧凑</b><span>桌面端每屏多看约 25% 任务</span>
        </button>
      </div>

      <div class="speed-sec-title">动效</div>
      <div class="ui-opt-grid two">
        <button class="ui-opt" :class="{ on: uiPrefs.motion === 'normal' }" @click="setMotion('normal')">
          <b>标准</b><span>扫描线、脉冲与呼吸刻度</span>
        </button>
        <button class="ui-opt" :class="{ on: uiPrefs.motion === 'reduce' }" @click="setMotion('reduce')">
          <b>减弱</b><span>关闭动画与过渡，适合低端设备/远程桌面</span>
        </button>
      </div>

      <div class="modal-foot">
        <button type="button" class="btn primary" @click="close">完成</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { doLogin, session } from '../store'

const username = ref('')
const password = ref('')
const showPwd = ref(false)
const inUserscript = typeof window !== 'undefined' && window.top !== window.self
function openNativeLogin() {
  try {
    const top = window.top as Window
    top.location.assign(new URL('./', top.location.href).href)
  } catch {
    location.reload()
  }
}

function submit() {
  if (session.loggingIn) return
  if (!username.value.trim()) {
    session.loginError = '请输入用户名'
    return
  }
  doLogin(username.value.trim(), password.value)
}
</script>

<template>
  <div class="login-wrap">
    <form class="login-card glass" @submit.prevent="submit">
      <div class="login-logo"><span class="login-mark">qB</span></div>
      <h1>qBittorrent 控制台</h1>
      <p class="sub">登录后管理下载任务、查看进度与用户连接</p>

      <div class="field">
        <label for="lg-u">用户名</label>
        <input
          id="lg-u"
          name="username"
          v-model="username"
          class="inp"
          autocomplete="username"
          autocapitalize="off"
          spellcheck="false"
          placeholder="WebUI 用户名"
        />
      </div>
      <div class="field">
        <label for="lg-p">密码</label>
        <div class="pwd-wrap">
          <input
            id="lg-p"
            name="password"
            v-model="password"
            class="inp"
            :type="showPwd ? 'text' : 'password'"
            autocomplete="current-password"
            placeholder="密码"
          />
          <button type="button" class="pwd-toggle" :aria-label="showPwd ? '隐藏密码' : '显示密码'" @click="showPwd = !showPwd">
            {{ showPwd ? '隐藏' : '显示' }}
          </button>
        </div>
      </div>

      <div v-if="session.loginError" class="login-err" role="alert">{{ session.loginError }}</div>

      <button class="btn primary login-btn" type="submit" :disabled="session.loggingIn">
        {{ session.loggingIn ? '登录中…' : '登录' }}
      </button>
      <div v-if="inUserscript" class="native-login-row">
        <button type="button" class="pill-btn sm" @click="openNativeLogin">使用原生登录页（支持密码管理器自动填充）</button>
      </div>
      <div class="login-foot">连续输错密码会导致 IP 被暂时封禁，请确认大小写</div>
    </form>
  </div>
</template>

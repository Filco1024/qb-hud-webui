<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number; sw?: number }>(), { size: 16, sw: 2.1 })
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="sw"
    stroke-linecap="square"
    stroke-linejoin="miter"
    aria-hidden="true"
    class="ink-icon"
  >
    <!-- 铅印/木刻风图标集：方切口、粗细变化、少量墨点，全部为自绘路径 -->
    <template v-if="name === 'plus'">
      <path d="M12 4.4v15.2M4.4 12h15.2" />
      <path d="M9.8 4.4h4.4M9.8 19.6h4.4M4.4 9.8v4.4M19.6 9.8v4.4" :stroke-width="sw * 0.6" />
    </template>
    <template v-else-if="name === 'exit'">
      <path d="M9.6 4.2H5.1v15.6h4.5" />
      <path d="M12.2 8.1 16 12l-3.8 3.9M16 12H8.6" />
    </template>
    <template v-else-if="name === 'search'">
      <path d="M10.7 4.1c3.5-.1 6.4 2.7 6.5 6.2.1 1.7-.5 3.3-1.6 4.5" />
      <path d="M15.6 14.8A6.45 6.45 0 1 1 15.4 6.3" />
      <path d="M14.8 14.9l4.9 4.9" :stroke-width="sw * 1.15" />
      <path d="M17.3 18.3l1.4-1.4" :stroke-width="sw * 0.6" />
    </template>
    <template v-else-if="name === 'play'">
      <path d="M7.8 4.7 19.1 12 7.8 19.3Z" />
      <path d="M7.8 4.7v14.6" :stroke-width="sw * 0.75" />
    </template>
    <template v-else-if="name === 'pause'">
      <path d="M8.6 4.8v14.4M15.4 4.8v14.4" :stroke-width="sw * 1.5" />
      <path d="M6.6 4.8h4M14.4 4.8h4M6.6 19.2h4M14.4 19.2h4" :stroke-width="sw * 0.6" />
    </template>
    <template v-else-if="name === 'refresh'">
      <path d="M19.7 12.1A7.8 7.8 0 0 1 6.5 17.8M19.7 12.1l.2-5.4M19.7 12.1c-.8-2.1-2-4-3.6-5.4" />
      <path d="M4.3 11.9a7.8 7.8 0 0 1 13-5.9M4.3 11.9l-.1 5.4M4.3 11.9c.8 2.1 2 4 3.6 5.4" />
    </template>
    <template v-else-if="name === 'dots'">
      <rect x="4" y="10.4" width="3.6" height="3.6" fill="currentColor" stroke="none" />
      <rect x="10.2" y="10.4" width="3.6" height="3.6" fill="currentColor" stroke="none" />
      <rect x="16.4" y="10.4" width="3.6" height="3.6" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'inbox'">
      <path d="M3.8 13.6 6.6 4.6h10.8l2.8 9V19.4H3.8Z" />
      <path d="M3.8 13.6h4.7l1 2.1h5l1-2.1h4.7" :stroke-width="sw * 0.85" />
    </template>
    <template v-else-if="name === 'check'">
      <path d="M4.4 13.2 9.5 18 19.8 5.6" :stroke-width="sw * 1.25" />
      <path d="M4.4 13.2l1.6.6" :stroke-width="sw * 0.7" />
    </template>
    <template v-else-if="name === 'top'">
      <path d="M12 19.2V5.2M6.3 11 12 5.3 17.7 11" />
      <path d="M5.2 21h13.6" :stroke-width="sw * 0.8" />
    </template>
    <template v-else-if="name === 'filter'">
      <path d="M3.6 7.2h5.6M14.2 7.2h6.2M3.6 12h10.6M19.2 12h1.2M3.6 16.8h3.2M11.6 16.8h8.8" :stroke-width="sw * 0.9" />
      <rect x="9.2" y="5.2" width="5" height="4" fill="none" />
      <rect x="14.2" y="10" width="5" height="4" fill="none" />
      <rect x="6.8" y="14.8" width="4.8" height="4" fill="none" />
    </template>
    <template v-else-if="name === 'close'">
      <path d="M5.4 5.4c4.3 4.2 8.9 8.9 13.2 13.2M18.7 5.3C14.4 9.7 9.9 14.2 5.3 18.9" :stroke-width="sw * 1.05" />
    </template>
    <template v-else-if="name === 'knob'">
      <circle cx="12" cy="12" r="7.2" />
      <path d="M12 2.6v2.5M12 18.9v2.5M2.6 12h2.5M18.9 12h2.5M5.4 5.4l1.7 1.7M16.9 16.9l1.7 1.7M18.6 5.4l-1.7 1.7M7.1 16.9l-1.7 1.7" :stroke-width="sw * 0.7" />
      <path d="M12 12l4-4" :stroke-width="sw * 0.95" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'warn'">
      <path d="M12 3.5 2.9 20h18.2Z" />
      <path d="M12 9.1v5.1M12 16.6v.6" :stroke-width="sw * 1.1" />
    </template>
  </svg>
</template>

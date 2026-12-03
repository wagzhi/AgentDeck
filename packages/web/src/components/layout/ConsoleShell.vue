<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import {
  Activity,
  Eye,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Search,
  Terminal,
} from 'lucide-vue-next';
import { useConsoleStore } from '../../stores/console';
import ProjectTree from '../sidebar/ProjectTree.vue';
import SessionHeader from '../timeline/SessionHeader.vue';
import TimelineStream from '../timeline/TimelineStream.vue';
import ReadOnlyFooter from '../timeline/ReadOnlyFooter.vue';
import InspectorDrawer from '../inspector/InspectorDrawer.vue';

const store = useConsoleStore();

const leftWidth = ref<number>(Number(localStorage.getItem('agentdeck.leftWidth')) || 288);
const rightWidth = ref<number>(Number(localStorage.getItem('agentdeck.rightWidth')) || 450);
const drawerOpen = ref<boolean>(localStorage.getItem('agentdeck.drawerOpen') !== 'false');

type DragSide = 'left' | 'right' | null;
let dragging: DragSide = null;

function startResize(side: DragSide, event: MouseEvent) {
  event.preventDefault();
  dragging = side;
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', stopResize);
}

function onMouseMove(event: MouseEvent) {
  if (dragging === 'left') {
    const next = Math.min(440, Math.max(220, event.clientX));
    leftWidth.value = next;
  } else if (dragging === 'right') {
    const next = Math.min(760, Math.max(320, window.innerWidth - event.clientX));
    rightWidth.value = next;
  }
}

function stopResize() {
  if (dragging === 'left') {
    localStorage.setItem('agentdeck.leftWidth', String(leftWidth.value));
  } else if (dragging === 'right') {
    localStorage.setItem('agentdeck.rightWidth', String(rightWidth.value));
  }
  dragging = null;
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  window.removeEventListener('mousemove', onMouseMove);
  window.removeEventListener('mouseup', stopResize);
}

function toggleDrawer() {
  drawerOpen.value = !drawerOpen.value;
  localStorage.setItem('agentdeck.drawerOpen', String(drawerOpen.value));
}

onBeforeUnmount(() => {
  stopResize();
});

const sseIndicator = computed(() => {
  switch (store.sseStatus) {
    case 'connected':
      return { dot: 'bg-emerald-400', text: 'SSE 实时连接', cls: 'text-emerald-300' };
    case 'reconnecting':
    case 'connecting':
      return { dot: 'bg-amber-400 animate-pulse', text: 'SSE 重连中', cls: 'text-amber-300' };
    default:
      return { dot: 'bg-rose-400', text: 'SSE 已断开', cls: 'text-rose-300' };
  }
});
</script>

<template>
  <div class="flex h-full w-full flex-col bg-[#0b0e14] text-[#e6edf3]">
    <!-- Top Header Bar -->
    <header
      class="flex h-11 shrink-0 items-center justify-between border-b border-[#222b3c] bg-[#0f141e] px-3.5"
    >
      <div class="flex items-center gap-2.5">
        <div
          class="flex h-6 w-6 items-center justify-center rounded-md bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30"
        >
          <Terminal class="h-3.5 w-3.5" />
        </div>
        <span class="text-sm font-semibold tracking-tight text-slate-100">AgentDeck</span>
        <span
          class="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[11px] font-medium text-sky-300"
        >
          <Eye class="h-3 w-3" />
          AGY Observer
        </span>

        <div class="mx-1 h-4 w-px bg-[#222b3c]"></div>

        <div class="flex items-center gap-1.5 text-xs">
          <span class="h-2 w-2 rounded-full" :class="sseIndicator.dot"></span>
          <span :class="sseIndicator.cls">{{ sseIndicator.text }}</span>
        </div>

        <span
          class="hidden items-center gap-1 rounded bg-[#161c28] px-2 py-0.5 font-mono-code text-[11px] text-slate-400 sm:inline-flex"
        >
          {{ store.projects.length }} 项目 · {{ store.sessions.length }} 会话
        </span>

        <span
          v-if="store.activeSessionCount > 0"
          class="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300"
        >
          <Activity class="h-3 w-3" />
          {{ store.activeSessionCount }} 运行中
        </span>
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-md border border-[#283347] bg-[#141a26] px-2.5 py-1 text-xs text-slate-300 transition hover:border-sky-500/40 hover:bg-[#1a2233] hover:text-white"
          @click="store.commandPaletteOpen = true"
        >
          <Search class="h-3.5 w-3.5 text-slate-400" />
          <span class="hidden sm:inline">快速跳转</span>
          <kbd
            class="rounded border border-[#2e3b52] bg-[#0e131d] px-1 py-0.2 font-mono-code text-[10px] text-slate-400"
          >
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-md border border-[#283347] bg-[#141a26] px-2.5 py-1 text-xs text-slate-300 transition hover:border-sky-500/40 hover:bg-[#1a2233] hover:text-white disabled:opacity-50"
          :disabled="store.refreshingCli"
          title="同步 SQLite 与 agy conversations list"
          @click="store.refreshAll(true)"
        >
          <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin text-sky-400': store.refreshingCli }" />
          <span class="hidden sm:inline">刷新</span>
        </button>

        <button
          type="button"
          class="inline-flex items-center justify-center rounded-md border border-[#283347] bg-[#141a26] p-1.5 text-slate-300 transition hover:border-sky-500/40 hover:bg-[#1a2233] hover:text-white"
          :title="drawerOpen ? '收起右侧抽屉' : '展开右侧抽屉'"
          @click="toggleDrawer"
        >
          <PanelRightClose v-if="drawerOpen" class="h-3.5 w-3.5" />
          <PanelRightOpen v-else class="h-3.5 w-3.5" />
        </button>
      </div>
    </header>

    <!-- Error Banner -->
    <div
      v-if="store.errorMessage"
      class="flex items-center justify-between border-b border-rose-500/30 bg-rose-950/40 px-4 py-1.5 text-xs text-rose-200"
    >
      <span>加载异常：{{ store.errorMessage }}</span>
      <button
        type="button"
        class="rounded px-2 py-0.5 text-rose-100 underline hover:bg-rose-900/50"
        @click="store.refreshAll(false)"
      >
        重试
      </button>
    </div>

    <!-- Main 3-Column Workspace -->
    <div class="flex min-h-0 flex-1 overflow-hidden">
      <!-- Left Sidebar -->
      <aside
        class="flex shrink-0 flex-col border-r border-[#222b3c] bg-[#101520]"
        :style="{ width: `${leftWidth}px` }"
      >
        <ProjectTree />
      </aside>

      <!-- Left Resize Handle -->
      <div
        class="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-sky-500/40"
        @mousedown="startResize('left', $event)"
      ></div>

      <!-- Center Main Workspace -->
      <main class="flex min-w-0 flex-1 flex-col bg-[#0b0e14]">
        <template v-if="store.selectedSession">
          <SessionHeader :session="store.selectedSession" />
          <TimelineStream class="min-h-0 flex-1" />
          <ReadOnlyFooter />
        </template>
        <div
          v-else
          class="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-slate-400"
        >
          <Terminal class="h-10 w-10 text-slate-600" />
          <div class="text-sm font-medium text-slate-300">
            {{ store.loadingBootstrap ? '正在扫描 ~/.gemini/antigravity-cli/ ...' : '请选择左侧任意会话开始观测' }}
          </div>
          <p class="max-w-md text-xs text-slate-500">
            AgentDeck 以纯只读方式监听本机 Antigravity CLI 会话、步骤时间线、Token 流量与 Plan / Walkthrough 产物。
          </p>
        </div>
      </main>

      <!-- Right Resize Handle & Inspector Drawer -->
      <template v-if="drawerOpen">
        <div
          class="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-sky-500/40"
          @mousedown="startResize('right', $event)"
        ></div>
        <aside
          class="flex shrink-0 flex-col border-l border-[#222b3c] bg-[#101520]"
          :style="{ width: `${rightWidth}px` }"
        >
          <InspectorDrawer />
        </aside>
      </template>
    </div>
  </div>
</template>

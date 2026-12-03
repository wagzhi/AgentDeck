<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import {
  FileText,
  FolderGit2,
  MessageSquare,
  Search,
  Shield,
  X,
} from 'lucide-vue-next';
import { useConsoleStore } from '../../stores/console';
import { formatRelativeTime } from '../../lib/format';

const store = useConsoleStore();
const dialogRef = ref<HTMLDialogElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);
const query = ref('');
const activeIndex = ref(0);

interface PaletteItem {
  id: string;
  group: '会话' | '项目权限' | '当前面板';
  title: string;
  subtitle: string;
  icon: 'session' | 'project' | 'tab';
  run: () => void;
}

const items = computed<PaletteItem[]>(() => {
  const q = query.value.trim().toLowerCase();
  const list: PaletteItem[] = [];

  // Quick inspector tab switches
  const tabs: Array<{ id: 'plan' | 'walkthrough' | 'telemetry' | 'permissions'; title: string; sub: string }> = [
    { id: 'plan', title: '切换到 Plan 计划抽屉', sub: '查看 implementation_plan.md / *_plan.md' },
    { id: 'walkthrough', title: '切换到 Walkthrough 总结抽屉', sub: '查看 walkthrough.md 与导出' },
    { id: 'telemetry', title: '切换到 Telemetry 流量面板', sub: 'Token 消耗、模型分布与子代理树' },
    { id: 'permissions', title: '切换到 Permissions 权限面板', sub: '三层合并 Deny > Ask > Allow 规则' },
  ];
  for (const t of tabs) {
    if (!q || t.title.toLowerCase().includes(q) || t.sub.toLowerCase().includes(q)) {
      list.push({
        id: `tab:${t.id}`,
        group: '当前面板',
        title: t.title,
        subtitle: t.sub,
        icon: 'tab',
        run: () => {
          store.activeInspectorTab = t.id;
        },
      });
    }
  }

  // Sessions
  for (const s of store.sessions) {
    const match =
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.workspacePath.toLowerCase().includes(q) ||
      s.sessionId.toLowerCase().includes(q);
    if (!match) continue;
    list.push({
      id: `session:${s.sessionId}`,
      group: '会话',
      title: s.title,
      subtitle: `${s.workspacePath} · ${formatRelativeTime(s.updatedAt)} · ${s.stepCount} 步`,
      icon: 'session',
      run: () => {
        void store.selectSession(s.sessionId);
      },
    });
    if (list.length >= 40) break;
  }

  // Projects -> open permissions
  for (const p of store.projects) {
    const match =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.workspacePath.toLowerCase().includes(q);
    if (!match) continue;
    list.push({
      id: `project:${p.projectKey}`,
      group: '项目权限',
      title: `查看项目权限：${p.name}`,
      subtitle: p.workspacePath,
      icon: 'project',
      run: () => {
        void store.openProjectPermissions(p.projectKey);
      },
    });
  }

  return list;
});

watch(query, () => {
  activeIndex.value = 0;
});

watch(
  () => store.commandPaletteOpen,
  async (open) => {
    const dialog = dialogRef.value;
    if (!dialog) return;
    if (open) {
      query.value = '';
      activeIndex.value = 0;
      if (!dialog.open) {
        dialog.showModal();
      }
      await nextTick();
      inputRef.value?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }
);

function closeDialog() {
  store.commandPaletteOpen = false;
}

function handleNativeClose() {
  store.commandPaletteOpen = false;
}

function selectItem(item: PaletteItem) {
  item.run();
  closeDialog();
}

function onInputKeyDown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (items.value.length > 0) {
      activeIndex.value = (activeIndex.value + 1) % items.value.length;
    }
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (items.value.length > 0) {
      activeIndex.value = (activeIndex.value - 1 + items.value.length) % items.value.length;
    }
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const target = items.value[activeIndex.value];
    if (target) selectItem(target);
  }
}

onMounted(() => {
  const dialog = dialogRef.value;
  if (!dialog) return;

  // Mandatory fallback for browsers without native <dialog closedby="any"> support
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        dialog.close();
      }
    });
  }
});
</script>

<template>
  <dialog
    ref="dialogRef"
    class="agentdeck-dialog"
    closedby="any"
    aria-labelledby="cmd-palette-title"
    @close="handleNativeClose"
  >
    <div
      class="flex max-h-[72vh] flex-col overflow-hidden rounded-xl border border-[#2e3b52] bg-[#121825] shadow-2xl"
    >
      <div class="flex items-center gap-2.5 border-b border-[#222b3c] px-3.5 py-2.5">
        <Search class="h-4 w-4 shrink-0 text-sky-400" />
        <h2 id="cmd-palette-title" class="sr-only">全局命令面板</h2>
        <input
          ref="inputRef"
          v-model="query"
          type="text"
          placeholder="搜索会话标题、工作区路径、Session ID 或切换抽屉..."
          class="w-full bg-transparent text-sm text-slate-100 placeholder-slate-500 outline-none"
          @keydown="onInputKeyDown"
        />
        <button
          type="button"
          class="rounded p-1 text-slate-400 transition hover:bg-[#1e2738] hover:text-slate-100"
          aria-label="关闭命令面板"
          @click="closeDialog"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-1.5">
        <div
          v-if="items.length === 0"
          class="px-3 py-8 text-center text-xs text-slate-500"
        >
          没有匹配的会话、项目或操作
        </div>

        <button
          v-for="(item, idx) in items"
          :key="item.id"
          type="button"
          class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition"
          :class="
            idx === activeIndex
              ? 'bg-sky-500/15 text-slate-100 ring-1 ring-sky-500/30'
              : 'text-slate-300 hover:bg-[#1a2233]'
          "
          @mouseenter="activeIndex = idx"
          @click="selectItem(item)"
        >
          <MessageSquare v-if="item.icon === 'session'" class="h-4 w-4 shrink-0 text-sky-400" />
          <FolderGit2 v-else-if="item.icon === 'project'" class="h-4 w-4 shrink-0 text-emerald-400" />
          <FileText v-else class="h-4 w-4 shrink-0 text-violet-400" />

          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-medium">{{ item.title }}</div>
            <div class="truncate font-mono-code text-[11px] text-slate-500">{{ item.subtitle }}</div>
          </div>

          <span
            class="shrink-0 rounded bg-[#1b2436] px-1.5 py-0.5 text-[10px] text-slate-400"
          >
            {{ item.group }}
          </span>
        </button>
      </div>

      <div
        class="flex items-center justify-between border-t border-[#222b3c] bg-[#0e131d] px-3.5 py-1.5 text-[11px] text-slate-500"
      >
        <span class="inline-flex items-center gap-1">
          <Shield class="h-3 w-3 text-slate-500" />
          只读观测模式
        </span>
        <span>↑↓ 选择 · Enter 确认 · Esc 关闭</span>
      </div>
    </div>
  </dialog>
</template>

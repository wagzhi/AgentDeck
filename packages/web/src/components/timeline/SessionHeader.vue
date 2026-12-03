<script setup lang="ts">
import { computed } from 'vue';
import {
  Activity,
  BarChart3,
  BookOpenCheck,
  Cpu,
  FileCode2,
  FolderOpen,
  Shield,
} from 'lucide-vue-next';
import type { SessionSummary } from '@agentdeck/protocol';
import { useConsoleStore } from '../../stores/console';
import { formatCompactNumber, formatPercent } from '../../lib/format';

const props = defineProps<{
  session: SessionSummary;
}>();

const store = useConsoleStore();

const statusBadge = computed(() => {
  switch (props.session.status) {
    case 'running':
      return {
        label: 'Running',
        cls: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
        dot: 'bg-emerald-400 animate-pulse',
      };
    case 'possibly_waiting':
      return {
        label: 'Waiting?',
        cls: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
        dot: 'bg-amber-400 animate-pulse',
      };
    case 'error':
      return {
        label: 'Error',
        cls: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
        dot: 'bg-rose-400',
      };
    default:
      return {
        label: 'Idle',
        cls: 'border-slate-700 bg-slate-800/60 text-slate-300',
        dot: 'bg-slate-400',
      };
  }
});

const primaryModel = computed(() => props.session.modelsUsed[0] ?? '');
</script>

<template>
  <div class="shrink-0 border-b border-[#222b3c] bg-[#0f141e]/90 px-4 py-2.5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <h1 class="truncate text-sm font-semibold text-slate-100">
            {{ session.title }}
          </h1>
          <span
            class="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium"
            :class="statusBadge.cls"
          >
            <span class="h-1.5 w-1.5 rounded-full" :class="statusBadge.dot"></span>
            {{ statusBadge.label }}
          </span>
        </div>

        <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
          <span class="inline-flex items-center gap-1 font-mono-code">
            <FolderOpen class="h-3 w-3 text-slate-500" />
            {{ session.workspacePath }}
          </span>
          <span class="font-mono-code text-slate-500" :title="session.sessionId">
            ID: {{ session.sessionId.slice(0, 8) }}
          </span>
          <span v-if="primaryModel" class="inline-flex items-center gap-1 font-mono-code text-sky-300/90">
            <Cpu class="h-3 w-3" />
            {{ primaryModel }}
          </span>
        </div>
      </div>

      <!-- Quick Inspector Jumps -->
      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition"
          :class="
            store.activeInspectorTab === 'plan'
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
              : 'border-[#263145] bg-[#141a26] text-slate-300 hover:bg-[#1c2536]'
          "
          @click="store.activeInspectorTab = 'plan'"
        >
          <FileCode2 class="h-3 w-3" />
          Plan
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition"
          :class="
            store.activeInspectorTab === 'walkthrough'
              ? 'border-violet-500/40 bg-violet-500/15 text-violet-200'
              : 'border-[#263145] bg-[#141a26] text-slate-300 hover:bg-[#1c2536]'
          "
          @click="store.activeInspectorTab = 'walkthrough'"
        >
          <BookOpenCheck class="h-3 w-3" />
          Walkthrough
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition"
          :class="
            store.activeInspectorTab === 'telemetry'
              ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
              : 'border-[#263145] bg-[#141a26] text-slate-300 hover:bg-[#1c2536]'
          "
          @click="store.activeInspectorTab = 'telemetry'"
        >
          <BarChart3 class="h-3 w-3" />
          流量
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition"
          :class="
            store.activeInspectorTab === 'permissions'
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
              : 'border-[#263145] bg-[#141a26] text-slate-300 hover:bg-[#1c2536]'
          "
          @click="store.openProjectPermissions(session.projectKey)"
        >
          <Shield class="h-3 w-3" />
          权限
        </button>
      </div>
    </div>

    <!-- Live Token Progress Strip -->
    <div
      class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-[#1e2738] bg-[#131926] px-2.5 py-1.5 font-mono-code text-[11px] tabular-nums"
    >
      <span class="inline-flex items-center gap-1 text-slate-400">
        <Activity class="h-3 w-3 text-sky-400" />
        步骤 <strong class="text-slate-100">{{ session.stepCount }}</strong>
      </span>
      <span class="text-slate-400">
        Total <strong class="text-slate-100">{{ formatCompactNumber(session.tokenSummary.totalTokens) }}</strong>
      </span>
      <span class="text-slate-400">
        In <strong class="text-sky-300">{{ formatCompactNumber(session.tokenSummary.inputTokens) }}</strong>
      </span>
      <span class="text-slate-400">
        Cache
        <strong class="text-emerald-300">
          {{ formatCompactNumber(session.tokenSummary.cacheReadTokens) }}
        </strong>
        <span class="text-emerald-400/80">
          ({{ formatPercent(session.tokenSummary.cacheHitRate) }})
        </span>
      </span>
      <span class="text-slate-400">
        Out <strong class="text-violet-300">{{ formatCompactNumber(session.tokenSummary.outputTokens) }}</strong>
      </span>
      <span v-if="session.diskSizeText" class="ml-auto text-slate-500">
        占用 {{ session.diskSizeText }}
      </span>
    </div>
  </div>
</template>

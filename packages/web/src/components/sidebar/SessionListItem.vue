<script setup lang="ts">
import { computed } from 'vue';
import { CornerDownRight } from 'lucide-vue-next';
import type { SessionSummary } from '@agentdeck/protocol';
import { formatCompactNumber, formatRelativeTime } from '../../lib/format';

const props = defineProps<{
  session: SessionSummary;
  selected: boolean;
  isSubagent: boolean;
}>();

defineEmits<{
  (e: 'select'): void;
}>();

const statusDotClass = computed(() => {
  switch (props.session.status) {
    case 'running':
      return 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)] animate-pulse';
    case 'possibly_waiting':
      return 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)] animate-pulse';
    case 'error':
      return 'bg-rose-400';
    default:
      return 'bg-slate-600';
  }
});

const statusTitle = computed(() => {
  switch (props.session.status) {
    case 'running':
      return '运行中';
    case 'possibly_waiting':
      return '可能等待审批或长命令执行';
    case 'error':
      return '最近步骤存在错误';
    default:
      return '空闲';
  }
});
</script>

<template>
  <button
    type="button"
    class="group flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-left transition"
    :class="[
      selected
        ? 'bg-sky-500/15 text-slate-100 ring-1 ring-sky-500/35'
        : 'text-slate-300 hover:bg-[#171e2d]',
      isSubagent ? 'pl-5' : '',
    ]"
    @click="$emit('select')"
  >
    <div class="flex items-center gap-1.5">
      <CornerDownRight v-if="isSubagent" class="h-3 w-3 shrink-0 text-slate-500" />
      <span
        class="h-2 w-2 shrink-0 rounded-full"
        :class="statusDotClass"
        :title="statusTitle"
      ></span>
      <span class="min-w-0 flex-1 truncate text-xs font-medium">
        {{ session.title || session.sessionId.slice(0, 8) }}
      </span>
    </div>

    <div class="flex items-center justify-between gap-1 pl-3.5 text-[10px] text-slate-500">
      <div class="flex items-center gap-1">
        <span
          class="rounded bg-sky-500/10 px-1 py-0.2 font-mono-code font-medium text-sky-400/90"
        >
          AGY
        </span>
        <span
          v-if="session.hasPlan"
          class="rounded bg-amber-500/15 px-1 py-0.2 font-mono-code font-semibold text-amber-300"
          title="包含实施计划 (Plan)"
        >
          P
        </span>
        <span
          v-if="session.hasWalkthrough"
          class="rounded bg-violet-500/15 px-1 py-0.2 font-mono-code font-semibold text-violet-300"
          title="包含执行总结 (Walkthrough)"
        >
          W
        </span>
        <span v-if="session.tokenSummary.totalTokens > 0" class="font-mono-code tabular-nums">
          {{ formatCompactNumber(session.tokenSummary.totalTokens) }}
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-1.5 font-mono-code tabular-nums">
        <span v-if="session.diskSizeText" class="text-slate-500">{{ session.diskSizeText }}</span>
        <span>{{ formatRelativeTime(session.updatedAt) }}</span>
      </div>
    </div>
  </button>
</template>

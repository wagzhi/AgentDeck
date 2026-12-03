<script setup lang="ts">
import { computed } from 'vue';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  Maximize2,
  Wrench,
} from 'lucide-vue-next';
import type { TimelineStep, ToolCallItem } from '@agentdeck/protocol';
import { formatClockTime, formatDuration } from '../../lib/format';

const props = defineProps<{
  toolCall?: ToolCallItem;
  resultStep?: TimelineStep;
  loadingFull?: boolean;
}>();

defineEmits<{
  (e: 'load-full', stepIndex: number): void;
}>();

const toolName = computed(
  () => props.toolCall?.name ?? props.resultStep?.pairedToolName ?? 'tool_execution'
);

const status = computed(() => {
  if (!props.resultStep) return 'PENDING';
  return props.resultStep.status;
});

const argsPreview = computed(() => {
  const args = props.toolCall?.args;
  if (args === undefined || args === null) return '';
  if (typeof args === 'string') return args;
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
});

const commandHeadline = computed(() => {
  const args = props.toolCall?.args;
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const obj = args as Record<string, unknown>;
    const candidate =
      obj.CommandLine ?? obj.Path ?? obj.query ?? obj.url ?? obj.toolSummary ?? obj.Action;
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim().replace(/\s+/g, ' ').slice(0, 120);
    }
  }
  return '';
});

const statusStyle = computed(() => {
  switch (status.value) {
    case 'DONE':
      return {
        border: 'border-[#253147]',
        badge: 'bg-emerald-500/15 text-emerald-300',
        label: 'DONE',
      };
    case 'ERROR':
      return {
        border: 'border-rose-500/40',
        badge: 'bg-rose-500/15 text-rose-300',
        label: 'ERROR',
      };
    default:
      return {
        border: 'border-amber-500/35',
        badge: 'bg-amber-500/15 text-amber-300',
        label: status.value === 'RUNNING' ? 'RUNNING' : 'AWAITING',
      };
  }
});
</script>

<template>
  <details
    class="group rounded-md border bg-[#0e131e] transition"
    :class="statusStyle.border"
    :open="status === 'ERROR'"
  >
    <summary
      class="flex cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-[#151c2c]"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <ChevronRight class="h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform group-open:rotate-90" />
        <Wrench class="h-3.5 w-3.5 shrink-0 text-sky-400" />
        <span class="shrink-0 font-mono-code font-semibold text-slate-200">{{ toolName }}</span>
        <span
          v-if="commandHeadline"
          class="min-w-0 truncate font-mono-code text-[11px] text-slate-400"
        >
          {{ commandHeadline }}
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-2 font-mono-code text-[10px]">
        <span
          v-if="resultStep?.durationMs !== undefined"
          class="inline-flex items-center gap-0.5 text-slate-400 tabular-nums"
        >
          <Clock class="h-3 w-3" />
          {{ formatDuration(resultStep.durationMs) }}
        </span>
        <span
          v-if="resultStep"
          class="text-slate-500"
        >
          #{{ resultStep.stepIndex }}
        </span>
        <span
          class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold"
          :class="statusStyle.badge"
        >
          <CheckCircle2 v-if="status === 'DONE'" class="h-3 w-3" />
          <AlertCircle v-else-if="status === 'ERROR'" class="h-3 w-3" />
          <Loader2 v-else class="h-3 w-3 animate-spin" />
          {{ statusStyle.label }}
        </span>
      </div>
    </summary>

    <div class="space-y-2 border-t border-[#1e2738] p-2.5 text-xs">
      <!-- Arguments -->
      <div v-if="argsPreview">
        <div class="mb-1 font-mono-code text-[10px] uppercase tracking-wider text-slate-500">
          Arguments
        </div>
        <pre
          class="max-h-52 overflow-auto rounded border border-[#1f293b] bg-[#0a0e16] p-2 font-mono-code text-[11px] text-sky-200/90"
        >{{ argsPreview }}</pre>
      </div>

      <!-- Error -->
      <div
        v-if="resultStep?.error"
        class="rounded border border-rose-500/35 bg-rose-950/30 p-2 font-mono-code text-[11px] text-rose-200"
      >
        {{ resultStep.error }}
      </div>

      <!-- Result Content -->
      <div v-if="resultStep?.content">
        <div class="mb-1 flex items-center justify-between">
          <span class="font-mono-code text-[10px] uppercase tracking-wider text-slate-500">
            Output · {{ formatClockTime(resultStep.createdAt) }}
            <span v-if="resultStep.isFullContent" class="ml-1 text-emerald-400">(完整内容)</span>
          </span>

          <button
            v-if="resultStep.truncatedFields?.length && !resultStep.isFullContent"
            type="button"
            class="inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
            :disabled="loadingFull"
            @click="$emit('load-full', resultStep.stepIndex)"
          >
            <Maximize2 class="h-3 w-3" />
            {{ loadingFull ? '正在加载 transcript_full...' : '加载完整输出' }}
          </button>
        </div>

        <pre
          class="max-h-80 overflow-auto rounded border border-[#1f293b] bg-[#090d14] p-2.5 font-mono-code text-[11px] leading-relaxed whitespace-pre-wrap text-slate-300"
        >{{ resultStep.content }}</pre>
      </div>
    </div>
  </details>
</template>

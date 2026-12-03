<script setup lang="ts">
import { ChevronRight, User } from 'lucide-vue-next';
import type { TimelineStep } from '@agentdeck/protocol';
import { formatClockTime } from '../../lib/format';

defineProps<{
  step: TimelineStep;
  loadingFull: boolean;
}>();

defineEmits<{
  (e: 'load-full'): void;
}>();
</script>

<template>
  <article class="rounded-lg border border-sky-500/25 bg-[#121a2a] p-3">
    <div class="mb-2 flex items-center justify-between text-[11px]">
      <div class="flex items-center gap-1.5 font-medium text-sky-300">
        <User class="h-3.5 w-3.5" />
        <span>USER</span>
        <span class="font-mono-code text-slate-500">#{{ step.stepIndex }}</span>
      </div>
      <div class="flex items-center gap-2 font-mono-code text-slate-500">
        <button
          v-if="step.truncatedFields?.length && !step.isFullContent"
          type="button"
          class="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
          :disabled="loadingFull"
          @click="$emit('load-full')"
        >
          {{ loadingFull ? '加载中...' : '加载完整输入' }}
        </button>
        <span>{{ formatClockTime(step.createdAt) }}</span>
      </div>
    </div>

    <div class="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-100">
      {{ step.userRequestText || step.content || '(空输入)' }}
    </div>

    <details
      v-if="step.metadataText"
      class="group mt-2.5 rounded border border-[#222e44] bg-[#0d1320]"
    >
      <summary
        class="flex cursor-pointer list-none items-center gap-1 px-2.5 py-1.5 text-[11px] text-slate-400 hover:text-slate-200"
      >
        <ChevronRight class="h-3 w-3 transition-transform group-open:rotate-90" />
        <span>附加元信息 (ADDITIONAL_METADATA · {{ step.metadataText.length }} 字符)</span>
      </summary>
      <pre
        class="max-h-56 overflow-auto border-t border-[#1e2738] p-2.5 font-mono-code text-[11px] whitespace-pre-wrap text-slate-400"
      >{{ step.metadataText }}</pre>
    </details>
  </article>
</template>

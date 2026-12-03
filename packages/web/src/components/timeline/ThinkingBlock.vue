<script setup lang="ts">
import { Brain, ChevronRight } from 'lucide-vue-next';

defineProps<{
  thinking: string;
}>();
</script>

<template>
  <details class="group my-2 rounded-md border border-violet-500/25 bg-violet-950/15">
    <summary
      class="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-violet-300 hover:text-violet-200"
    >
      <ChevronRight class="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" />
      <Brain class="h-3.5 w-3.5 shrink-0 text-violet-400" />
      <span>思考过程 (Thinking · {{ thinking.length }} 字符)</span>
    </summary>
    <div
      class="max-h-80 overflow-y-auto border-t border-violet-500/20 px-3 py-2 font-mono-code text-[11.5px] leading-relaxed whitespace-pre-wrap text-violet-100/80"
    >
      {{ thinking }}
    </div>
  </details>
</template>

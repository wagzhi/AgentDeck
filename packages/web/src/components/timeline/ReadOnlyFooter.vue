<script setup lang="ts">
import { computed } from 'vue';
import { Eye, Radio } from 'lucide-vue-next';
import { useConsoleStore } from '../../stores/console';
import { formatClockTime } from '../../lib/format';

const store = useConsoleStore();

const lastSyncLabel = computed(() => {
  if (!store.lastEventAt) return '已就绪';
  return `最近事件 ${formatClockTime(new Date(store.lastEventAt).toISOString())}`;
});
</script>

<template>
  <footer
    class="flex shrink-0 items-center justify-between border-t border-[#222b3c] bg-[#0f141e] px-4 py-2 text-[11px] text-slate-400"
  >
    <div class="flex items-center gap-2">
      <Eye class="h-3.5 w-3.5 text-sky-400" />
      <span>
        {{
          store.canControlCurrentAgent
            ? '交互控制模式已启用'
            : '第一期只读观测模式（Observer Mode）· 不干扰终端中正在运行的 agy 任务'
        }}
      </span>
    </div>

    <div class="flex items-center gap-2 font-mono-code text-[11px] text-slate-500">
      <Radio class="h-3 w-3 text-emerald-400/80" />
      <span>{{ lastSyncLabel }}</span>
    </div>
  </footer>
</template>

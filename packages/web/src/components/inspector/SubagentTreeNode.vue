<script setup lang="ts">
import { CornerDownRight } from 'lucide-vue-next';
import type { SubagentNode } from '@agentdeck/protocol';
import { formatRelativeTime } from '../../lib/format';

defineProps<{
  node: SubagentNode;
  depth?: number;
}>();

defineEmits<{
  (e: 'jump', sessionId: string): void;
}>();
</script>

<template>
  <div>
    <button
      type="button"
      class="flex w-full items-center justify-between gap-2 rounded-md border border-[#222b3c] bg-[#141a26] px-2.5 py-1.5 text-left text-xs transition hover:border-sky-500/40 hover:bg-[#1a2233]"
      :style="{ marginLeft: `${(depth ?? 0) * 14}px` }"
      @click="$emit('jump', node.sessionId)"
    >
      <div class="flex min-w-0 flex-1 items-center gap-1.5">
        <CornerDownRight class="h-3.5 w-3.5 shrink-0 text-sky-400" />
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="
            node.status === 'running'
              ? 'bg-emerald-400 animate-pulse'
              : node.status === 'error'
                ? 'bg-rose-400'
                : 'bg-slate-500'
          "
        ></span>
        <span class="truncate font-medium text-slate-200">{{ node.title }}</span>
        <span
          v-if="node.agentName"
          class="rounded bg-violet-500/15 px-1 py-0.2 font-mono-code text-[10px] text-violet-300"
        >
          {{ node.agentName }}
        </span>
      </div>
      <span class="shrink-0 font-mono-code text-[10px] text-slate-500">
        {{ node.stepCount }} 步 · {{ formatRelativeTime(node.updatedAt) }}
      </span>
    </button>

    <div v-if="node.children.length > 0" class="mt-1 space-y-1">
      <SubagentTreeNode
        v-for="child in node.children"
        :key="child.sessionId"
        :node="child"
        :depth="(depth ?? 0) + 1"
        @jump="$emit('jump', $event)"
      />
    </div>
  </div>
</template>

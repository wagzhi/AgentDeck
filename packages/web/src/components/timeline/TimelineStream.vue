<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import {
  AlertTriangle,
  ArrowDown,
  Bot,
  Info,
} from 'lucide-vue-next';
import type { TimelineStep } from '@agentdeck/protocol';
import { useConsoleStore } from '../../stores/console';
import { formatClockTime, formatCompactNumber } from '../../lib/format';
import SafeMarkdown from '../common/SafeMarkdown.vue';
import UserRequestCard from './UserRequestCard.vue';
import ThinkingBlock from './ThinkingBlock.vue';
import ToolExecutionCard from './ToolExecutionCard.vue';

const store = useConsoleStore();
const scrollerRef = ref<HTMLElement | null>(null);
const autoFollow = ref(true);
const showScrollToBottom = ref(false);

type StepFilter = 'all' | 'conversation' | 'tools' | 'errors';
const stepFilter = ref<StepFilter>('all');

const filterButtons: Array<{ id: StepFilter; label: string }> = [
  { id: 'all', label: '全部步骤' },
  { id: 'conversation', label: '对话与思考' },
  { id: 'tools', label: '工具调用' },
  { id: 'errors', label: '仅错误' },
];

interface RenderBlock {
  key: string;
  kind: 'user' | 'planner' | 'orphan_tool' | 'error' | 'system';
  step: TimelineStep;
  pairedResults?: Map<number, TimelineStep>;
}

const renderBlocks = computed<RenderBlock[]>(() => {
  const steps = store.currentTimeline?.steps ?? [];
  const consumedIndices = new Set<number>();

  // Map GENERIC tool result steps to their originating PLANNER_RESPONSE step
  const resultsByPlanner = new Map<number, Map<number, TimelineStep>>();
  for (const s of steps) {
    if (
      s.type === 'GENERIC' &&
      s.pairedFromStepIndex !== undefined &&
      s.pairedCallIndex !== undefined
    ) {
      let map = resultsByPlanner.get(s.pairedFromStepIndex);
      if (!map) {
        map = new Map<number, TimelineStep>();
        resultsByPlanner.set(s.pairedFromStepIndex, map);
      }
      map.set(s.pairedCallIndex, s);
      consumedIndices.add(s.stepIndex);
    }
  }

  const blocks: RenderBlock[] = [];
  for (const s of steps) {
    if (consumedIndices.has(s.stepIndex)) continue;

    if (s.type === 'USER_INPUT') {
      blocks.push({ key: `step-${s.stepIndex}`, kind: 'user', step: s });
    } else if (s.type === 'PLANNER_RESPONSE') {
      blocks.push({
        key: `step-${s.stepIndex}`,
        kind: 'planner',
        step: s,
        pairedResults: resultsByPlanner.get(s.stepIndex),
      });
    } else if (s.type === 'GENERIC') {
      blocks.push({ key: `step-${s.stepIndex}`, kind: 'orphan_tool', step: s });
    } else if (s.type === 'ERROR_MESSAGE') {
      blocks.push({ key: `step-${s.stepIndex}`, kind: 'error', step: s });
    } else {
      blocks.push({ key: `step-${s.stepIndex}`, kind: 'system', step: s });
    }
  }

  return blocks.filter((b) => {
    if (stepFilter.value === 'all') return true;
    if (stepFilter.value === 'conversation') {
      return (
        b.kind === 'user' ||
        (b.kind === 'planner' && Boolean(b.step.content || b.step.thinking))
      );
    }
    if (stepFilter.value === 'tools') {
      return (
        b.kind === 'orphan_tool' ||
        (b.kind === 'planner' && Boolean(b.step.toolCalls?.length))
      );
    }
    if (stepFilter.value === 'errors') {
      if (b.kind === 'error' || b.step.status === 'ERROR') return true;
      if (b.pairedResults) {
        return [...b.pairedResults.values()].some((r) => r.status === 'ERROR');
      }
      return false;
    }
    return true;
  });
});

function isStepLoadingFull(stepIndex: number): boolean {
  const sid = store.selectedSessionId;
  if (!sid) return false;
  return Boolean(store.loadingFullSteps[`${sid}:${stepIndex}`]);
}

function requestLoadFull(stepIndex: number) {
  const sid = store.selectedSessionId;
  if (!sid) return;
  void store.loadFullStep(sid, stepIndex);
}

function handleScroll() {
  const el = scrollerRef.value;
  if (!el) return;
  const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
  const nearBottom = distanceToBottom < 80;
  autoFollow.value = nearBottom;
  showScrollToBottom.value = !nearBottom;
}

async function scrollToBottom() {
  await nextTick();
  const el = scrollerRef.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
  autoFollow.value = true;
  showScrollToBottom.value = false;
}

watch(
  () => store.currentTimeline?.steps.length,
  () => {
    if (autoFollow.value) {
      void scrollToBottom();
    }
  }
);

watch(
  () => store.selectedSessionId,
  () => {
    autoFollow.value = true;
    void scrollToBottom();
  }
);
</script>

<template>
  <div class="relative flex min-h-0 flex-col">
    <!-- Filter Bar -->
    <div
      class="flex shrink-0 items-center justify-between border-b border-[#1c2434] bg-[#0d111a] px-4 py-1.5"
    >
      <div class="flex items-center gap-1">
        <button
          v-for="btn in filterButtons"
          :key="btn.id"
          type="button"
          class="rounded px-2 py-0.5 text-[11px] font-medium transition"
          :class="
            stepFilter === btn.id
              ? 'bg-[#1c2638] text-sky-300'
              : 'text-slate-400 hover:bg-[#151c29] hover:text-slate-200'
          "
          @click="stepFilter = btn.id"
        >
          {{ btn.label }}
        </button>
      </div>

      <span class="font-mono-code text-[11px] text-slate-500">
        显示 {{ renderBlocks.length }} 组 · 共 {{ store.currentTimeline?.steps.length ?? 0 }} 步
      </span>
    </div>

    <!-- Scrollable Timeline Feed -->
    <div
      ref="scrollerRef"
      class="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3"
      @scroll="handleScroll"
    >
      <div
        v-if="store.loadingTimeline && renderBlocks.length === 0"
        class="py-12 text-center text-xs text-slate-500"
      >
        正在加载 transcript.jsonl 执行轨迹...
      </div>

      <div
        v-else-if="renderBlocks.length === 0"
        class="py-12 text-center text-xs text-slate-500"
      >
        暂无可显示的步骤记录
      </div>

      <template v-for="block in renderBlocks" :key="block.key">
        <!-- User Request -->
        <UserRequestCard
          v-if="block.kind === 'user'"
          :step="block.step"
          :loading-full="isStepLoadingFull(block.step.stepIndex)"
          @load-full="requestLoadFull(block.step.stepIndex)"
        />

        <!-- Planner Response (Thinking + Markdown + Paired Tool Cards) -->
        <article
          v-else-if="block.kind === 'planner'"
          class="rounded-lg border border-[#222b3c] bg-[#111622] p-3"
        >
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div class="flex items-center gap-1.5 font-medium text-slate-200">
              <Bot class="h-3.5 w-3.5 text-emerald-400" />
              <span>ASSISTANT</span>
              <span class="font-mono-code text-slate-500">#{{ block.step.stepIndex }}</span>
              <span
                v-if="block.step.model"
                class="rounded bg-[#1a2233] px-1.5 py-0.2 font-mono-code text-[10px] text-sky-300"
              >
                {{ block.step.model }}
              </span>
            </div>

            <div class="flex items-center gap-2 font-mono-code text-[10px] text-slate-500 tabular-nums">
              <span v-if="block.step.tokens">
                in {{ formatCompactNumber(block.step.tokens.inputTokens) }}
                · cache {{ formatCompactNumber(block.step.tokens.cacheReadTokens) }}
                · out {{ formatCompactNumber(block.step.tokens.outputTokens) }}
              </span>
              <span>{{ formatClockTime(block.step.createdAt) }}</span>
            </div>
          </div>

          <ThinkingBlock v-if="block.step.thinking" :thinking="block.step.thinking" />

          <div v-if="block.step.content" class="my-1.5">
            <SafeMarkdown :source="block.step.content" />
          </div>

          <!-- Paired Tool Execution Cards -->
          <div
            v-if="block.step.toolCalls?.length && stepFilter !== 'conversation'"
            class="mt-2.5 space-y-1.5"
          >
            <ToolExecutionCard
              v-for="(call, idx) in block.step.toolCalls"
              :key="`${block.step.stepIndex}-tc-${idx}`"
              :tool-call="call"
              :result-step="block.pairedResults?.get(idx)"
              :loading-full="
                block.pairedResults?.get(idx)
                  ? isStepLoadingFull(block.pairedResults.get(idx)!.stepIndex)
                  : false
              "
              @load-full="requestLoadFull"
            />
          </div>
        </article>

        <!-- Unpaired / Orphan GENERIC Tool Output -->
        <ToolExecutionCard
          v-else-if="block.kind === 'orphan_tool'"
          :result-step="block.step"
          :loading-full="isStepLoadingFull(block.step.stepIndex)"
          @load-full="requestLoadFull"
        />

        <!-- Error Message -->
        <article
          v-else-if="block.kind === 'error'"
          class="rounded-lg border border-rose-500/40 bg-rose-950/25 p-3 text-xs text-rose-200"
        >
          <div class="mb-1 flex items-center justify-between font-medium">
            <span class="inline-flex items-center gap-1.5">
              <AlertTriangle class="h-3.5 w-3.5 text-rose-400" />
              ERROR #{{ block.step.stepIndex }}
            </span>
            <span class="font-mono-code text-[10px] text-rose-300/70">
              {{ formatClockTime(block.step.createdAt) }}
            </span>
          </div>
          <pre class="whitespace-pre-wrap font-mono-code text-[11px]">{{ block.step.error || block.step.content }}</pre>
        </article>

        <!-- System Message -->
        <details
          v-else
          class="group rounded-md border border-[#1e2738] bg-[#0e131d] text-xs text-slate-400"
        >
          <summary class="flex cursor-pointer list-none items-center justify-between px-3 py-1.5">
            <span class="inline-flex items-center gap-1.5 font-mono-code text-[11px]">
              <Info class="h-3.5 w-3.5 text-slate-500" />
              SYSTEM #{{ block.step.stepIndex }}
            </span>
            <span class="font-mono-code text-[10px] text-slate-500">
              {{ formatClockTime(block.step.createdAt) }}
            </span>
          </summary>
          <pre
            class="max-h-56 overflow-auto border-t border-[#1e2738] p-2.5 font-mono-code text-[11px] whitespace-pre-wrap text-slate-400"
          >{{ block.step.content }}</pre>
        </details>
      </template>
    </div>

    <!-- Floating Scroll-to-Bottom Button -->
    <button
      v-if="showScrollToBottom"
      type="button"
      class="absolute right-5 bottom-4 inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-[#121a2a]/95 px-3 py-1.5 text-xs font-medium text-sky-300 shadow-lg backdrop-blur transition hover:bg-sky-500/20"
      @click="scrollToBottom"
    >
      <ArrowDown class="h-3.5 w-3.5" />
      回到底部
    </button>
  </div>
</template>

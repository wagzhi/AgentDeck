<script setup lang="ts">
import { computed } from 'vue';
import {
  ArrowUpLeft,
  BarChart3,
  Cpu,
  GitBranch,
  Wrench,
} from 'lucide-vue-next';
import { useConsoleStore } from '../../stores/console';
import { formatCompactNumber, formatPercent } from '../../lib/format';
import SubagentTreeNode from './SubagentTreeNode.vue';

const store = useConsoleStore();

const telemetry = computed(() => store.currentTelemetry);

const maxStepTokens = computed(() => {
  const series = telemetry.value?.stepSeries ?? [];
  let max = 1;
  for (const pt of series) {
    const sum = pt.inputTokens + pt.cacheReadTokens + pt.outputTokens;
    if (sum > max) max = sum;
  }
  return max;
});

const maxModelTokens = computed(() => {
  const models = telemetry.value?.modelBreakdown ?? [];
  return Math.max(1, ...models.map((m) => m.totalTokens));
});

function jumpToSession(sessionId: string) {
  void store.selectSession(sessionId);
}
</script>

<template>
  <div class="h-full overflow-y-auto p-3.5 text-xs">
    <div
      v-if="!telemetry"
      class="flex h-full flex-col items-center justify-center gap-2 text-slate-500"
    >
      <BarChart3 class="h-8 w-8 text-slate-700" />
      <span>{{ store.loadingTelemetry ? '正在统计 Token 流量...' : '暂无流量统计数据' }}</span>
    </div>

    <div v-else class="space-y-4">
      <!-- KPI Grid -->
      <section class="grid grid-cols-2 gap-2">
        <div class="rounded-lg border border-[#222b3c] bg-[#141a26] p-2.5">
          <div class="text-[10px] uppercase tracking-wider text-slate-500">Total Tokens</div>
          <div class="mt-1 font-mono-code text-lg font-bold text-slate-100 tabular-nums">
            {{ formatCompactNumber(telemetry.tokenSummary.totalTokens) }}
          </div>
          <div class="mt-0.5 text-[10px] text-slate-500">
            共 {{ telemetry.stepSeries.length }} 轮模型调用
          </div>
        </div>

        <div class="rounded-lg border border-emerald-500/25 bg-[#121e21] p-2.5">
          <div class="text-[10px] uppercase tracking-wider text-emerald-400/80">Cache 命中率</div>
          <div class="mt-1 font-mono-code text-lg font-bold text-emerald-300 tabular-nums">
            {{ formatPercent(telemetry.tokenSummary.cacheHitRate) }}
          </div>
          <div class="mt-0.5 font-mono-code text-[10px] text-emerald-400/70 tabular-nums">
            命中 {{ formatCompactNumber(telemetry.tokenSummary.cacheReadTokens) }}
          </div>
        </div>

        <div class="rounded-lg border border-[#222b3c] bg-[#141a26] p-2.5">
          <div class="text-[10px] uppercase tracking-wider text-slate-500">Uncached Input</div>
          <div class="mt-1 font-mono-code text-base font-semibold text-sky-300 tabular-nums">
            {{ formatCompactNumber(telemetry.tokenSummary.inputTokens) }}
          </div>
        </div>

        <div class="rounded-lg border border-[#222b3c] bg-[#141a26] p-2.5">
          <div class="text-[10px] uppercase tracking-wider text-slate-500">Output Tokens</div>
          <div class="mt-1 font-mono-code text-base font-semibold text-violet-300 tabular-nums">
            {{ formatCompactNumber(telemetry.tokenSummary.outputTokens) }}
          </div>
        </div>
      </section>

      <!-- Per-Turn Token Bar Chart (Lightweight SVG) -->
      <section
        v-if="telemetry.stepSeries.length > 0"
        class="rounded-lg border border-[#222b3c] bg-[#131926] p-3"
      >
        <div class="mb-2 flex items-center justify-between">
          <h3 class="font-semibold text-slate-200">每轮上下文 Token 消耗分布</h3>
          <div class="flex items-center gap-2 text-[10px] text-slate-400">
            <span class="inline-flex items-center gap-1">
              <span class="h-2 w-2 rounded-sm bg-emerald-400"></span>Cache
            </span>
            <span class="inline-flex items-center gap-1">
              <span class="h-2 w-2 rounded-sm bg-sky-400"></span>Input
            </span>
            <span class="inline-flex items-center gap-1">
              <span class="h-2 w-2 rounded-sm bg-violet-400"></span>Out
            </span>
          </div>
        </div>

        <svg
          class="h-28 w-full"
          :viewBox="`0 0 ${Math.max(240, telemetry.stepSeries.length * 14)} 100`"
          preserveAspectRatio="none"
          role="img"
          aria-label="每轮 Token 消耗柱状图"
        >
          <g
            v-for="(pt, idx) in telemetry.stepSeries"
            :key="pt.stepIndex"
            :transform="`translate(${idx * 14 + 2}, 0)`"
          >
            <!-- Cache Read (bottom) -->
            <rect
              x="0"
              :y="100 - (pt.cacheReadTokens / maxStepTokens) * 92"
              width="10"
              :height="(pt.cacheReadTokens / maxStepTokens) * 92"
              fill="#34d399"
              rx="1"
            >
              <title>Step #{{ pt.stepIndex }} ({{ pt.model }}) · Cache: {{ pt.cacheReadTokens }}</title>
            </rect>
            <!-- Uncached Input (middle) -->
            <rect
              x="0"
              :y="
                100 -
                ((pt.cacheReadTokens + pt.inputTokens) / maxStepTokens) * 92
              "
              width="10"
              :height="(pt.inputTokens / maxStepTokens) * 92"
              fill="#38bdf8"
              rx="1"
            >
              <title>Step #{{ pt.stepIndex }} ({{ pt.model }}) · Input: {{ pt.inputTokens }}</title>
            </rect>
            <!-- Output (top) -->
            <rect
              x="0"
              :y="
                100 -
                ((pt.cacheReadTokens + pt.inputTokens + pt.outputTokens) / maxStepTokens) * 92
              "
              width="10"
              :height="Math.max(1.5, (pt.outputTokens / maxStepTokens) * 92)"
              fill="#a78bfa"
              rx="1"
            >
              <title>Step #{{ pt.stepIndex }} ({{ pt.model }}) · Output: {{ pt.outputTokens }}</title>
            </rect>
          </g>
        </svg>
      </section>

      <!-- Model Distribution -->
      <section
        v-if="telemetry.modelBreakdown.length > 0"
        class="rounded-lg border border-[#222b3c] bg-[#131926] p-3"
      >
        <h3 class="mb-2 flex items-center gap-1.5 font-semibold text-slate-200">
          <Cpu class="h-3.5 w-3.5 text-sky-400" />
          模型消耗分布
        </h3>
        <div class="space-y-2.5">
          <div v-for="m in telemetry.modelBreakdown" :key="m.model" class="space-y-1">
            <div class="flex items-center justify-between font-mono-code text-[11px]">
              <span class="truncate text-slate-200">{{ m.model }}</span>
              <span class="shrink-0 text-slate-400 tabular-nums">
                {{ formatCompactNumber(m.totalTokens) }} ({{ m.stepCount }} 轮)
              </span>
            </div>
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#1e2738]">
              <div
                class="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400"
                :style="{ width: `${Math.max(4, (m.totalTokens / maxModelTokens) * 100)}%` }"
              ></div>
            </div>
          </div>
        </div>
      </section>

      <!-- Tool Call Frequency -->
      <section
        v-if="telemetry.toolCallCounts.length > 0"
        class="rounded-lg border border-[#222b3c] bg-[#131926] p-3"
      >
        <h3 class="mb-2 flex items-center gap-1.5 font-semibold text-slate-200">
          <Wrench class="h-3.5 w-3.5 text-amber-400" />
          工具调用统计
        </h3>
        <div class="space-y-1.5">
          <div
            v-for="tool in telemetry.toolCallCounts.slice(0, 12)"
            :key="tool.toolName"
            class="flex items-center justify-between rounded bg-[#0e131e] px-2 py-1 font-mono-code text-[11px]"
          >
            <span class="truncate text-slate-300">{{ tool.toolName }}</span>
            <div class="flex shrink-0 items-center gap-2 tabular-nums">
              <span class="text-slate-400">{{ tool.count }} 次</span>
              <span
                v-if="tool.errorCount > 0"
                class="rounded bg-rose-500/20 px-1.5 py-0.2 text-[10px] text-rose-300"
              >
                {{ tool.errorCount }} 错
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- Subagent Tree & Parent Link -->
      <section class="rounded-lg border border-[#222b3c] bg-[#131926] p-3">
        <h3 class="mb-2 flex items-center gap-1.5 font-semibold text-slate-200">
          <GitBranch class="h-3.5 w-3.5 text-violet-400" />
          子代理（Subagent）层级关系
        </h3>

        <button
          v-if="telemetry.parentSessionId"
          type="button"
          class="mb-2 inline-flex items-center gap-1.5 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20"
          @click="jumpToSession(telemetry.parentSessionId)"
        >
          <ArrowUpLeft class="h-3.5 w-3.5" />
          返回父会话 ({{ telemetry.parentSessionId.slice(0, 8) }})
        </button>

        <div v-if="telemetry.subagentTree.length > 0" class="space-y-1.5">
          <SubagentTreeNode
            v-for="node in telemetry.subagentTree"
            :key="node.sessionId"
            :node="node"
            @jump="jumpToSession"
          />
        </div>
        <p v-else class="text-[11px] text-slate-500">当前会话未派生子代理任务。</p>
      </section>
    </div>
  </div>
</template>

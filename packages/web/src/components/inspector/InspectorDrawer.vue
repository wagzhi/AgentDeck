<script setup lang="ts">
import { computed } from 'vue';
import {
  BarChart3,
  BookOpenCheck,
  FileCode2,
  Shield,
} from 'lucide-vue-next';
import { useConsoleStore, type InspectorTab } from '../../stores/console';
import PlanTab from './PlanTab.vue';
import WalkthroughTab from './WalkthroughTab.vue';
import TelemetryTab from './TelemetryTab.vue';
import PermissionsTab from './PermissionsTab.vue';

const store = useConsoleStore();

const planCount = computed(
  () => store.currentArtifacts.filter((a) => a.kind === 'plan' || a.kind === 'task').length
);

const walkthroughCount = computed(
  () => store.currentArtifacts.filter((a) => a.kind === 'walkthrough' || a.kind === 'other').length
);

const tabs = computed<
  Array<{ id: InspectorTab; label: string; badge?: number }>
>(() => [
  { id: 'plan', label: 'Plan', badge: planCount.value || undefined },
  { id: 'walkthrough', label: 'Walkthrough', badge: walkthroughCount.value || undefined },
  { id: 'telemetry', label: '流量' },
  { id: 'permissions', label: '权限' },
]);
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- Drawer Tab Bar -->
    <div
      class="grid shrink-0 grid-cols-4 border-b border-[#222b3c] bg-[#0e131d] p-1 text-xs"
      role="tablist"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        :aria-selected="store.activeInspectorTab === tab.id"
        class="inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium transition"
        :class="
          store.activeInspectorTab === tab.id
            ? 'bg-[#1b2436] text-sky-300 shadow-sm'
            : 'text-slate-400 hover:bg-[#151c29] hover:text-slate-200'
        "
        @click="store.activeInspectorTab = tab.id"
      >
        <FileCode2 v-if="tab.id === 'plan'" class="h-3.5 w-3.5 shrink-0" />
        <BookOpenCheck v-else-if="tab.id === 'walkthrough'" class="h-3.5 w-3.5 shrink-0" />
        <BarChart3 v-else-if="tab.id === 'telemetry'" class="h-3.5 w-3.5 shrink-0" />
        <Shield v-else class="h-3.5 w-3.5 shrink-0" />
        <span class="truncate">{{ tab.label }}</span>
        <span
          v-if="tab.badge"
          class="rounded-full bg-sky-500/20 px-1.5 py-0.2 font-mono-code text-[10px] text-sky-300"
        >
          {{ tab.badge }}
        </span>
      </button>
    </div>

    <!-- Active Tab Panel -->
    <div class="min-h-0 flex-1 overflow-hidden">
      <PlanTab v-if="store.activeInspectorTab === 'plan'" />
      <WalkthroughTab v-else-if="store.activeInspectorTab === 'walkthrough'" />
      <TelemetryTab v-else-if="store.activeInspectorTab === 'telemetry'" />
      <PermissionsTab v-else />
    </div>
  </div>
</template>

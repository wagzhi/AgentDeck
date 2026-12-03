<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { FileCode2 } from 'lucide-vue-next';
import { useConsoleStore } from '../../stores/console';
import ArtifactMarkdownView from './ArtifactMarkdownView.vue';

const store = useConsoleStore();
const selectedArtifactId = ref<string | null>(null);

const planArtifacts = computed(() =>
  store.currentArtifacts.filter((a) => a.kind === 'plan' || a.kind === 'task')
);

watch(
  [() => store.selectedSessionId, planArtifacts],
  ([sid, list]) => {
    if (!sid || list.length === 0) {
      selectedArtifactId.value = null;
      return;
    }
    const stillExists = list.some((a) => a.artifactId === selectedArtifactId.value);
    const nextId = stillExists ? selectedArtifactId.value! : list[0]!.artifactId;
    selectedArtifactId.value = nextId;

    const cacheKey = store.artifactCacheKey(sid, nextId);
    if (!store.artifactContentByKey[cacheKey]) {
      void store.readArtifact(sid, nextId);
    }
  },
  { immediate: true }
);

const activeDetail = computed(() => {
  const sid = store.selectedSessionId;
  const aid = selectedArtifactId.value;
  if (!sid || !aid) return null;
  return store.artifactContentByKey[store.artifactCacheKey(sid, aid)] ?? null;
});

function pickArtifact(artifactId: string) {
  selectedArtifactId.value = artifactId;
  const sid = store.selectedSessionId;
  if (!sid) return;
  const cacheKey = store.artifactCacheKey(sid, artifactId);
  if (!store.artifactContentByKey[cacheKey]) {
    void store.readArtifact(sid, artifactId);
  }
}
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- Multi-plan selector -->
    <div
      v-if="planArtifacts.length > 1"
      class="flex shrink-0 flex-wrap gap-1 border-b border-[#222b3c] bg-[#0e131d] px-2.5 py-1.5"
    >
      <button
        v-for="art in planArtifacts"
        :key="art.artifactId"
        type="button"
        class="rounded px-2 py-0.5 font-mono-code text-[11px] transition"
        :class="
          selectedArtifactId === art.artifactId
            ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
            : 'bg-[#161d2b] text-slate-400 hover:text-slate-200'
        "
        @click="pickArtifact(art.artifactId)"
      >
        {{ art.fileName }}
      </button>
    </div>

    <ArtifactMarkdownView
      v-if="activeDetail"
      :artifact="activeDetail"
      class="min-h-0 flex-1"
    />

    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-slate-500"
    >
      <FileCode2 class="h-8 w-8 text-slate-700" />
      <p>当前会话暂无 implementation_plan.md / *_plan.md 产物</p>
      <p class="text-[11px] text-slate-600">
        一旦 agy CLI 在 brain 目录落盘计划文档，此处将自动热更新。
      </p>
    </div>
  </div>
</template>

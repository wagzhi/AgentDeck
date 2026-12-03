<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import {
  Check,
  Copy,
  Download,
  FileCode,
  ListTree,
  Sparkles,
} from 'lucide-vue-next';
import type { ArtifactDetail } from '@agentdeck/protocol';
import { formatFileSize, formatRelativeTime } from '../../lib/format';
import {
  exportArtifactAsMarkdown,
  exportArtifactAsStandaloneHtml,
} from '../../lib/export-markdown';
import { renderMarkdown, sanitizeHtmlString, type TocHeading } from '../../lib/markdown';
import SafeMarkdown from '../common/SafeMarkdown.vue';

const props = defineProps<{
  artifact: ArtifactDetail;
  allowHtmlExport?: boolean;
}>();

const scrollerRef = ref<HTMLElement | null>(null);
const headings = ref<TocHeading[]>([]);
const showToc = ref(false);
const copiedRaw = ref(false);

// Preserve scroll position smoothly when artifact hot-reloads via SSE
watch(
  () => props.artifact.hash,
  async () => {
    const el = scrollerRef.value;
    if (!el) return;
    const savedScrollTop = el.scrollTop;
    await nextTick();
    el.scrollTop = savedScrollTop;
  }
);

function jumpToHeading(id: string) {
  const root = scrollerRef.value;
  if (!root) return;
  const el = root.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function copyMarkdown() {
  try {
    await navigator.clipboard.writeText(props.artifact.content);
    copiedRaw.value = true;
    window.setTimeout(() => {
      copiedRaw.value = false;
    }, 1500);
  } catch {
    // ignore clipboard errors
  }
}

function handleExportMd() {
  exportArtifactAsMarkdown(props.artifact.fileName, props.artifact.content);
}

async function handleExportHtml() {
  const rendered = renderMarkdown(props.artifact.content);
  const safeHtml = await sanitizeHtmlString(rendered.html);
  exportArtifactAsStandaloneHtml(props.artifact.fileName, props.artifact.fileName, safeHtml);
}
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- Artifact Header & Actions -->
    <div class="shrink-0 space-y-2 border-b border-[#222b3c] bg-[#121825] p-3">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="truncate font-mono-code text-xs font-semibold text-slate-100">
              {{ artifact.fileName }}
            </span>
            <span
              v-if="artifact.requestFeedback"
              class="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
            >
              <Sparkles class="h-2.5 w-2.5" />
              待审阅
            </span>
          </div>
          <div class="mt-0.5 font-mono-code text-[10px] text-slate-500">
            更新于 {{ formatRelativeTime(artifact.updatedAt) }} · {{ formatFileSize(artifact.sizeBytes) }}
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1">
          <button
            v-if="headings.length > 0"
            type="button"
            class="inline-flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] transition"
            :class="
              showToc
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-[#263145] bg-[#161e2e] text-slate-300 hover:bg-[#1e293d]'
            "
            title="切换目录大纲"
            @click="showToc = !showToc"
          >
            <ListTree class="h-3 w-3" />
            <span>大纲</span>
          </button>

          <button
            type="button"
            class="inline-flex items-center gap-1 rounded border border-[#263145] bg-[#161e2e] px-1.5 py-1 text-[11px] text-slate-300 transition hover:bg-[#1e293d]"
            title="复制 Markdown 原文"
            @click="copyMarkdown"
          >
            <Check v-if="copiedRaw" class="h-3 w-3 text-emerald-400" />
            <Copy v-else class="h-3 w-3" />
            <span>{{ copiedRaw ? '已复制' : '复制' }}</span>
          </button>

          <button
            type="button"
            class="inline-flex items-center gap-1 rounded border border-[#263145] bg-[#161e2e] px-1.5 py-1 text-[11px] text-slate-300 transition hover:bg-[#1e293d]"
            title="导出为 Markdown (.md)"
            @click="handleExportMd"
          >
            <Download class="h-3 w-3" />
            <span>.md</span>
          </button>

          <button
            v-if="allowHtmlExport"
            type="button"
            class="inline-flex items-center gap-1 rounded border border-[#263145] bg-[#161e2e] px-1.5 py-1 text-[11px] text-slate-300 transition hover:bg-[#1e293d]"
            title="导出为独立 HTML 报告"
            @click="handleExportHtml"
          >
            <FileCode class="h-3 w-3" />
            <span>.html</span>
          </button>
        </div>
      </div>

      <!-- Companion metadata.json summary -->
      <p
        v-if="artifact.summary"
        class="rounded border border-[#222e44] bg-[#0e1420] px-2.5 py-1.5 text-[11.5px] leading-relaxed text-slate-300"
      >
        {{ artifact.summary }}
      </p>

      <!-- Collapsible TOC -->
      <nav
        v-if="showToc && headings.length > 0"
        class="max-h-44 overflow-y-auto rounded border border-[#222e44] bg-[#0d121d] p-2"
        aria-label="文档目录"
      >
        <div class="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          目录大纲 ({{ headings.length }})
        </div>
        <ul class="space-y-0.5 text-[11.5px]">
          <li
            v-for="h in headings"
            :key="h.id"
            :style="{ paddingLeft: `${Math.max(0, (h.level - 1) * 10)}px` }"
          >
            <button
              type="button"
              class="w-full truncate rounded px-1.5 py-0.5 text-left text-slate-300 hover:bg-[#1a2436] hover:text-sky-300"
              @click="jumpToHeading(h.id)"
            >
              {{ h.text }}
            </button>
          </li>
        </ul>
      </nav>
    </div>

    <!-- Rendered Markdown Body -->
    <div ref="scrollerRef" class="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <SafeMarkdown :source="artifact.content" @headings="headings = $event" />
    </div>
  </div>
</template>

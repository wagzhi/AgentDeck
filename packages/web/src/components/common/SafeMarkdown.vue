<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { renderMarkdown, safeSetMarkdownHtml, type TocHeading } from '../../lib/markdown';

const props = defineProps<{
  source: string;
}>();

const emit = defineEmits<{
  (e: 'headings', headings: TocHeading[]): void;
}>();

const containerRef = ref<HTMLElement | null>(null);
let currentCodeBlocks: string[] = [];

async function syncMarkdown() {
  const el = containerRef.value;
  if (!el) return;
  const rendered = renderMarkdown(props.source || '');
  currentCodeBlocks = rendered.codeBlocks;
  emit('headings', rendered.headings);
  await safeSetMarkdownHtml(el, rendered.html);
}

async function onContainerClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  const btn = target?.closest<HTMLButtonElement>('.code-copy-btn');
  if (!btn) return;
  const idx = Number(btn.getAttribute('data-code-idx'));
  const code = currentCodeBlocks[idx];
  if (code === undefined) return;

  try {
    await navigator.clipboard.writeText(code);
    const prev = btn.textContent;
    btn.textContent = '已复制';
    window.setTimeout(() => {
      btn.textContent = prev || '复制';
    }, 1500);
  } catch {
    btn.textContent = '复制失败';
  }
}

onMounted(() => {
  void syncMarkdown();
});

watch(
  () => props.source,
  () => {
    void syncMarkdown();
  }
);
</script>

<template>
  <div ref="containerRef" class="md-prose" @click="onContainerClick"></div>
</template>

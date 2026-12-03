<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import ConsoleShell from './components/layout/ConsoleShell.vue';
import CommandPalette from './components/layout/CommandPalette.vue';
import { useConsoleStore } from './stores/console';

const store = useConsoleStore();

function onGlobalKeyDown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    store.commandPaletteOpen = !store.commandPaletteOpen;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeyDown);
  void store.bootstrap();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeyDown);
  store.stopSse();
});
</script>

<template>
  <ConsoleShell />
  <CommandPalette />
</template>

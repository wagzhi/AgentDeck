<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-vue-next';
import type { ProjectSummary, SessionSummary } from '@agentdeck/protocol';
import { useConsoleStore, type SidebarFilter } from '../../stores/console';
import SessionListItem from './SessionListItem.vue';

const store = useConsoleStore();
const collapsedProjects = ref<Record<string, boolean>>({});

const filterTabs: Array<{ id: SidebarFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'active', label: '运行中' },
  { id: 'plan', label: '计划' },
  { id: 'walkthrough', label: '总结' },
];

interface GroupedProject {
  project: ProjectSummary;
  orderedSessions: Array<{ session: SessionSummary; isSubagent: boolean }>;
}

const groupedProjects = computed<GroupedProject[]>(() => {
  const byProject = new Map<string, SessionSummary[]>();
  for (const sess of store.filteredSessions) {
    const arr = byProject.get(sess.projectKey) ?? [];
    arr.push(sess);
    byProject.set(sess.projectKey, arr);
  }

  const groups: GroupedProject[] = [];
  for (const project of store.projects) {
    const list = byProject.get(project.projectKey) ?? [];
    // Hide empty project groups when a search/filter is active
    if (
      list.length === 0 &&
      (store.sidebarFilter !== 'all' || store.sidebarSearch.trim().length > 0)
    ) {
      continue;
    }

    // Order subagents directly under their parent session when present
    const byId = new Set(list.map((s) => s.sessionId));
    const childrenByParent = new Map<string, SessionSummary[]>();
    const roots: SessionSummary[] = [];

    for (const s of list) {
      if (s.parentSessionId && byId.has(s.parentSessionId)) {
        const arr = childrenByParent.get(s.parentSessionId) ?? [];
        arr.push(s);
        childrenByParent.set(s.parentSessionId, arr);
      } else {
        roots.push(s);
      }
    }

    const orderedSessions: Array<{ session: SessionSummary; isSubagent: boolean }> = [];
    const appendTree = (sess: SessionSummary, isSub: boolean) => {
      orderedSessions.push({ session: sess, isSubagent: isSub });
      const kids = childrenByParent.get(sess.sessionId) ?? [];
      for (const k of kids) {
        appendTree(k, true);
      }
    };

    for (const r of roots) {
      appendTree(r, Boolean(r.parentSessionId));
    }

    groups.push({ project, orderedSessions });
  }

  return groups;
});

function toggleProject(key: string) {
  collapsedProjects.value = {
    ...collapsedProjects.value,
    [key]: !collapsedProjects.value[key],
  };
}
</script>

<template>
  <div class="flex h-full flex-col">
    <!-- Search & Filters -->
    <div class="shrink-0 space-y-2 border-b border-[#222b3c] p-2.5">
      <div class="relative">
        <Search class="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
        <input
          v-model="store.sidebarSearch"
          type="search"
          placeholder="过滤项目或会话..."
          class="w-full rounded-md border border-[#263145] bg-[#0c1018] py-1.5 pr-2.5 pl-8 text-xs text-slate-200 placeholder-slate-500 outline-none transition focus:border-sky-500/60"
        />
      </div>

      <div class="grid grid-cols-4 gap-1 rounded-md bg-[#0c1018] p-0.5">
        <button
          v-for="tab in filterTabs"
          :key="tab.id"
          type="button"
          class="rounded py-1 text-[11px] font-medium transition"
          :class="
            store.sidebarFilter === tab.id
              ? 'bg-[#1c2638] text-sky-300 shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          "
          @click="store.sidebarFilter = tab.id"
        >
          {{ tab.label }}
        </button>
      </div>
    </div>

    <!-- Project & Session Tree -->
    <div class="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
      <div
        v-if="groupedProjects.length === 0"
        class="px-3 py-8 text-center text-xs text-slate-500"
      >
        {{ store.loadingBootstrap ? '正在加载项目...' : '没有符合条件的会话' }}
      </div>

      <div
        v-for="group in groupedProjects"
        :key="group.project.projectKey"
        class="mb-2"
      >
        <!-- Project Group Header -->
        <div
          class="group flex items-center justify-between rounded-md px-1.5 py-1 text-xs hover:bg-[#171e2d]"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            :title="group.project.workspacePath"
            @click="toggleProject(group.project.projectKey)"
          >
            <ChevronRight
              v-if="collapsedProjects[group.project.projectKey]"
              class="h-3.5 w-3.5 shrink-0 text-slate-500"
            />
            <ChevronDown v-else class="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <Folder class="h-3.5 w-3.5 shrink-0 text-sky-400/80" />
            <span class="truncate font-semibold text-slate-200">{{ group.project.name }}</span>
            <ShieldCheck
              v-if="group.project.isTrustedWorkspace"
              class="h-3.5 w-3.5 shrink-0 text-emerald-400/80"
              title="已加入 trustedWorkspaces"
            />
          </button>

          <div class="flex shrink-0 items-center gap-1">
            <span
              v-if="group.project.activeSessionCount > 0"
              class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"
              title="存在活跃会话"
            ></span>
            <span class="font-mono-code text-[11px] text-slate-500">
              {{ group.orderedSessions.length }}
            </span>
            <button
              type="button"
              class="rounded p-1 text-slate-500 opacity-70 transition hover:bg-[#232e44] hover:text-sky-300 group-hover:opacity-100"
              title="查看该项目权限规则"
              @click.stop="store.openProjectPermissions(group.project.projectKey)"
            >
              <SlidersHorizontal class="h-3 w-3" />
            </button>
          </div>
        </div>

        <!-- Sessions under Project -->
        <div
          v-if="!collapsedProjects[group.project.projectKey]"
          class="mt-0.5 space-y-0.5 pl-1"
        >
          <SessionListItem
            v-for="row in group.orderedSessions"
            :key="row.session.sessionId"
            :session="row.session"
            :selected="store.selectedSessionId === row.session.sessionId"
            :is-subagent="row.isSubagent"
            @select="store.selectSession(row.session.sessionId)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

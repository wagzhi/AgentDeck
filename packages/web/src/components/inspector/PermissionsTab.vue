<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  CheckCircle2,
  FileJson2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-vue-next';
import type { ParsedPermissionRule, PermissionScope } from '@agentdeck/protocol';
import { useConsoleStore } from '../../stores/console';

const store = useConsoleStore();
const ruleSearch = ref('');

const perms = computed(() => store.permissions);

const scopeLabelMap: Record<PermissionScope, string> = {
  shared_global: 'Shared',
  cli_global: 'CLI Global',
  project: 'Project',
  workspace: 'Workspace',
};

function filterRules(rules: ParsedPermissionRule[]): ParsedPermissionRule[] {
  const q = ruleSearch.value.trim().toLowerCase();
  if (!q) return rules;
  return rules.filter(
    (r) =>
      r.raw.toLowerCase().includes(q) ||
      r.toolCategory.toLowerCase().includes(q) ||
      r.scope.toLowerCase().includes(q)
  );
}

const filteredDeny = computed(() => filterRules(perms.value?.rulesByPrecedence.deny ?? []));
const filteredAsk = computed(() => filterRules(perms.value?.rulesByPrecedence.ask ?? []));
const filteredAllow = computed(() => filterRules(perms.value?.rulesByPrecedence.allow ?? []));
</script>

<template>
  <div class="h-full overflow-y-auto p-3.5 text-xs">
    <div
      v-if="!perms"
      class="flex h-full flex-col items-center justify-center gap-2 text-slate-500"
    >
      <Shield class="h-8 w-8 text-slate-700" />
      <span>{{ store.loadingPermissions ? '正在解析三层权限配置...' : '暂无权限配置数据' }}</span>
    </div>

    <div v-else class="space-y-4">
      <!-- Scope & Trust Banner -->
      <section class="rounded-lg border border-[#222b3c] bg-[#131926] p-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-[11px] font-semibold text-slate-200">
              {{ perms.projectName || perms.workspacePath || '全局权限视图' }}
            </div>
            <div
              v-if="perms.workspacePath"
              class="mt-0.5 truncate font-mono-code text-[10px] text-slate-500"
            >
              {{ perms.workspacePath }}
            </div>
          </div>

          <span
            v-if="perms.projectKey"
            class="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
            :class="
              perms.isTrustedWorkspace
                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
            "
          >
            <ShieldCheck v-if="perms.isTrustedWorkspace" class="h-3 w-3" />
            <ShieldQuestion v-else class="h-3 w-3" />
            {{ perms.isTrustedWorkspace ? 'Trusted Workspace' : '未加入 Trusted' }}
          </span>
        </div>

        <!-- Global Settings Snapshot -->
        <div class="mt-2.5 grid grid-cols-2 gap-1.5 font-mono-code text-[10.5px]">
          <div class="rounded bg-[#0e131e] px-2 py-1">
            <span class="text-slate-500">agentMode: </span>
            <span class="text-slate-200">{{ perms.globalSettings.agentMode ?? 'default' }}</span>
          </div>
          <div class="rounded bg-[#0e131e] px-2 py-1">
            <span class="text-slate-500">model: </span>
            <span class="truncate text-sky-300">{{ perms.globalSettings.model ?? '-' }}</span>
          </div>
          <div class="rounded bg-[#0e131e] px-2 py-1">
            <span class="text-slate-500">nonWorkspace: </span>
            <span class="text-slate-200">
              {{ perms.globalSettings.allowNonWorkspaceAccess ? 'true' : 'false' }}
            </span>
          </div>
          <div class="rounded bg-[#0e131e] px-2 py-1">
            <span class="text-slate-500">trustedCount: </span>
            <span class="text-emerald-300">{{ perms.trustedWorkspaces.length }}</span>
          </div>
        </div>
      </section>

      <!-- 4-Layer Source Files -->
      <section class="rounded-lg border border-[#222b3c] bg-[#131926] p-3">
        <h3 class="mb-2 flex items-center gap-1.5 font-semibold text-slate-200">
          <FileJson2 class="h-3.5 w-3.5 text-sky-400" />
          配置层级来源（只读）
        </h3>
        <div class="space-y-1.5">
          <div
            v-for="layer in perms.layers"
            :key="layer.scope + layer.filePath"
            class="flex items-center justify-between gap-2 rounded bg-[#0e131e] px-2.5 py-1.5"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 text-[11px] font-medium text-slate-200">
                <CheckCircle2
                  class="h-3 w-3 shrink-0"
                  :class="layer.exists ? 'text-emerald-400' : 'text-slate-600'"
                />
                <span class="truncate">{{ layer.label }}</span>
              </div>
              <div class="truncate pl-4 font-mono-code text-[10px] text-slate-500">
                {{ layer.filePath }}
              </div>
            </div>
            <span class="shrink-0 font-mono-code text-[10px] text-slate-400">
              {{ layer.exists ? `${layer.ruleCount} 条规则` : '未配置' }}
            </span>
          </div>
        </div>
      </section>

      <!-- Rule Search -->
      <div>
        <input
          v-model="ruleSearch"
          type="search"
          placeholder="筛选规则（如 command / mcp / regex / rm）..."
          class="w-full rounded-md border border-[#263145] bg-[#0c1018] px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-sky-500/60"
        />
      </div>

      <!-- Deny > Ask > Allow Precedence Groups -->
      <section class="space-y-3">
        <!-- DENY -->
        <div class="rounded-lg border border-rose-500/30 bg-rose-950/15 p-2.5">
          <div class="mb-2 flex items-center justify-between">
            <span class="inline-flex items-center gap-1.5 font-semibold text-rose-300">
              <ShieldAlert class="h-3.5 w-3.5" />
              DENY（最高优先级）
            </span>
            <span class="font-mono-code text-[10px] text-rose-300/80">
              {{ filteredDeny.length }}
            </span>
          </div>
          <div v-if="filteredDeny.length === 0" class="text-[11px] text-slate-500">无匹配规则</div>
          <ul v-else class="space-y-1.5">
            <li
              v-for="r in filteredDeny"
              :key="r.id"
              class="rounded border border-rose-500/20 bg-[#120d14] px-2 py-1.5"
              :title="r.sourceFile"
            >
              <div class="flex flex-wrap items-center gap-1">
                <span class="rounded bg-rose-500/20 px-1 font-mono-code text-[10px] text-rose-300">
                  {{ r.toolCategory }}
                </span>
                <span
                  v-if="r.isRegex"
                  class="rounded bg-violet-500/20 px-1 font-mono-code text-[10px] text-violet-300"
                >
                  REGEX
                </span>
                <span class="ml-auto rounded bg-[#1b2232] px-1 text-[10px] text-slate-400">
                  {{ scopeLabelMap[r.scope] }}
                </span>
              </div>
              <div class="mt-1 break-all font-mono-code text-[11px] text-rose-100">
                {{ r.raw }}
              </div>
            </li>
          </ul>
        </div>

        <!-- ASK -->
        <div class="rounded-lg border border-amber-500/30 bg-amber-950/15 p-2.5">
          <div class="mb-2 flex items-center justify-between">
            <span class="inline-flex items-center gap-1.5 font-semibold text-amber-300">
              <ShieldQuestion class="h-3.5 w-3.5" />
              ASK（需确认）
            </span>
            <span class="font-mono-code text-[10px] text-amber-300/80">
              {{ filteredAsk.length }}
            </span>
          </div>
          <div v-if="filteredAsk.length === 0" class="text-[11px] text-slate-500">无匹配规则</div>
          <ul v-else class="space-y-1.5">
            <li
              v-for="r in filteredAsk"
              :key="r.id"
              class="rounded border border-amber-500/20 bg-[#16130d] px-2 py-1.5"
              :title="r.sourceFile"
            >
              <div class="flex flex-wrap items-center gap-1">
                <span class="rounded bg-amber-500/20 px-1 font-mono-code text-[10px] text-amber-300">
                  {{ r.toolCategory }}
                </span>
                <span
                  v-if="r.isRegex"
                  class="rounded bg-violet-500/20 px-1 font-mono-code text-[10px] text-violet-300"
                >
                  REGEX
                </span>
                <span class="ml-auto rounded bg-[#1b2232] px-1 text-[10px] text-slate-400">
                  {{ scopeLabelMap[r.scope] }}
                </span>
              </div>
              <div class="mt-1 break-all font-mono-code text-[11px] text-amber-100">
                {{ r.raw }}
              </div>
            </li>
          </ul>
        </div>

        <!-- ALLOW -->
        <div class="rounded-lg border border-emerald-500/30 bg-emerald-950/15 p-2.5">
          <div class="mb-2 flex items-center justify-between">
            <span class="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
              <ShieldCheck class="h-3.5 w-3.5" />
              ALLOW（已放行）
            </span>
            <span class="font-mono-code text-[10px] text-emerald-300/80">
              {{ filteredAllow.length }}
            </span>
          </div>
          <div v-if="filteredAllow.length === 0" class="text-[11px] text-slate-500">无匹配规则</div>
          <ul v-else class="space-y-1.5">
            <li
              v-for="r in filteredAllow"
              :key="r.id"
              class="rounded border border-emerald-500/20 bg-[#0d1614] px-2 py-1.5"
              :title="r.sourceFile"
            >
              <div class="flex flex-wrap items-center gap-1">
                <span class="rounded bg-emerald-500/20 px-1 font-mono-code text-[10px] text-emerald-300">
                  {{ r.toolCategory }}
                </span>
                <span
                  v-if="r.isRegex"
                  class="rounded bg-violet-500/20 px-1 font-mono-code text-[10px] text-violet-300"
                >
                  REGEX
                </span>
                <span class="ml-auto rounded bg-[#1b2232] px-1 text-[10px] text-slate-400">
                  {{ scopeLabelMap[r.scope] }}
                </span>
              </div>
              <div class="mt-1 break-all font-mono-code text-[11px] text-emerald-100">
                {{ r.raw }}
              </div>
            </li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>

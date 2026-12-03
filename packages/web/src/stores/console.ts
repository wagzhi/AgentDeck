import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type {
  ArtifactDetail,
  ArtifactMeta,
  CanonicalEvent,
  EffectivePermissionsView,
  ProjectSummary,
  SessionSummary,
  SessionTelemetry,
  SessionTimeline,
} from '@agentdeck/protocol';
import { apiClient, type HealthResponse } from '../api/client';
import { SseClient, type SseConnectionState } from '../api/sse';

export type InspectorTab = 'plan' | 'walkthrough' | 'telemetry' | 'permissions';
export type SidebarFilter = 'all' | 'active' | 'plan' | 'walkthrough';

export const useConsoleStore = defineStore('console', () => {
  const health = ref<HealthResponse | null>(null);
  const sseStatus = ref<SseConnectionState>('disconnected');
  const lastEventAt = ref<number | null>(null);

  const projects = ref<ProjectSummary[]>([]);
  const sessions = ref<SessionSummary[]>([]);
  const selectedProjectKey = ref<string | null>(null);
  const selectedSessionId = ref<string | null>(null);

  const activeInspectorTab = ref<InspectorTab>('plan');
  const sidebarFilter = ref<SidebarFilter>('all');
  const sidebarSearch = ref('');
  const commandPaletteOpen = ref(false);

  const timelineBySession = ref<Record<string, SessionTimeline>>({});
  const telemetryBySession = ref<Record<string, SessionTelemetry>>({});
  const artifactsBySession = ref<Record<string, ArtifactMeta[]>>({});
  const artifactContentByKey = ref<Record<string, ArtifactDetail>>({});
  const permissions = ref<EffectivePermissionsView | null>(null);

  const loadingBootstrap = ref(false);
  const refreshingCli = ref(false);
  const loadingTimeline = ref(false);
  const loadingTelemetry = ref(false);
  const loadingArtifacts = ref(false);
  const loadingPermissions = ref(false);
  const loadingFullSteps = ref<Record<string, boolean>>({});
  const errorMessage = ref<string | null>(null);

  let sseClient: SseClient | null = null;

  const selectedSession = computed<SessionSummary | null>(() => {
    if (!selectedSessionId.value) return null;
    return sessions.value.find((s) => s.sessionId === selectedSessionId.value) ?? null;
  });

  const selectedProject = computed<ProjectSummary | null>(() => {
    const key = selectedProjectKey.value ?? selectedSession.value?.projectKey;
    if (!key) return null;
    return projects.value.find((p) => p.projectKey === key) ?? null;
  });

  const activeSessionCount = computed(
    () =>
      sessions.value.filter(
        (s) => s.status === 'running' || s.status === 'possibly_waiting'
      ).length
  );

  const currentTimeline = computed<SessionTimeline | null>(() =>
    selectedSessionId.value ? timelineBySession.value[selectedSessionId.value] ?? null : null
  );

  const currentTelemetry = computed<SessionTelemetry | null>(() =>
    selectedSessionId.value ? telemetryBySession.value[selectedSessionId.value] ?? null : null
  );

  const currentArtifacts = computed<ArtifactMeta[]>(() =>
    selectedSessionId.value ? artifactsBySession.value[selectedSessionId.value] ?? [] : []
  );

  const filteredSessions = computed<SessionSummary[]>(() => {
    const needle = sidebarSearch.value.trim().toLowerCase();
    return sessions.value.filter((s) => {
      if (
        sidebarFilter.value === 'active' &&
        s.status !== 'running' &&
        s.status !== 'possibly_waiting'
      ) {
        return false;
      }
      if (sidebarFilter.value === 'plan' && !s.hasPlan) return false;
      if (sidebarFilter.value === 'walkthrough' && !s.hasWalkthrough) return false;

      if (needle) {
        const hit =
          s.title.toLowerCase().includes(needle) ||
          s.workspacePath.toLowerCase().includes(needle) ||
          s.sessionId.toLowerCase().includes(needle);
        if (!hit) return false;
      }
      return true;
    });
  });

  const canControlCurrentAgent = computed<boolean>(() => {
    const kind = selectedSession.value?.agentKind ?? 'antigravity';
    const desc = health.value?.agents.find((a) => a.kind === kind);
    return Boolean(desc?.capabilities.canControl);
  });

  function artifactCacheKey(sessionId: string, artifactId: string): string {
    return `${sessionId}:${artifactId}`;
  }

  async function bootstrap(): Promise<void> {
    loadingBootstrap.value = true;
    errorMessage.value = null;
    try {
      const [h, projs, sess] = await Promise.all([
        apiClient.getHealth(),
        apiClient.getProjects(),
        apiClient.getSessions(),
      ]);
      health.value = h;
      projects.value = projs;
      sessions.value = sess;

      if (!selectedSessionId.value && sess.length > 0) {
        // Prefer first top-level session (preferring active or with artifacts)
        const preferred =
          sess.find((s) => !s.parentSessionId && s.status === 'running') ??
          sess.find((s) => !s.parentSessionId && (s.hasPlan || s.hasWalkthrough)) ??
          sess[0];
        if (preferred) {
          await selectSession(preferred.sessionId);
        }
      } else if (sess.length === 0) {
        await loadPermissions();
      }
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : String(err);
    } finally {
      loadingBootstrap.value = false;
    }

    startSse();
  }

  function startSse(): void {
    if (sseClient) return;
    sseClient = new SseClient(
      (event) => handleSseEvent(event),
      (state) => {
        sseStatus.value = state;
      }
    );
    sseClient.connect();
  }

  function stopSse(): void {
    sseClient?.disconnect();
    sseClient = null;
  }

  async function refreshAll(refreshCli = true): Promise<void> {
    refreshingCli.value = true;
    errorMessage.value = null;
    try {
      const [h, projs, sess] = await Promise.all([
        apiClient.getHealth(),
        apiClient.getProjects(),
        apiClient.getSessions({ refreshCli }),
      ]);
      health.value = h;
      projects.value = projs;
      sessions.value = sess;

      if (selectedSessionId.value) {
        await Promise.all([
          loadTimeline(selectedSessionId.value),
          loadTelemetry(selectedSessionId.value),
          loadArtifacts(selectedSessionId.value),
          loadPermissions(selectedProjectKey.value ?? undefined),
        ]);
      }
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : String(err);
    } finally {
      refreshingCli.value = false;
    }
  }

  async function selectSession(sessionId: string): Promise<void> {
    selectedSessionId.value = sessionId;
    const sess = sessions.value.find((s) => s.sessionId === sessionId);
    if (sess) {
      selectedProjectKey.value = sess.projectKey;
      // Pick the most informative default tab if current tab has no content
      if (activeInspectorTab.value === 'plan' && !sess.hasPlan) {
        if (sess.hasWalkthrough) activeInspectorTab.value = 'walkthrough';
        else activeInspectorTab.value = 'telemetry';
      } else if (activeInspectorTab.value === 'walkthrough' && !sess.hasWalkthrough) {
        if (sess.hasPlan) activeInspectorTab.value = 'plan';
        else activeInspectorTab.value = 'telemetry';
      }
    }

    await Promise.all([
      loadTimeline(sessionId),
      loadTelemetry(sessionId),
      loadArtifacts(sessionId),
      loadPermissions(sess?.projectKey),
    ]);
  }

  async function loadTimeline(sessionId: string): Promise<void> {
    loadingTimeline.value = true;
    try {
      const tl = await apiClient.getTimeline(sessionId);
      timelineBySession.value = { ...timelineBySession.value, [sessionId]: tl };
    } catch {
      // Session may not have transcript.jsonl yet
    } finally {
      loadingTimeline.value = false;
    }
  }

  async function loadFullStep(sessionId: string, stepIndex: number): Promise<void> {
    const key = `${sessionId}:${stepIndex}`;
    loadingFullSteps.value = { ...loadingFullSteps.value, [key]: true };
    try {
      const fullStep = await apiClient.getStepFull(sessionId, stepIndex);
      const existing = timelineBySession.value[sessionId];
      if (existing) {
        const updatedSteps = existing.steps.map((s) =>
          s.stepIndex === stepIndex
            ? {
                ...s,
                ...fullStep,
                pairedToolName: s.pairedToolName,
                pairedCallIndex: s.pairedCallIndex,
                pairedFromStepIndex: s.pairedFromStepIndex,
                durationMs: fullStep.durationMs ?? s.durationMs,
                truncatedFields: undefined,
                isFullContent: true,
              }
            : s
        );
        timelineBySession.value = {
          ...timelineBySession.value,
          [sessionId]: { ...existing, steps: updatedSteps },
        };
      }
    } finally {
      loadingFullSteps.value = { ...loadingFullSteps.value, [key]: false };
    }
  }

  async function loadTelemetry(sessionId: string): Promise<void> {
    loadingTelemetry.value = true;
    try {
      const tel = await apiClient.getTelemetry(sessionId);
      telemetryBySession.value = { ...telemetryBySession.value, [sessionId]: tel };
    } catch {
      // Ignore missing telemetry
    } finally {
      loadingTelemetry.value = false;
    }
  }

  async function loadArtifacts(sessionId: string): Promise<void> {
    loadingArtifacts.value = true;
    try {
      const list = await apiClient.getArtifacts(sessionId);
      artifactsBySession.value = { ...artifactsBySession.value, [sessionId]: list };

      // Preload primary plan & walkthrough artifacts so drawer renders instantaneously
      const toPreload = [
        list.find((a) => a.kind === 'plan'),
        list.find((a) => a.kind === 'walkthrough'),
      ].filter((a): a is ArtifactMeta => Boolean(a));

      await Promise.all(toPreload.map((a) => readArtifact(sessionId, a.artifactId)));
    } finally {
      loadingArtifacts.value = false;
    }
  }

  async function readArtifact(
    sessionId: string,
    artifactId: string
  ): Promise<ArtifactDetail | null> {
    try {
      const detail = await apiClient.readArtifact(sessionId, artifactId);
      artifactContentByKey.value = {
        ...artifactContentByKey.value,
        [artifactCacheKey(sessionId, artifactId)]: detail,
      };
      return detail;
    } catch {
      return null;
    }
  }

  async function loadPermissions(projectKey?: string): Promise<void> {
    loadingPermissions.value = true;
    try {
      permissions.value = await apiClient.getPermissions(projectKey);
    } catch {
      // Ignore transient errors
    } finally {
      loadingPermissions.value = false;
    }
  }

  async function openProjectPermissions(projectKey: string): Promise<void> {
    selectedProjectKey.value = projectKey;
    activeInspectorTab.value = 'permissions';
    await loadPermissions(projectKey);
  }

  function handleSseEvent(event: CanonicalEvent): void {
    lastEventAt.value = event.timestamp;

    switch (event.type) {
      case 'server.connected': {
        sseStatus.value = 'connected';
        if (
          event.sessionCount !== sessions.value.length ||
          event.projectCount !== projects.value.length
        ) {
          void refreshAll(false);
        }
        break;
      }

      case 'project.updated': {
        const idx = projects.value.findIndex((p) => p.projectKey === event.project.projectKey);
        const next = [...projects.value];
        if (idx >= 0) next[idx] = event.project;
        else next.push(event.project);
        next.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
        projects.value = next;
        break;
      }

      case 'session.updated': {
        const idx = sessions.value.findIndex((s) => s.sessionId === event.session.sessionId);
        const next = [...sessions.value];
        if (idx >= 0) next[idx] = event.session;
        else next.push(event.session);
        next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        sessions.value = next;
        break;
      }

      case 'session.status_changed': {
        sessions.value = sessions.value.map((s) =>
          s.sessionId === event.sessionId
            ? { ...s, status: event.status, rawStatus: event.rawStatus ?? s.rawStatus }
            : s
        );
        break;
      }

      case 'timeline.steps_appended': {
        const existing = timelineBySession.value[event.sessionId];
        if (existing) {
          const seen = new Set(existing.steps.map((s) => s.stepIndex));
          const mergedSteps = [...existing.steps];
          for (const st of event.steps) {
            if (!seen.has(st.stepIndex)) {
              mergedSteps.push(st);
            }
          }
          timelineBySession.value = {
            ...timelineBySession.value,
            [event.sessionId]: {
              ...existing,
              steps: mergedSteps,
              tokenSummary: event.tokenSummary,
              updatedAt: new Date(event.timestamp).toISOString(),
            },
          };
        }

        sessions.value = sessions.value.map((s) =>
          s.sessionId === event.sessionId
            ? {
                ...s,
                tokenSummary: event.tokenSummary,
                stepCount: s.stepCount + event.steps.length,
                updatedAt: new Date(event.timestamp).toISOString(),
              }
            : s
        );

        if (selectedSessionId.value === event.sessionId) {
          void loadTelemetry(event.sessionId);
        }
        break;
      }

      case 'artifact.updated': {
        const list = [...(artifactsBySession.value[event.sessionId] ?? [])];
        const idx = list.findIndex((a) => a.artifactId === event.artifact.artifactId);
        if (idx >= 0) list[idx] = event.artifact;
        else list.unshift(event.artifact);
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        artifactsBySession.value = {
          ...artifactsBySession.value,
          [event.sessionId]: list,
        };

        if (event.content !== undefined) {
          artifactContentByKey.value = {
            ...artifactContentByKey.value,
            [artifactCacheKey(event.sessionId, event.artifact.artifactId)]: {
              ...event.artifact,
              content: event.content,
            },
          };
        }
        break;
      }

      case 'artifact.deleted': {
        const list = (artifactsBySession.value[event.sessionId] ?? []).filter(
          (a) => a.artifactId !== event.artifactId
        );
        artifactsBySession.value = {
          ...artifactsBySession.value,
          [event.sessionId]: list,
        };
        const nextContents = { ...artifactContentByKey.value };
        delete nextContents[artifactCacheKey(event.sessionId, event.artifactId)];
        artifactContentByKey.value = nextContents;
        break;
      }

      case 'permissions.updated': {
        void loadPermissions(selectedProjectKey.value ?? undefined);
        break;
      }
    }
  }

  return {
    health,
    sseStatus,
    lastEventAt,
    projects,
    sessions,
    filteredSessions,
    selectedProjectKey,
    selectedSessionId,
    selectedSession,
    selectedProject,
    activeSessionCount,
    activeInspectorTab,
    sidebarFilter,
    sidebarSearch,
    commandPaletteOpen,
    timelineBySession,
    telemetryBySession,
    artifactsBySession,
    artifactContentByKey,
    permissions,
    currentTimeline,
    currentTelemetry,
    currentArtifacts,
    canControlCurrentAgent,
    loadingBootstrap,
    refreshingCli,
    loadingTimeline,
    loadingTelemetry,
    loadingArtifacts,
    loadingPermissions,
    loadingFullSteps,
    errorMessage,
    artifactCacheKey,
    bootstrap,
    startSse,
    stopSse,
    refreshAll,
    selectSession,
    loadTimeline,
    loadFullStep,
    loadTelemetry,
    loadArtifacts,
    readArtifact,
    loadPermissions,
    openProjectPermissions,
  };
});

import type {
  AgentDescriptor,
  ArtifactDetail,
  ArtifactMeta,
  EffectivePermissionsView,
  ProjectSummary,
  SessionSummary,
  SessionTelemetry,
  SessionTimeline,
  TimelineStep,
} from '@agentdeck/protocol';

export interface HealthResponse {
  status: 'ok';
  mode: 'observer' | 'interactive';
  uptimeMs: number;
  agents: AgentDescriptor[];
  stats: {
    projects: number;
    sessions: number;
    activeSessions: number;
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${body || res.statusText}`);
  }
  return (await res.json()) as T;
}

export const apiClient = {
  async getHealth(): Promise<HealthResponse> {
    return fetchJson<HealthResponse>('/api/health');
  },

  async getProjects(): Promise<ProjectSummary[]> {
    const data = await fetchJson<{ projects: ProjectSummary[] }>('/api/projects');
    return data.projects;
  },

  async getSessions(options: { projectKey?: string; refreshCli?: boolean } = {}): Promise<SessionSummary[]> {
    const params = new URLSearchParams();
    if (options.projectKey) params.set('projectKey', options.projectKey);
    if (options.refreshCli) params.set('refresh', 'cli');
    const qs = params.toString();
    const data = await fetchJson<{ sessions: SessionSummary[] }>(
      `/api/sessions${qs ? `?${qs}` : ''}`
    );
    return data.sessions;
  },

  async getTimeline(sessionId: string): Promise<SessionTimeline> {
    const data = await fetchJson<{ timeline: SessionTimeline }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/timeline`
    );
    return data.timeline;
  },

  async getStepFull(sessionId: string, stepIndex: number): Promise<TimelineStep> {
    const data = await fetchJson<{ step: TimelineStep }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/steps/${stepIndex}/full`
    );
    return data.step;
  },

  async getTelemetry(sessionId: string): Promise<SessionTelemetry> {
    const data = await fetchJson<{ telemetry: SessionTelemetry }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/telemetry`
    );
    return data.telemetry;
  },

  async getArtifacts(sessionId: string): Promise<ArtifactMeta[]> {
    const data = await fetchJson<{ artifacts: ArtifactMeta[] }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/artifacts`
    );
    return data.artifacts;
  },

  async readArtifact(sessionId: string, artifactId: string): Promise<ArtifactDetail> {
    const data = await fetchJson<{ artifact: ArtifactDetail }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/artifacts/${encodeURIComponent(artifactId)}`
    );
    return data.artifact;
  },

  async getPermissions(projectKey?: string): Promise<EffectivePermissionsView> {
    const qs = projectKey ? `?projectKey=${encodeURIComponent(projectKey)}` : '';
    const data = await fetchJson<{ permissions: EffectivePermissionsView }>(
      `/api/permissions${qs}`
    );
    return data.permissions;
  },
};

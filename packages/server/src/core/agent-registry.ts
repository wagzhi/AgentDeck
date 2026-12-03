import type {
  AgentDescriptor,
  AgentKind,
  AgentObserver,
  ArtifactDetail,
  ArtifactMeta,
  EffectivePermissionsView,
  ListSessionsOptions,
  ProjectSummary,
  RegisteredAgent,
  SessionSummary,
  SessionTelemetry,
  SessionTimeline,
  TimelineStep,
} from '@agentdeck/protocol';
import type { EventBus } from './event-bus.js';

export class AgentRegistry {
  private readonly agents = new Map<AgentKind, RegisteredAgent>();
  private readonly stopCallbacks: Array<() => Promise<void>> = [];

  register(agent: RegisteredAgent): void {
    this.agents.set(agent.observer.kind, agent);
  }

  get(kind: AgentKind): RegisteredAgent | undefined {
    return this.agents.get(kind);
  }

  getAll(): RegisteredAgent[] {
    return [...this.agents.values()];
  }

  getDescriptors(): AgentDescriptor[] {
    return this.getAll().map(({ observer, controller }) => ({
      kind: observer.kind,
      displayName: observer.displayName,
      capabilities: {
        ...observer.capabilities,
        canControl: Boolean(controller),
      },
    }));
  }

  getMode(): 'observer' | 'interactive' {
    return this.getAll().some((a) => Boolean(a.controller)) ? 'interactive' : 'observer';
  }

  async initializeAll(): Promise<void> {
    await Promise.all(this.getAll().map((a) => a.observer.initialize()));
  }

  async startAllWatchers(eventBus: EventBus): Promise<void> {
    for (const { observer } of this.getAll()) {
      const stop = await observer.startWatch((evt) => {
        eventBus.publish(evt);
      });
      this.stopCallbacks.push(stop);
    }
  }

  async disposeAll(): Promise<void> {
    await Promise.all(this.stopCallbacks.map((fn) => fn()));
    this.stopCallbacks.length = 0;
    await Promise.all(this.getAll().map((a) => a.observer.dispose?.()));
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const lists = await Promise.all(this.getAll().map((a) => a.observer.listProjects()));
    const merged = new Map<string, ProjectSummary>();

    for (const list of lists) {
      for (const proj of list) {
        const existing = merged.get(proj.projectKey);
        if (!existing) {
          merged.set(proj.projectKey, { ...proj, agentKinds: [...proj.agentKinds] });
        } else {
          existing.sessionCount += proj.sessionCount;
          existing.activeSessionCount += proj.activeSessionCount;
          existing.isTrustedWorkspace = existing.isTrustedWorkspace || proj.isTrustedWorkspace;
          if (proj.lastActivityAt > existing.lastActivityAt) {
            existing.lastActivityAt = proj.lastActivityAt;
          }
          for (const k of proj.agentKinds) {
            if (!existing.agentKinds.includes(k)) existing.agentKinds.push(k);
          }
        }
      }
    }

    return [...merged.values()].sort((a, b) =>
      b.lastActivityAt.localeCompare(a.lastActivityAt)
    );
  }

  async listSessions(
    projectKey?: string,
    options?: ListSessionsOptions
  ): Promise<SessionSummary[]> {
    const lists = await Promise.all(
      this.getAll().map((a) => a.observer.listSessions(projectKey, options))
    );
    return lists
      .flat()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async findSessionOwner(
    sessionId: string
  ): Promise<{ observer: AgentObserver; session: SessionSummary } | null> {
    for (const { observer } of this.getAll()) {
      const session = await observer.getSession(sessionId);
      if (session) return { observer, session };
    }
    return null;
  }

  async getSessionTimeline(sessionId: string): Promise<SessionTimeline | null> {
    const owner = await this.findSessionOwner(sessionId);
    if (!owner) return null;
    return owner.observer.getSessionTimeline(sessionId);
  }

  async getStepFullContent(
    sessionId: string,
    stepIndex: number
  ): Promise<TimelineStep | null> {
    const owner = await this.findSessionOwner(sessionId);
    if (!owner) return null;
    return owner.observer.getStepFullContent(sessionId, stepIndex);
  }

  async getSessionTelemetry(sessionId: string): Promise<SessionTelemetry | null> {
    const owner = await this.findSessionOwner(sessionId);
    if (!owner) return null;
    return owner.observer.getSessionTelemetry(sessionId);
  }

  async listArtifacts(sessionId: string): Promise<ArtifactMeta[]> {
    const owner = await this.findSessionOwner(sessionId);
    if (!owner) return [];
    return owner.observer.listArtifacts(sessionId);
  }

  async readArtifact(sessionId: string, artifactId: string): Promise<ArtifactDetail | null> {
    const owner = await this.findSessionOwner(sessionId);
    if (!owner) return null;
    return owner.observer.readArtifact(sessionId, artifactId);
  }

  async getEffectivePermissions(
    projectKey?: string,
    agentKind: AgentKind = 'antigravity'
  ): Promise<EffectivePermissionsView | null> {
    const target = this.agents.get(agentKind) ?? this.getAll()[0];
    if (!target) return null;
    return target.observer.getEffectivePermissions(projectKey);
  }
}

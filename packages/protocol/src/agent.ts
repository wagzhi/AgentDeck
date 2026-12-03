import type { CanonicalEvent } from './events.js';
import type {
  AgentKind,
  ArtifactDetail,
  ArtifactMeta,
  ProjectSummary,
  SessionSummary,
  SessionTelemetry,
  SessionTimeline,
  TimelineStep,
} from './models.js';
import type { EffectivePermissionsView } from './permissions.js';

export interface AgentCapabilities {
  canControl: boolean;
  supportsSteer: boolean;
  supportsPlanReview: boolean;
  supportsPermissionsView: boolean;
  supportsTokenTelemetry: boolean;
}

export interface AgentDescriptor {
  kind: AgentKind;
  displayName: string;
  capabilities: AgentCapabilities;
}

export interface ListSessionsOptions {
  refreshCli?: boolean;
}

/**
 * Phase 1 Core (CQRS Read Side):
 * Every Agent only needs to implement this read-only observer interface to join AgentDeck.
 */
export interface AgentObserver {
  readonly kind: AgentKind;
  readonly displayName: string;
  readonly capabilities: AgentCapabilities;

  initialize(): Promise<void>;
  listProjects(): Promise<ProjectSummary[]>;
  listSessions(projectKey?: string, options?: ListSessionsOptions): Promise<SessionSummary[]>;
  getSession(sessionId: string): Promise<SessionSummary | null>;
  getSessionTimeline(sessionId: string): Promise<SessionTimeline | null>;
  getStepFullContent(sessionId: string, stepIndex: number): Promise<TimelineStep | null>;
  getSessionTelemetry(sessionId: string): Promise<SessionTelemetry | null>;
  listArtifacts(sessionId: string): Promise<ArtifactMeta[]>;
  readArtifact(sessionId: string, artifactId: string): Promise<ArtifactDetail | null>;
  getEffectivePermissions(projectKey?: string): Promise<EffectivePermissionsView>;
  startWatch(emit: (event: CanonicalEvent) => void): Promise<() => Promise<void>>;
  dispose?(): Promise<void>;
}

/**
 * Phase 2 Optional (CQRS Write Side):
 * Mounted on demand when enabling interactive prompts, steering, and inline permission approvals.
 */
export interface AgentController {
  sendPrompt(
    sessionId: string,
    text: string,
    options?: { mode?: string; model?: string }
  ): Promise<void>;
  abortTurn(sessionId: string): Promise<void>;
  resolvePermission(sessionId: string, requestId: string, decision: string): Promise<void>;
}

export interface RegisteredAgent {
  observer: AgentObserver;
  controller?: AgentController;
}

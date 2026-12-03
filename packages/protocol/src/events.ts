import type {
  AgentKind,
  ArtifactMeta,
  ProjectSummary,
  SessionRunStatus,
  SessionSummary,
  TimelineStep,
  TokenUsageSummary,
} from './models.js';

export type CanonicalEvent =
  | {
      type: 'server.connected';
      timestamp: number;
      agentCount: number;
      projectCount: number;
      sessionCount: number;
    }
  | {
      type: 'project.updated';
      agentKind: AgentKind;
      project: ProjectSummary;
      timestamp: number;
    }
  | {
      type: 'session.updated';
      agentKind: AgentKind;
      session: SessionSummary;
      timestamp: number;
    }
  | {
      type: 'session.status_changed';
      agentKind: AgentKind;
      sessionId: string;
      status: SessionRunStatus;
      rawStatus?: string;
      timestamp: number;
    }
  | {
      type: 'timeline.steps_appended';
      agentKind: AgentKind;
      sessionId: string;
      steps: TimelineStep[];
      tokenSummary: TokenUsageSummary;
      timestamp: number;
    }
  | {
      type: 'artifact.updated';
      agentKind: AgentKind;
      sessionId: string;
      artifact: ArtifactMeta;
      content?: string;
      timestamp: number;
    }
  | {
      type: 'artifact.deleted';
      agentKind: AgentKind;
      sessionId: string;
      artifactId: string;
      fileName: string;
      timestamp: number;
    }
  | {
      type: 'permissions.updated';
      agentKind: AgentKind;
      projectKey?: string;
      timestamp: number;
    };

export interface EventEnvelope {
  id: string;
  seq: number;
  event: CanonicalEvent;
}

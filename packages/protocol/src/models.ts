export type AgentKind = 'antigravity' | 'opencode' | 'codex' | 'acp-generic';

export type SessionRunStatus = 'running' | 'possibly_waiting' | 'idle' | 'error';

export type ArtifactKind = 'plan' | 'walkthrough' | 'task' | 'other';

export type TimelineStepType =
  | 'USER_INPUT'
  | 'PLANNER_RESPONSE'
  | 'GENERIC'
  | 'ERROR_MESSAGE'
  | 'SYSTEM_MESSAGE';

export type TimelineStepStatus = 'DONE' | 'ERROR' | 'RUNNING' | 'UNKNOWN';

export interface StepTokenUsage {
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

export interface TokenUsageSummary {
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitRate: number;
}

export interface ModelTokenBreakdown {
  model: string;
  stepCount: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ProjectSummary {
  projectKey: string;
  name: string;
  workspacePath: string;
  antigravityProjectId?: string;
  isTrustedWorkspace: boolean;
  sessionCount: number;
  activeSessionCount: number;
  lastActivityAt: string;
  agentKinds: AgentKind[];
}

export interface SessionSummary {
  sessionId: string;
  agentKind: AgentKind;
  sourceApp: string;
  projectKey: string;
  workspacePath: string;
  antigravityProjectId?: string;
  title: string;
  preview: string;
  status: SessionRunStatus;
  rawStatus: string;
  cliStatus?: 'active' | 'idle';
  stepCount: number;
  parentSessionId?: string;
  nestingDepth: number;
  agentName?: string;
  diskSizeText?: string;
  hasPlan: boolean;
  hasWalkthrough: boolean;
  hasTask: boolean;
  modelsUsed: string[];
  tokenSummary: TokenUsageSummary;
  updatedAt: string;
  lastUserInputAt?: string;
}

export interface ToolCallItem {
  name: string;
  args?: unknown;
}

export interface TimelineStep {
  stepIndex: number;
  source: string;
  type: TimelineStepType;
  status: TimelineStepStatus;
  createdAt: string;
  userRequestText?: string;
  metadataText?: string;
  content?: string;
  thinking?: string;
  toolCalls?: ToolCallItem[];
  error?: string;
  model?: string;
  tokens?: StepTokenUsage;
  truncatedFields?: string[];
  pairedToolName?: string;
  pairedCallIndex?: number;
  pairedFromStepIndex?: number;
  durationMs?: number;
  isFullContent?: boolean;
}

export interface SessionTimeline {
  sessionId: string;
  agentKind: AgentKind;
  steps: TimelineStep[];
  tokenSummary: TokenUsageSummary;
  modelsUsed: string[];
  hasFullTranscript: boolean;
  updatedAt: string;
}

export interface TelemetryStepPoint {
  stepIndex: number;
  createdAt: string;
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  cumulativeTotalTokens: number;
}

export interface SubagentNode {
  sessionId: string;
  title: string;
  agentName?: string;
  status: SessionRunStatus;
  stepCount: number;
  nestingDepth: number;
  updatedAt: string;
  children: SubagentNode[];
}

export interface ToolCallStat {
  toolName: string;
  count: number;
  errorCount: number;
}

export interface SessionTelemetry {
  sessionId: string;
  tokenSummary: TokenUsageSummary;
  modelBreakdown: ModelTokenBreakdown[];
  stepSeries: TelemetryStepPoint[];
  stepTypeCounts: Record<string, number>;
  toolCallCounts: ToolCallStat[];
  subagentTree: SubagentNode[];
  parentSessionId?: string;
}

export interface ArtifactMeta {
  artifactId: string;
  sessionId: string;
  kind: ArtifactKind;
  fileName: string;
  relativePath: string;
  filePath: string;
  summary?: string;
  requestFeedback?: boolean;
  userFacing?: boolean;
  hash: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface ArtifactDetail extends ArtifactMeta {
  content: string;
}

import type {
  ModelTokenBreakdown,
  StepTokenUsage,
  TelemetryStepPoint,
  TimelineStep,
  TimelineStepStatus,
  TimelineStepType,
  TokenUsageSummary,
  ToolCallItem,
  ToolCallStat,
} from '@agentdeck/protocol';

export interface ParsedTranscriptResult {
  steps: TimelineStep[];
  tokenSummary: TokenUsageSummary;
  modelsUsed: string[];
  modelBreakdown: ModelTokenBreakdown[];
  stepSeries: TelemetryStepPoint[];
  stepTypeCounts: Record<string, number>;
  toolCallCounts: ToolCallStat[];
  hasPendingToolCalls: boolean;
  lastStepTimestampMs: number;
  lastStepStatus: TimelineStepStatus;
  lastStepType?: TimelineStepType;
}

interface PendingToolCall {
  toolName: string;
  callIndex: number;
  fromStepIndex: number;
}

const VALID_STEP_TYPES = new Set<TimelineStepType>([
  'USER_INPUT',
  'PLANNER_RESPONSE',
  'GENERIC',
  'ERROR_MESSAGE',
  'SYSTEM_MESSAGE',
]);

function normalizeStepType(record: Record<string, unknown>): TimelineStepType {
  const raw = typeof record.type === 'string' ? record.type.toUpperCase() : '';
  if (VALID_STEP_TYPES.has(raw as TimelineStepType)) {
    return raw as TimelineStepType;
  }

  // Defensive fallback for legacy/non-standard JSONL shapes
  const role = typeof record.role === 'string' ? record.role.toLowerCase() : '';
  if (role === 'user') return 'USER_INPUT';
  if (role === 'system') return 'SYSTEM_MESSAGE';
  if (raw.includes('ERROR')) return 'ERROR_MESSAGE';
  if (raw.includes('TOOL_RESULT') || raw.includes('TOOL_OUTPUT')) return 'GENERIC';
  return 'PLANNER_RESPONSE';
}

function normalizeStepStatus(record: Record<string, unknown>): TimelineStepStatus {
  const raw = typeof record.status === 'string' ? record.status.toUpperCase() : '';
  if (raw === 'DONE' || raw === 'ERROR' || raw === 'RUNNING') return raw;
  if (typeof record.error === 'string' && record.error.trim().length > 0) return 'ERROR';
  return 'UNKNOWN';
}

function extractCreatedAt(record: Record<string, unknown>): string {
  if (typeof record.created_at === 'string' && record.created_at.trim()) {
    return record.created_at;
  }
  if (typeof record.timestamp === 'number' && Number.isFinite(record.timestamp)) {
    return new Date(record.timestamp).toISOString();
  }
  if (typeof record.timestamp === 'string' && record.timestamp.trim()) {
    return record.timestamp;
  }
  return new Date(0).toISOString();
}

function extractUserRequest(content: string): {
  userRequestText?: string;
  metadataText?: string;
} {
  const reqMatch = content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  const metaMatch = content.match(
    /<ADDITIONAL_METADATA>\s*([\s\S]*?)\s*<\/ADDITIONAL_METADATA>/
  );

  if (!reqMatch && !metaMatch) {
    return { userRequestText: content.trim() };
  }

  return {
    userRequestText: reqMatch?.[1]?.trim(),
    metadataText: metaMatch?.[1]?.trim(),
  };
}

function extractDurationMsFromGenericContent(content?: string): number | undefined {
  if (!content) return undefined;
  const createdMatch = content.match(/Created At:\s*([^\r\n]+)/);
  const completedMatch = content.match(/Completed At:\s*([^\r\n]+)/);
  if (!createdMatch?.[1] || !completedMatch?.[1]) return undefined;

  const start = Date.parse(createdMatch[1].trim());
  const end = Date.parse(completedMatch[1].trim());
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return undefined;
  return end - start;
}

function extractToolCalls(record: Record<string, unknown>): ToolCallItem[] | undefined {
  if (Array.isArray(record.tool_calls)) {
    const items: ToolCallItem[] = [];
    for (const rawItem of record.tool_calls) {
      if (rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem)) {
        const obj = rawItem as Record<string, unknown>;
        const name = typeof obj.name === 'string' ? obj.name : 'unknown_tool';
        items.push({ name, args: obj.args ?? obj.input });
      }
    }
    return items.length > 0 ? items : undefined;
  }

  // Fallback for single tool_call record
  if (typeof record.toolName === 'string' && record.toolName.trim()) {
    return [{ name: record.toolName, args: record.args ?? record.input }];
  }

  return undefined;
}

function extractTokens(record: Record<string, unknown>): StepTokenUsage | undefined {
  const input = typeof record.input_tokens === 'number' ? record.input_tokens : undefined;
  const cacheRead =
    typeof record.cache_read_tokens === 'number' ? record.cache_read_tokens : undefined;
  const output = typeof record.output_tokens === 'number' ? record.output_tokens : undefined;

  if (input === undefined && cacheRead === undefined && output === undefined) {
    return undefined;
  }

  return {
    inputTokens: Math.max(0, input ?? 0),
    cacheReadTokens: Math.max(0, cacheRead ?? 0),
    outputTokens: Math.max(0, output ?? 0),
  };
}

export function createEmptyTokenSummary(): TokenUsageSummary {
  return {
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cacheHitRate: 0,
  };
}

export function parseSingleTranscriptRecord(
  record: Record<string, unknown>,
  fallbackIndex: number,
  options: { isFullContent?: boolean } = {}
): TimelineStep {
  const stepIndex =
    typeof record.step_index === 'number' ? record.step_index : fallbackIndex;
  const source = typeof record.source === 'string' ? record.source : 'UNKNOWN';
  const type = normalizeStepType(record);
  const status = normalizeStepStatus(record);
  const createdAt = extractCreatedAt(record);

  const content =
    typeof record.content === 'string'
      ? record.content
      : typeof record.text === 'string'
        ? record.text
        : undefined;

  const thinking = typeof record.thinking === 'string' ? record.thinking : undefined;
  const error = typeof record.error === 'string' ? record.error : undefined;
  const model = typeof record.model === 'string' ? record.model : undefined;
  const tokens = extractTokens(record);
  const toolCalls = extractToolCalls(record);
  const truncatedFields = Array.isArray(record.truncated_fields)
    ? record.truncated_fields.filter((f): f is string => typeof f === 'string')
    : undefined;

  const step: TimelineStep = {
    stepIndex,
    source,
    type,
    status,
    createdAt,
    content,
    thinking,
    toolCalls,
    error,
    model,
    tokens,
    truncatedFields:
      !options.isFullContent && truncatedFields && truncatedFields.length > 0
        ? truncatedFields
        : undefined,
    isFullContent: options.isFullContent ? true : undefined,
  };

  if (type === 'USER_INPUT' && content) {
    const parsedUser = extractUserRequest(content);
    step.userRequestText = parsedUser.userRequestText;
    step.metadataText = parsedUser.metadataText;
  }

  if (type === 'GENERIC') {
    step.durationMs = extractDurationMsFromGenericContent(content);
  }

  return step;
}

export function parseTranscriptRecords(
  records: Record<string, unknown>[],
  options: { isFullContent?: boolean } = {}
): ParsedTranscriptResult {
  const steps: TimelineStep[] = [];
  const pendingCalls: PendingToolCall[] = [];
  const stepTypeCounts: Record<string, number> = {};
  const modelMap = new Map<string, ModelTokenBreakdown>();
  const toolStatsMap = new Map<string, ToolCallStat>();
  const stepSeries: TelemetryStepPoint[] = [];

  let totalInput = 0;
  let totalCacheRead = 0;
  let totalOutput = 0;
  let lastStepTimestampMs = 0;
  let lastStepStatus: TimelineStepStatus = 'UNKNOWN';
  let lastStepType: TimelineStepType | undefined;

  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    const step = parseSingleTranscriptRecord(record, i, options);

    stepTypeCounts[step.type] = (stepTypeCounts[step.type] ?? 0) + 1;

    // Pair PLANNER_RESPONSE tool_calls with subsequent GENERIC tool results
    if (step.type === 'PLANNER_RESPONSE') {
      pendingCalls.length = 0;
      if (step.toolCalls && step.toolCalls.length > 0) {
        step.toolCalls.forEach((call, callIdx) => {
          pendingCalls.push({
            toolName: call.name,
            callIndex: callIdx,
            fromStepIndex: step.stepIndex,
          });
          const existing = toolStatsMap.get(call.name) ?? {
            toolName: call.name,
            count: 0,
            errorCount: 0,
          };
          existing.count++;
          toolStatsMap.set(call.name, existing);
        });
      }
    } else if (step.type === 'GENERIC' && pendingCalls.length > 0) {
      const matched = pendingCalls.shift()!;
      step.pairedToolName = matched.toolName;
      step.pairedCallIndex = matched.callIndex;
      step.pairedFromStepIndex = matched.fromStepIndex;
      if (step.status === 'ERROR') {
        const stat = toolStatsMap.get(matched.toolName);
        if (stat) stat.errorCount++;
      }
    } else if (step.type === 'USER_INPUT') {
      pendingCalls.length = 0;
    }

    if (step.tokens) {
      totalInput += step.tokens.inputTokens;
      totalCacheRead += step.tokens.cacheReadTokens;
      totalOutput += step.tokens.outputTokens;

      const modelKey = step.model || 'unknown';
      const existingModel = modelMap.get(modelKey) ?? {
        model: modelKey,
        stepCount: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };
      existingModel.stepCount++;
      existingModel.inputTokens += step.tokens.inputTokens;
      existingModel.cacheReadTokens += step.tokens.cacheReadTokens;
      existingModel.outputTokens += step.tokens.outputTokens;
      existingModel.totalTokens +=
        step.tokens.inputTokens + step.tokens.cacheReadTokens + step.tokens.outputTokens;
      modelMap.set(modelKey, existingModel);

      stepSeries.push({
        stepIndex: step.stepIndex,
        createdAt: step.createdAt,
        model: modelKey,
        inputTokens: step.tokens.inputTokens,
        cacheReadTokens: step.tokens.cacheReadTokens,
        outputTokens: step.tokens.outputTokens,
        cumulativeTotalTokens: totalInput + totalCacheRead + totalOutput,
      });
    }

    const ts = Date.parse(step.createdAt);
    if (!Number.isNaN(ts) && ts > lastStepTimestampMs) {
      lastStepTimestampMs = ts;
    }
    lastStepStatus = step.status;
    lastStepType = step.type;

    steps.push(step);
  }

  const promptDenom = totalInput + totalCacheRead;
  const tokenSummary: TokenUsageSummary = {
    inputTokens: totalInput,
    cacheReadTokens: totalCacheRead,
    outputTokens: totalOutput,
    totalTokens: totalInput + totalCacheRead + totalOutput,
    cacheHitRate: promptDenom > 0 ? Number((totalCacheRead / promptDenom).toFixed(4)) : 0,
  };

  const modelBreakdown = [...modelMap.values()].sort((a, b) => b.totalTokens - a.totalTokens);
  const toolCallCounts = [...toolStatsMap.values()].sort((a, b) => b.count - a.count);

  return {
    steps,
    tokenSummary,
    modelsUsed: modelBreakdown.map((m) => m.model),
    modelBreakdown,
    stepSeries,
    stepTypeCounts,
    toolCallCounts,
    hasPendingToolCalls: pendingCalls.length > 0,
    lastStepTimestampMs,
    lastStepStatus,
    lastStepType,
  };
}

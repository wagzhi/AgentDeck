import { z } from 'zod';

export const AgentKindSchema = z.enum(['antigravity', 'opencode', 'codex', 'acp-generic']);

export const SessionRunStatusSchema = z.enum([
  'running',
  'possibly_waiting',
  'idle',
  'error',
]);

export const ArtifactKindSchema = z.enum(['plan', 'walkthrough', 'task', 'other']);

export const TokenUsageSummarySchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  cacheHitRate: z.number().min(0).max(1),
});

export const SessionsQuerySchema = z.object({
  projectKey: z.string().optional(),
  status: SessionRunStatusSchema.optional(),
  hasPlan: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  hasWalkthrough: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  q: z.string().trim().max(200).optional(),
  refresh: z.enum(['cli', 'sqlite']).optional(),
});

export const PermissionsQuerySchema = z.object({
  projectKey: z.string().optional(),
});

export const StepIndexParamSchema = z.coerce.number().int().nonnegative();

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  mode: z.enum(['observer', 'interactive']),
  uptimeMs: z.number().nonnegative(),
  agents: z.array(
    z.object({
      kind: AgentKindSchema,
      displayName: z.string(),
      capabilities: z.object({
        canControl: z.boolean(),
        supportsSteer: z.boolean(),
        supportsPlanReview: z.boolean(),
        supportsPermissionsView: z.boolean(),
        supportsTokenTelemetry: z.boolean(),
      }),
    })
  ),
  stats: z.object({
    projects: z.number().int().nonnegative(),
    sessions: z.number().int().nonnegative(),
    activeSessions: z.number().int().nonnegative(),
  }),
});

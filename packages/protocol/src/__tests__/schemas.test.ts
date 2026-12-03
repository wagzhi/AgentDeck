import { describe, expect, it } from 'vitest';
import {
  HealthResponseSchema,
  SessionsQuerySchema,
  StepIndexParamSchema,
  TokenUsageSummarySchema,
} from '../schemas.js';

describe('@agentdeck/protocol schemas', () => {
  it('parses SessionsQuerySchema filters cleanly', () => {
    const parsed = SessionsQuerySchema.parse({
      status: 'running',
      hasPlan: 'true',
      hasWalkthrough: 'false',
      q: '  AgentDeck  ',
      refresh: 'cli',
    });

    expect(parsed).toEqual({
      status: 'running',
      hasPlan: true,
      hasWalkthrough: false,
      q: 'AgentDeck',
      refresh: 'cli',
    });
  });

  it('validates StepIndexParamSchema and rejects negative values', () => {
    expect(StepIndexParamSchema.parse('42')).toBe(42);
    expect(() => StepIndexParamSchema.parse('-1')).toThrow();
  });

  it('validates TokenUsageSummarySchema bounds', () => {
    expect(
      TokenUsageSummarySchema.parse({
        inputTokens: 1000,
        cacheReadTokens: 800,
        outputTokens: 200,
        totalTokens: 2000,
        cacheHitRate: 0.44,
      })
    ).toBeDefined();

    expect(() =>
      TokenUsageSummarySchema.parse({
        inputTokens: 100,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalTokens: 100,
        cacheHitRate: 1.5,
      })
    ).toThrow();
  });

  it('validates HealthResponseSchema payload', () => {
    const res = HealthResponseSchema.parse({
      status: 'ok',
      mode: 'observer',
      uptimeMs: 1234,
      agents: [
        {
          kind: 'antigravity',
          displayName: 'Antigravity CLI',
          capabilities: {
            canControl: false,
            supportsSteer: false,
            supportsPlanReview: false,
            supportsPermissionsView: true,
            supportsTokenTelemetry: true,
          },
        },
      ],
      stats: { projects: 2, sessions: 5, activeSessions: 1 },
    });
    expect(res.mode).toBe('observer');
  });
});

import { describe, expect, it } from 'vitest';
import { parseTranscriptRecords } from '../collectors/antigravity-transcript-parser.js';

describe('AntigravityTranscriptParser', () => {
  it('parses Antigravity 1.5.21 steps, extracts USER_REQUEST, pairs tool_calls, and aggregates tokens', () => {
    const records: Record<string, unknown>[] = [
      {
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: '2026-12-02T03:30:44Z',
        content:
          '<USER_REQUEST>\n/plan 帮我规划 AgentDeck 项目\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nlocal time: 2026-12-02\n</ADDITIONAL_METADATA>',
        truncated_fields: ['content'],
      },
      {
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-02T03:30:45Z',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 20000,
        cache_read_tokens: 0,
        output_tokens: 500,
        thinking: 'Checking local workspace layout first.',
        content: '我先查看本地目录并读取配置文件。',
        tool_calls: [
          { name: 'run_command', args: { CommandLine: 'ls' } },
          { name: 'read_file', args: { Path: 'E:/workspace/AgentDeck/README.md' } },
        ],
      },
      {
        step_index: 2,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        created_at: '2026-12-02T03:30:50Z',
        content:
          'Created At: 2026-12-02T11:30:46+08:00\nCompleted At: 2026-12-02T11:30:48+08:00\nCommand exited with code 0.',
      },
      {
        step_index: 3,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'ERROR',
        error: 'file does not exist',
        created_at: '2026-12-02T03:30:51Z',
        content: 'Created At: 2026-12-02T11:30:50+08:00\nCompleted At: 2026-12-02T11:30:51+08:00',
      },
      {
        step_index: 4,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-02T03:31:00Z',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 5000,
        cache_read_tokens: 20000,
        output_tokens: 300,
        content: '分析完毕！',
      },
    ];

    const parsed = parseTranscriptRecords(records);

    expect(parsed.steps).toHaveLength(5);
    expect(parsed.steps[0]?.userRequestText).toBe('/plan 帮我规划 AgentDeck 项目');
    expect(parsed.steps[0]?.metadataText).toContain('local time: 2026-12-02');
    expect(parsed.steps[0]?.truncatedFields).toEqual(['content']);

    // Tool result pairing & duration parsing
    expect(parsed.steps[2]?.pairedToolName).toBe('run_command');
    expect(parsed.steps[2]?.pairedFromStepIndex).toBe(1);
    expect(parsed.steps[2]?.durationMs).toBe(2000);
    expect(parsed.steps[3]?.pairedToolName).toBe('read_file');
    expect(parsed.steps[3]?.status).toBe('ERROR');
    expect(parsed.hasPendingToolCalls).toBe(false);

    // Token summary & cache hit rate
    expect(parsed.tokenSummary.inputTokens).toBe(25000);
    expect(parsed.tokenSummary.cacheReadTokens).toBe(20000);
    expect(parsed.tokenSummary.outputTokens).toBe(800);
    expect(parsed.tokenSummary.totalTokens).toBe(45800);
    expect(parsed.tokenSummary.cacheHitRate).toBeCloseTo(20000 / 45000, 4);

    // Tool call stats
    const readFileStat = parsed.toolCallCounts.find((t) => t.toolName === 'read_file');
    expect(readFileStat).toEqual({ toolName: 'read_file', count: 1, errorCount: 1 });
  });

  it('detects pending tool calls when last PLANNER_RESPONSE awaits tool results', () => {
    const parsed = parseTranscriptRecords([
      {
        step_index: 0,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-02T03:30:45Z',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test' } }],
      },
    ]);
    expect(parsed.hasPendingToolCalls).toBe(true);
  });
});

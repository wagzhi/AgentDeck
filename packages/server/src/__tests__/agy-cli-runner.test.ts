import { describe, expect, it, vi } from 'vitest';
import { AgyCliRunner, parseAgyConversationsTable } from '../collectors/agy-cli-runner.js';

const SAMPLE_OUTPUT = `Saved conversations: 2 (total 22.9 MB)

ID                                    SIZE       MODIFIED          STATUS  TITLE
04474f4d-1612-40e2-940b-d9858d8bbf8c  14.2 MB    2026-12-02 16:17  active  Gemini Conversation Project Plan
7e660f86-30fc-4915-962a-d30b32e90285  8.7 MB     2026-12-02 16:17  idle    财务结算规则文档修改与校对
`;

describe('AgyCliRunner', () => {
  it('parses fixed-column agy conversations list table output cleanly', () => {
    const entries = parseAgyConversationsTable(SAMPLE_OUTPUT);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({
      conversationId: '04474f4d-1612-40e2-940b-d9858d8bbf8c',
      sizeText: '14.2 MB',
      modifiedText: '2026-12-02 16:17',
      status: 'active',
      title: 'Gemini Conversation Project Plan',
    });
    expect(entries[1]?.status).toBe('idle');
    expect(entries[1]?.title).toBe('财务结算规则文档修改与校对');
  });

  it('deduplicates concurrent in-flight requests and caches within TTL', async () => {
    const execFn = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 30));
      return { stdout: SAMPLE_OUTPUT, stderr: '' };
    });

    const runner = new AgyCliRunner({ ttlMs: 5000, execFn });
    const results = await Promise.all(Array.from({ length: 8 }, () => runner.listConversations()));

    expect(execFn).toHaveBeenCalledTimes(1);
    expect(results[0]?.size).toBe(2);

    // Subsequent call within TTL hits cache
    const cached = await runner.listConversations();
    expect(execFn).toHaveBeenCalledTimes(1);
    expect(cached.get('04474f4d-1612-40e2-940b-d9858d8bbf8c')?.sizeText).toBe('14.2 MB');
  });

  it('falls back gracefully when CLI invocation fails', async () => {
    const execFn = vi.fn(async () => {
      throw new Error('agy not found');
    });
    const runner = new AgyCliRunner({ execFn });
    const res = await runner.listConversations();
    expect(res.size).toBe(0);
  });
});

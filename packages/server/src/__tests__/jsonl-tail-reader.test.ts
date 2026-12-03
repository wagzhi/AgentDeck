import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JsonlTailReader } from '../watchers/jsonl-tail-reader.js';

describe('JsonlTailReader', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentdeck-jsonl-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('incrementally reads complete lines and handles partial UTF-8 Chinese trailing bytes cleanly', async () => {
    const file = path.join(tmpDir, 'transcript.jsonl');
    const line1 = JSON.stringify({ step_index: 0, content: '你好世界' }) + '\n';
    const line2Full = JSON.stringify({ step_index: 1, content: '增量读取测试成功' }) + '\n';
    const line2Buf = Buffer.from(line2Full, 'utf8');

    // Write line1 + first half of line2 (mid-UTF8 byte split!)
    const splitPoint = Math.floor(line2Buf.length / 2);
    await fs.writeFile(file, Buffer.concat([Buffer.from(line1, 'utf8'), line2Buf.subarray(0, splitPoint)]));

    const reader = new JsonlTailReader();
    const batch1 = await reader.readNewRecords(file);
    expect(batch1).toHaveLength(1);
    expect(batch1[0]?.content).toBe('你好世界');

    // Append remaining bytes of line2
    await fs.appendFile(file, line2Buf.subarray(splitPoint));
    const batch2 = await reader.readNewRecords(file);
    expect(batch2).toHaveLength(1);
    expect(batch2[0]?.content).toBe('增量读取测试成功');

    // No new bytes -> empty
    const batch3 = await reader.readNewRecords(file);
    expect(batch3).toHaveLength(0);
  });

  it('seeks to EOF on cold start and resets cursor on file truncation', async () => {
    const file = path.join(tmpDir, 'transcript.jsonl');
    await fs.writeFile(
      file,
      JSON.stringify({ step_index: 0, text: 'old-1' }) +
        '\n' +
        JSON.stringify({ step_index: 1, text: 'old-2' }) +
        '\n',
      'utf8'
    );

    const reader = new JsonlTailReader();
    await reader.seekToEnd(file);
    expect(await reader.readNewRecords(file)).toHaveLength(0);

    // Truncate file with a shorter new line
    await fs.writeFile(file, JSON.stringify({ step_index: 0, text: 'new' }) + '\n', 'utf8');
    const afterTruncate = await reader.readNewRecords(file);
    expect(afterTruncate).toHaveLength(1);
    expect(afterTruncate[0]?.text).toBe('new');
  });

  it('skips parsing when skipParse is true while still advancing offset', async () => {
    const file = path.join(tmpDir, 'skip.jsonl');
    await fs.writeFile(file, JSON.stringify({ step_index: 0 }) + '\n', 'utf8');

    const reader = new JsonlTailReader();
    const skipped = await reader.readNewRecords(file, { skipParse: true });
    expect(skipped).toHaveLength(0);
    expect(reader.getCursorOffset(file)).toBeGreaterThan(0);
    expect(await reader.readNewRecords(file)).toHaveLength(0);
  });

  it('stream-locates specific step_index from transcript_full.jsonl', async () => {
    const file = path.join(tmpDir, 'transcript_full.jsonl');
    const lines = [
      JSON.stringify({ step_index: 0, content: 'zero' }),
      JSON.stringify({ step_index: 1, content: 'one' }),
      JSON.stringify({ step_index: 2, content: 'two-full-content' }),
    ].join('\n');
    await fs.writeFile(file, lines + '\n', 'utf8');

    const reader = new JsonlTailReader();
    const rec = await reader.readRecordByStepIndex(file, 2);
    expect(rec?.content).toBe('two-full-content');
    expect(await reader.readRecordByStepIndex(file, 99)).toBeNull();
  });
});

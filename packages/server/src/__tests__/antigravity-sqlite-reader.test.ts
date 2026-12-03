import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AntigravitySqliteReader } from '../collectors/antigravity-sqlite-reader.js';

describe('AntigravitySqliteReader', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentdeck-sqlite-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('reads WAL-mode conversation_summaries DB in readOnly mode with BigInt safety and URI decoding', () => {
    const dbPath = path.join(tmpDir, 'conversation_summaries.db');
    const setupDb = new DatabaseSync(dbPath);
    setupDb.exec('PRAGMA journal_mode = WAL;');
    setupDb.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id text PRIMARY KEY,
        title text NOT NULL DEFAULT "",
        preview text NOT NULL DEFAULT "",
        step_count integer NOT NULL DEFAULT 0,
        last_modified_time datetime NOT NULL,
        workspace_uris text NOT NULL,
        status text NOT NULL DEFAULT "",
        project_id text NOT NULL DEFAULT "",
        agent_name text NOT NULL DEFAULT "",
        parent_conversation_id text NOT NULL DEFAULT "",
        nesting_depth integer NOT NULL DEFAULT 0,
        not_fully_idle numeric NOT NULL DEFAULT 0,
        killed numeric NOT NULL DEFAULT 0,
        last_user_input_time datetime NOT NULL DEFAULT "",
        app_data_dir text NOT NULL DEFAULT "antigravity-cli",
        raw_summary blob
      );
    `);

    const insert = setupDb.prepare(`
      INSERT INTO conversation_summaries (
        conversation_id, title, preview, step_count, last_modified_time,
        workspace_uris, status, project_id, parent_conversation_id,
        nesting_depth, not_fully_idle, killed, last_user_input_time
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insert.run(
      'sess-root',
      'AgentDeck Planning',
      'Planning preview',
      24,
      '2026-12-02 08:22:37.6588838+00:00',
      '["file:///e%3A/workspace/AgentDeck"]',
      'CASCADE_RUN_STATUS_RUNNING',
      'default-cli-project',
      '',
      0,
      1,
      0,
      '2026-12-02 08:20:00+00:00'
    );
    insert.run(
      'sess-child',
      'Subagent Inspection',
      'Child preview',
      6,
      '2026-12-02 08:21:00+00:00',
      '["file:///E:/workspace/AgentDeck"]',
      'CASCADE_RUN_STATUS_IDLE',
      'default-cli-project',
      'sess-root',
      1,
      0,
      0,
      ''
    );
    setupDb.close();

    const reader = new AntigravitySqliteReader(dbPath);
    const rows = reader.readAllConversations();

    expect(rows).toHaveLength(2);
    expect(rows[0]?.conversationId).toBe('sess-root');
    expect(rows[0]?.workspacePaths).toEqual(['e:/workspace/AgentDeck']);
    expect(rows[0]?.notFullyIdle).toBe(true);
    expect(rows[0]?.status).toBe('CASCADE_RUN_STATUS_RUNNING');

    expect(rows[1]?.conversationId).toBe('sess-child');
    expect(rows[1]?.parentConversationId).toBe('sess-root');
    expect(rows[1]?.nestingDepth).toBe(1);
    expect(rows[1]?.workspacePaths).toEqual(['e:/workspace/AgentDeck']);
  });

  it('returns empty array gracefully when DB file does not exist', () => {
    const reader = new AntigravitySqliteReader(path.join(tmpDir, 'missing.db'));
    expect(reader.readAllConversations()).toEqual([]);
  });
});

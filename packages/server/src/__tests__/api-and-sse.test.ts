import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { AgyCliRunner } from '../collectors/agy-cli-runner.js';
import { loadConfig } from '../config.js';
import { AgentRegistry } from '../core/agent-registry.js';
import { EventBus } from '../core/event-bus.js';
import { AntigravityObserver } from '../observers/antigravity-observer.js';

describe('Hub API & SSE Integration', () => {
  let tmpDir: string;
  let registry: AgentRegistry;
  let eventBus: EventBus;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentdeck-api-'));
    const cliDir = path.join(tmpDir, 'antigravity-cli');
    const brainSessionDir = path.join(cliDir, 'brain', 'sess-100');
    const logsDir = path.join(brainSessionDir, '.system_generated', 'logs');
    const configDir = path.join(tmpDir, 'config');
    const projectsDir = path.join(configDir, 'projects');

    await fs.mkdir(logsDir, { recursive: true });
    await fs.mkdir(projectsDir, { recursive: true });

    // Create SQLite DB
    const dbPath = path.join(cliDir, 'conversation_summaries.db');
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec(`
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
        app_data_dir text NOT NULL DEFAULT "antigravity-cli"
      );
    `);
    db.prepare(
      `INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'sess-100',
      'AgentDeck Test Session',
      'Preview',
      3,
      '2026-12-03 10:00:00+00:00',
      '["file:///e%3A/workspace/AgentDeck"]',
      'CASCADE_RUN_STATUS_IDLE',
      'default-cli-project',
      '',
      '',
      0,
      0,
      0,
      '2026-12-03 09:58:00+00:00',
      'antigravity-cli'
    );
    db.prepare(
      `INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'sess-101-child',
      'Subagent Child Task',
      'Child preview',
      2,
      '2026-12-03 09:59:00+00:00',
      '["file:///E:/workspace/AgentDeck"]',
      'CASCADE_RUN_STATUS_IDLE',
      'default-cli-project',
      'research',
      'sess-100',
      1,
      0,
      0,
      '',
      'antigravity-cli'
    );
    db.close();

    // Write compact & full transcripts
    await fs.writeFile(
      path.join(logsDir, 'transcript.jsonl'),
      [
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-03T09:58:00Z',
          content: '<USER_REQUEST>\n帮我检查项目状态\n</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-03T09:58:05Z',
          model: 'gemini-4-neon-xhigh',
          input_tokens: 12000,
          cache_read_tokens: 8000,
          output_tokens: 350,
          thinking: 'Running status check.',
          content: '我来查看状态。',
          tool_calls: [{ name: 'run_command', args: { CommandLine: 'git status' } }],
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-03T09:58:07Z',
          content: 'Short truncated preview...',
          truncated_fields: ['content'],
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    await fs.writeFile(
      path.join(logsDir, 'transcript_full.jsonl'),
      [
        JSON.stringify({
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-03T09:58:00Z',
          content: '<USER_REQUEST>\n帮我检查项目状态\n</USER_REQUEST>',
        }),
        JSON.stringify({
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-03T09:58:05Z',
          model: 'gemini-4-neon-xhigh',
          content: '我来查看状态。',
        }),
        JSON.stringify({
          step_index: 2,
          source: 'MODEL',
          type: 'GENERIC',
          status: 'DONE',
          created_at: '2026-12-03T09:58:07Z',
          content: 'FULL UNTRUNCATED COMMAND OUTPUT HERE',
        }),
      ].join('\n') + '\n',
      'utf8'
    );

    // Write artifacts + metadata
    await fs.writeFile(
      path.join(brainSessionDir, 'implementation_plan.md'),
      '# Implementation Plan\n\n## Details\n- Item 1\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(brainSessionDir, 'implementation_plan.md.metadata.json'),
      JSON.stringify({
        summary: 'Core plan summary',
        requestFeedback: true,
        userFacing: true,
        updatedAt: '2026-12-03T09:59:00Z',
      }),
      'utf8'
    );
    await fs.writeFile(
      path.join(brainSessionDir, 'walkthrough.md'),
      '# Walkthrough\n\nAll tests passed!\n',
      'utf8'
    );

    // Permissions settings
    await fs.writeFile(
      path.join(cliDir, 'settings.json'),
      JSON.stringify({
        agentMode: 'default',
        trustedWorkspaces: ['E:\\workspace\\AgentDeck'],
        permissions: {
          allow: ['command(agy *)'],
          deny: ['command(rm -rf)'],
        },
      }),
      'utf8'
    );
    await fs.writeFile(path.join(configDir, 'config.json'), JSON.stringify({}), 'utf8');

    const config = loadConfig({ geminiHome: tmpDir });
    const mockCli = new AgyCliRunner({
      execFn: async () => ({
        stdout:
          'ID SIZE MODIFIED STATUS TITLE\nsess-100 1.2 MB 2026-12-03 10:00 idle AgentDeck Test Session\n',
        stderr: '',
      }),
    });

    eventBus = new EventBus(50);
    registry = new AgentRegistry();
    registry.register({
      observer: new AntigravityObserver({
        config,
        cliRunner: mockCli,
        enableCliStartupEnrich: false,
      }),
    });
    await registry.initializeAll();
    app = createApp({ registry, eventBus });
  });

  afterEach(async () => {
    await registry.disposeAll();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('serves health, projects, sessions, timeline, full step, telemetry, artifacts, and permissions', async () => {
    // 1. Health
    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { mode: string; stats: { projects: number; sessions: number } };
    expect(health.mode).toBe('observer');
    expect(health.stats.projects).toBe(1);
    expect(health.stats.sessions).toBe(2);

    // 2. Projects
    const projRes = await app.request('/api/projects');
    expect(projRes.status).toBe(200);
    const { projects } = (await projRes.json()) as { projects: Array<{ projectKey: string; isTrustedWorkspace: boolean }> };
    expect(projects).toHaveLength(1);
    expect(projects[0]?.projectKey).toBe('e:/workspace/agentdeck');
    expect(projects[0]?.isTrustedWorkspace).toBe(true);

    // 3. Timeline & Full Step Expansion
    const tlRes = await app.request('/api/sessions/sess-100/timeline');
    expect(tlRes.status).toBe(200);
    const { timeline } = (await tlRes.json()) as {
      timeline: { steps: Array<{ pairedToolName?: string; truncatedFields?: string[] }>; hasFullTranscript: boolean };
    };
    expect(timeline.steps).toHaveLength(3);
    expect(timeline.steps[2]?.pairedToolName).toBe('run_command');
    expect(timeline.steps[2]?.truncatedFields).toEqual(['content']);
    expect(timeline.hasFullTranscript).toBe(true);

    const fullRes = await app.request('/api/sessions/sess-100/steps/2/full');
    expect(fullRes.status).toBe(200);
    const { step } = (await fullRes.json()) as { step: { content: string; isFullContent: boolean } };
    expect(step.content).toBe('FULL UNTRUNCATED COMMAND OUTPUT HERE');
    expect(step.isFullContent).toBe(true);

    // 4. Telemetry + Subagent tree
    const telRes = await app.request('/api/sessions/sess-100/telemetry');
    expect(telRes.status).toBe(200);
    const { telemetry } = (await telRes.json()) as {
      telemetry: { tokenSummary: { totalTokens: number }; subagentTree: Array<{ sessionId: string }> };
    };
    expect(telemetry.tokenSummary.totalTokens).toBe(20350);
    expect(telemetry.subagentTree).toHaveLength(1);
    expect(telemetry.subagentTree[0]?.sessionId).toBe('sess-101-child');

    // 5. Artifacts list & read + traversal block
    const artListRes = await app.request('/api/sessions/sess-100/artifacts');
    expect(artListRes.status).toBe(200);
    const { artifacts } = (await artListRes.json()) as {
      artifacts: Array<{ artifactId: string; kind: string; summary?: string; requestFeedback?: boolean }>;
    };
    expect(artifacts).toHaveLength(2);
    const planArt = artifacts.find((a) => a.kind === 'plan');
    expect(planArt?.summary).toBe('Core plan summary');
    expect(planArt?.requestFeedback).toBe(true);

    const artDetailRes = await app.request(`/api/sessions/sess-100/artifacts/${planArt!.artifactId}`);
    expect(artDetailRes.status).toBe(200);
    const { artifact } = (await artDetailRes.json()) as { artifact: { content: string } };
    expect(artifact.content).toContain('# Implementation Plan');

    const traversalRes = await app.request('/api/sessions/sess-100/artifacts/..%2F..%2Fsettings.json');
    expect(traversalRes.status).toBe(404);

    // 6. Permissions
    const permRes = await app.request('/api/permissions?projectKey=e:/workspace/agentdeck');
    expect(permRes.status).toBe(200);
    const { permissions } = (await permRes.json()) as {
      permissions: { isTrustedWorkspace: boolean; rulesByPrecedence: { deny: unknown[]; allow: unknown[] } };
    };
    expect(permissions.isTrustedWorkspace).toBe(true);
    expect(permissions.rulesByPrecedence.deny).toHaveLength(1);
    expect(permissions.rulesByPrecedence.allow).toHaveLength(1);

    // 7. Rejects write methods cleanly in Phase 1
    const postRes = await app.request('/api/sessions', { method: 'POST' });
    expect(postRes.status).toBe(405);
  });

  it('replays missed events via Last-Event-ID on /api/events SSE stream', async () => {
    eventBus.publish({
      type: 'permissions.updated',
      agentKind: 'antigravity',
      timestamp: 1000,
    });
    const env2 = eventBus.publish({
      type: 'session.status_changed',
      agentKind: 'antigravity',
      sessionId: 'sess-100',
      status: 'running',
      timestamp: 2000,
    });

    const controller = new AbortController();
    const res = await app.request('/api/events', {
      headers: { 'Last-Event-ID': '1' },
      signal: controller.signal,
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let collected = '';

    // Read initial connected + replayed event chunks
    for (let i = 0; i < 4; i++) {
      const { value, done } = await reader.read();
      if (done) break;
      collected += decoder.decode(value, { stream: true });
      if (collected.includes('session.status_changed')) break;
    }

    controller.abort();
    await reader.cancel().catch(() => {});

    expect(collected).toContain('event: server.connected');
    expect(collected).toContain(`id: ${env2.id}`);
    expect(collected).toContain('event: session.status_changed');
    expect(collected).not.toContain('event: permissions.updated');
  });
});

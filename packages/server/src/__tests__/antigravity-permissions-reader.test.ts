import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AntigravityPermissionsReader } from '../collectors/antigravity-permissions-reader.js';

describe('AntigravityPermissionsReader', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentdeck-perms-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('merges 4 layers in Deny > Ask > Allow order, detects regex & trustedWorkspaces, and redacts secrets', async () => {
    const configDir = path.join(tmpDir, 'config');
    const projectsDir = path.join(configDir, 'projects');
    const cliDir = path.join(tmpDir, 'antigravity-cli');
    const workspaceDir = path.join(tmpDir, 'my-repo');

    await fs.mkdir(projectsDir, { recursive: true });
    await fs.mkdir(cliDir, { recursive: true });
    await fs.mkdir(path.join(workspaceDir, '.gemini'), { recursive: true });

    await fs.writeFile(
      path.join(configDir, 'config.json'),
      JSON.stringify({
        userSettings: {
          sandboxEnabledAtV2Migration: true,
          secretToken: 'should-not-leak',
        },
        plugins: { p1: { enabled: true } },
      }),
      'utf8'
    );

    await fs.writeFile(
      path.join(cliDir, 'settings.json'),
      JSON.stringify({
        agentMode: 'default',
        model: 'gemini-4-neon-xhigh',
        allowNonWorkspaceAccess: false,
        trustedWorkspaces: [workspaceDir],
        permissions: {
          allow: [
            'command(agy *)',
            'mcp(context7/*)',
            'command(regex:^Invoke-RestMethod\\b.*$)',
          ],
          ask: ['read_url(example.com)'],
          deny: ['command(rm -rf)'],
        },
      }),
      'utf8'
    );

    await fs.writeFile(
      path.join(projectsDir, 'proj-123.json'),
      JSON.stringify({
        id: 'proj-123',
        name: 'my-repo',
        projectResources: {
          resources: [{ folderUri: `file:///${workspaceDir.replace(/\\/g, '/')}` }],
        },
        settings: { artifactReviewMode: 'auto' },
        permissions: {
          allow: ['unsandboxed(git status)'],
        },
      }),
      'utf8'
    );

    await fs.writeFile(
      path.join(workspaceDir, '.gemini', 'settings.json'),
      JSON.stringify({
        permissions: {
          deny: ['write_file(.env)'],
        },
      }),
      'utf8'
    );

    const reader = new AntigravityPermissionsReader({
      sharedConfigPath: path.join(configDir, 'config.json'),
      cliSettingsPath: path.join(cliDir, 'settings.json'),
      projectsConfigDir: projectsDir,
    });

    const view = await reader.getEffectivePermissions({ workspacePath: workspaceDir });

    expect(view.isTrustedWorkspace).toBe(true);
    expect(view.antigravityProjectId).toBe('proj-123');
    expect(view.globalSettings.agentMode).toBe('default');
    expect(view.globalSettings.artifactReviewMode).toBe('auto');

    expect(view.rulesByPrecedence.deny).toHaveLength(2);
    expect(view.rulesByPrecedence.ask).toHaveLength(1);
    expect(view.rulesByPrecedence.allow).toHaveLength(4);

    const regexRule = view.rulesByPrecedence.allow.find((r) => r.isRegex);
    expect(regexRule?.toolCategory).toBe('command');

    const sandboxRule = view.rulesByPrecedence.allow.find((r) => r.toolCategory === 'sandbox');
    expect(sandboxRule?.scope).toBe('project');

    // Secret redaction check
    const sharedLayer = view.layers.find((l) => l.scope === 'shared_global');
    expect(JSON.stringify(sharedLayer?.summary)).not.toContain('should-not-leak');
    expect(JSON.stringify(sharedLayer?.summary)).toContain('<REDACTED>');
  });
});

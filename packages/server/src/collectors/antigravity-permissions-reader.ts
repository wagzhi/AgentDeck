import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  EffectivePermissionsView,
  GlobalPermissionSettings,
  ParsedPermissionRule,
  PermissionAction,
  PermissionLayerSource,
  PermissionScope,
  PermissionToolCategory,
} from '@agentdeck/protocol';
import {
  dirExists,
  fileUriToPath,
  normalizePath,
  normalizeProjectKey,
  readFileWithRetry,
} from '../utils/path-normalize.js';

export interface ProjectConfigRecord {
  id: string;
  name: string;
  workspacePaths: string[];
  projectKeys: string[];
  configPath: string;
  rawConfig: Record<string, unknown>;
}

const SECRET_KEY_RE = /(token|secret|password|apikey|api_key|private_key|auth)/i;

function sanitizeObject(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (depth > 4) return '[Nested]';
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeObject(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_RE.test(k)) {
      out[k] = '<REDACTED>';
    } else {
      out[k] = sanitizeObject(v, depth + 1);
    }
  }
  return out;
}

export function classifyPermissionRule(
  rawRule: string,
  action: PermissionAction,
  scope: PermissionScope,
  sourceFile: string,
  index: number
): ParsedPermissionRule {
  const trimmed = rawRule.trim();
  const match = trimmed.match(/^([a-zA-Z0-9_.-]+)\(([\s\S]*)\)$/);
  const fnName = match?.[1]?.toLowerCase() ?? '';
  const inner = (match?.[2] ?? trimmed).trim();

  let toolCategory: PermissionToolCategory = 'other';
  if (fnName === 'command' || fnName === 'bash' || fnName === 'shell') {
    toolCategory = 'command';
  } else if (fnName === 'read_file' || fnName === 'write_file' || fnName === 'edit_file') {
    toolCategory = 'file';
  } else if (fnName === 'mcp') {
    toolCategory = 'mcp';
  } else if (fnName === 'read_url' || fnName === 'execute_url' || fnName === 'web_fetch') {
    toolCategory = 'network';
  } else if (fnName === 'unsandboxed') {
    toolCategory = 'sandbox';
  }

  const isRegex = inner.startsWith('regex:');
  const target = isRegex ? inner.slice('regex:'.length) : inner;

  return {
    id: `${scope}:${action}:${index}:${trimmed}`,
    raw: trimmed,
    action,
    scope,
    sourceFile: normalizePath(sourceFile),
    toolCategory,
    isRegex,
    target,
  };
}

function extractPermissionListsFromObject(
  obj: Record<string, unknown>,
  scope: PermissionScope,
  sourceFile: string
): ParsedPermissionRule[] {
  const rules: ParsedPermissionRule[] = [];
  const permissionsObj = obj.permissions;

  if (permissionsObj && typeof permissionsObj === 'object' && !Array.isArray(permissionsObj)) {
    const perms = permissionsObj as Record<string, unknown>;
    const mapping: Array<[key: string, action: PermissionAction]> = [
      ['deny', 'deny'],
      ['ask', 'ask'],
      ['allow', 'allow'],
    ];

    for (const [key, action] of mapping) {
      const list = perms[key];
      if (!Array.isArray(list)) continue;
      list.forEach((item, idx) => {
        if (typeof item === 'string' && item.trim()) {
          rules.push(classifyPermissionRule(item, action, scope, sourceFile, idx));
        }
      });
    }
  }

  // Also parse Antigravity V2 permissionGrants map if populated
  const grantsContainer = obj.permissionGrants;
  if (
    grantsContainer &&
    typeof grantsContainer === 'object' &&
    !Array.isArray(grantsContainer)
  ) {
    const nested = (grantsContainer as Record<string, unknown>).permissionGrants ?? grantsContainer;
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      let grantIdx = 0;
      for (const [grantKey, grantVal] of Object.entries(nested as Record<string, unknown>)) {
        if (grantKey === 'v2Migrated') continue;
        if (typeof grantVal === 'string') {
          const lowered = grantVal.toLowerCase();
          const action: PermissionAction = lowered.includes('deny')
            ? 'deny'
            : lowered.includes('ask')
              ? 'ask'
              : 'allow';
          rules.push(classifyPermissionRule(grantKey, action, scope, sourceFile, grantIdx++));
        } else if (Array.isArray(grantVal)) {
          for (const entry of grantVal) {
            if (typeof entry === 'string' && entry.trim()) {
              rules.push(
                classifyPermissionRule(`${grantKey}(${entry})`, 'allow', scope, sourceFile, grantIdx++)
              );
            }
          }
        }
      }
    }
  }

  return rules;
}

async function readJsonSafe(filePath: string): Promise<Record<string, unknown> | null> {
  const raw = await readFileWithRetry(filePath);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export interface AntigravityPermissionsReaderOptions {
  sharedConfigPath: string;
  cliSettingsPath: string;
  projectsConfigDir: string;
}

export class AntigravityPermissionsReader {
  constructor(private readonly options: AntigravityPermissionsReaderOptions) {}

  async readAllProjectConfigs(): Promise<ProjectConfigRecord[]> {
    if (!(await dirExists(this.options.projectsConfigDir))) {
      return [];
    }

    const entries = await fs.readdir(this.options.projectsConfigDir, { withFileTypes: true });
    const records: ProjectConfigRecord[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const fullPath = path.join(this.options.projectsConfigDir, entry.name);
      const parsed = await readJsonSafe(fullPath);
      if (!parsed) continue;

      const id =
        typeof parsed.id === 'string' && parsed.id.trim()
          ? parsed.id.trim()
          : path.basename(entry.name, '.json');
      const name =
        typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : id;

      const workspacePaths: string[] = [];
      const resourcesObj = parsed.projectResources;
      if (
        resourcesObj &&
        typeof resourcesObj === 'object' &&
        !Array.isArray(resourcesObj) &&
        Array.isArray((resourcesObj as Record<string, unknown>).resources)
      ) {
        for (const res of (resourcesObj as Record<string, unknown>).resources as unknown[]) {
          if (res && typeof res === 'object' && !Array.isArray(res)) {
            const folderUri = (res as Record<string, unknown>).folderUri;
            if (typeof folderUri === 'string') {
              const decoded = fileUriToPath(folderUri);
              if (decoded) workspacePaths.push(decoded);
            }
          }
        }
      }

      // Fallback for legacy rootPath / path fields
      for (const fallbackKey of ['rootPath', 'path'] as const) {
        const val = parsed[fallbackKey];
        if (typeof val === 'string' && val.trim()) {
          const decoded = fileUriToPath(val);
          if (decoded && !workspacePaths.includes(decoded)) {
            workspacePaths.push(decoded);
          }
        }
      }

      records.push({
        id,
        name,
        workspacePaths,
        projectKeys: workspacePaths.map((p) => normalizeProjectKey(p)),
        configPath: normalizePath(fullPath),
        rawConfig: parsed,
      });
    }

    return records;
  }

  async readTrustedWorkspaces(): Promise<string[]> {
    const cliSettings = await readJsonSafe(this.options.cliSettingsPath);
    if (!cliSettings || !Array.isArray(cliSettings.trustedWorkspaces)) {
      return [];
    }
    return cliSettings.trustedWorkspaces
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => normalizePath(item));
  }

  async getEffectivePermissions(options: {
    projectKey?: string;
    workspacePath?: string;
    antigravityProjectId?: string;
  } = {}): Promise<EffectivePermissionsView> {
    const layers: PermissionLayerSource[] = [];
    const allRules: ParsedPermissionRule[] = [];
    const globalSettings: GlobalPermissionSettings = {};

    // Layer 1: Shared Global (~/.gemini/config/config.json)
    const sharedConfig = await readJsonSafe(this.options.sharedConfigPath);
    const sharedRules = sharedConfig
      ? extractPermissionListsFromObject(
          sharedConfig,
          'shared_global',
          this.options.sharedConfigPath
        )
      : [];
    allRules.push(...sharedRules);

    if (sharedConfig?.userSettings && typeof sharedConfig.userSettings === 'object') {
      const us = sharedConfig.userSettings as Record<string, unknown>;
      if (typeof us.sandboxEnabledAtV2Migration === 'boolean') {
        globalSettings.sandboxEnabledAtV2Migration = us.sandboxEnabledAtV2Migration;
      }
      allRules.push(
        ...extractPermissionListsFromObject(us, 'shared_global', this.options.sharedConfigPath)
      );
    }

    layers.push({
      scope: 'shared_global',
      label: 'Shared Global (~/.gemini/config/config.json)',
      filePath: normalizePath(this.options.sharedConfigPath),
      exists: sharedConfig !== null,
      ruleCount: sharedRules.length,
      summary: sharedConfig
        ? (sanitizeObject({
            userSettings: sharedConfig.userSettings,
            pluginCount:
              sharedConfig.plugins && typeof sharedConfig.plugins === 'object'
                ? Object.keys(sharedConfig.plugins as Record<string, unknown>).length
                : 0,
          }) as Record<string, unknown>)
        : undefined,
    });

    // Layer 2: CLI Global (~/.gemini/antigravity-cli/settings.json)
    const cliSettings = await readJsonSafe(this.options.cliSettingsPath);
    const cliRules = cliSettings
      ? extractPermissionListsFromObject(cliSettings, 'cli_global', this.options.cliSettingsPath)
      : [];
    allRules.push(...cliRules);

    let trustedWorkspaces: string[] = [];
    if (cliSettings) {
      if (typeof cliSettings.agentMode === 'string') {
        globalSettings.agentMode = cliSettings.agentMode;
      }
      if (typeof cliSettings.model === 'string') {
        globalSettings.model = cliSettings.model;
      }
      if (typeof cliSettings.allowNonWorkspaceAccess === 'boolean') {
        globalSettings.allowNonWorkspaceAccess = cliSettings.allowNonWorkspaceAccess;
      }
      if (Array.isArray(cliSettings.trustedWorkspaces)) {
        trustedWorkspaces = cliSettings.trustedWorkspaces
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => normalizePath(item));
      }
    }

    layers.push({
      scope: 'cli_global',
      label: 'CLI Global (~/.gemini/antigravity-cli/settings.json)',
      filePath: normalizePath(this.options.cliSettingsPath),
      exists: cliSettings !== null,
      ruleCount: cliRules.length,
      summary: cliSettings
        ? (sanitizeObject({
            agentMode: cliSettings.agentMode,
            model: cliSettings.model,
            allowNonWorkspaceAccess: cliSettings.allowNonWorkspaceAccess,
            trustedWorkspacesCount: trustedWorkspaces.length,
          }) as Record<string, unknown>)
        : undefined,
    });

    // Layer 3: Project Config (~/.gemini/config/projects/<uuid>.json)
    const normalizedKey = options.projectKey
      ? normalizeProjectKey(options.projectKey)
      : options.workspacePath
        ? normalizeProjectKey(options.workspacePath)
        : undefined;

    const projectConfigs = await this.readAllProjectConfigs();
    const matchedProject = projectConfigs.find((proj) => {
      if (options.antigravityProjectId && proj.id === options.antigravityProjectId) {
        return true;
      }
      if (normalizedKey && proj.projectKeys.includes(normalizedKey)) {
        return true;
      }
      return false;
    });

    if (matchedProject) {
      const projRules = extractPermissionListsFromObject(
        matchedProject.rawConfig,
        'project',
        matchedProject.configPath
      );
      allRules.push(...projRules);

      if (
        matchedProject.rawConfig.settings &&
        typeof matchedProject.rawConfig.settings === 'object'
      ) {
        const ps = matchedProject.rawConfig.settings as Record<string, unknown>;
        if (typeof ps.artifactReviewMode === 'string') {
          globalSettings.artifactReviewMode = ps.artifactReviewMode;
        }
      }

      layers.push({
        scope: 'project',
        label: `Project (${matchedProject.name})`,
        filePath: matchedProject.configPath,
        exists: true,
        ruleCount: projRules.length,
        summary: sanitizeObject({
          id: matchedProject.id,
          name: matchedProject.name,
          settings: matchedProject.rawConfig.settings,
        }) as Record<string, unknown>,
      });
    } else if (normalizedKey) {
      layers.push({
        scope: 'project',
        label: 'Project (~/.gemini/config/projects/<uuid>.json)',
        filePath: normalizePath(path.join(this.options.projectsConfigDir, 'default-cli-project.json')),
        exists: false,
        ruleCount: 0,
      });
    }

    // Layer 4: Workspace Local (<workspace>/.gemini/settings.json)
    const resolvedWorkspacePath =
      options.workspacePath ?? matchedProject?.workspacePaths[0];
    if (resolvedWorkspacePath && resolvedWorkspacePath !== 'unassigned') {
      const wsSettingsPath = path.join(resolvedWorkspacePath, '.gemini', 'settings.json');
      const wsSettings = await readJsonSafe(wsSettingsPath);
      const wsRules = wsSettings
        ? extractPermissionListsFromObject(wsSettings, 'workspace', wsSettingsPath)
        : [];
      allRules.push(...wsRules);

      layers.push({
        scope: 'workspace',
        label: 'Workspace (.gemini/settings.json)',
        filePath: normalizePath(wsSettingsPath),
        exists: wsSettings !== null,
        ruleCount: wsRules.length,
        summary: wsSettings
          ? (sanitizeObject(wsSettings) as Record<string, unknown>)
          : undefined,
      });
    }

    const trustedKeys = new Set(trustedWorkspaces.map((w) => normalizeProjectKey(w)));
    const isTrustedWorkspace = normalizedKey ? trustedKeys.has(normalizedKey) : false;

    const rulesByPrecedence = {
      deny: allRules.filter((r) => r.action === 'deny'),
      ask: allRules.filter((r) => r.action === 'ask'),
      allow: allRules.filter((r) => r.action === 'allow'),
    };

    return {
      projectKey: normalizedKey,
      projectName: matchedProject?.name,
      workspacePath: resolvedWorkspacePath ? normalizePath(resolvedWorkspacePath) : undefined,
      antigravityProjectId: matchedProject?.id ?? options.antigravityProjectId,
      isTrustedWorkspace,
      trustedWorkspaces,
      globalSettings,
      layers,
      rulesByPrecedence,
      updatedAt: new Date().toISOString(),
    };
  }
}

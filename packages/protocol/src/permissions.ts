export type PermissionScope = 'shared_global' | 'cli_global' | 'project' | 'workspace';

export type PermissionAction = 'deny' | 'ask' | 'allow';

export type PermissionToolCategory =
  | 'command'
  | 'file'
  | 'mcp'
  | 'network'
  | 'sandbox'
  | 'other';

export interface ParsedPermissionRule {
  id: string;
  raw: string;
  action: PermissionAction;
  scope: PermissionScope;
  sourceFile: string;
  toolCategory: PermissionToolCategory;
  isRegex: boolean;
  target: string;
}

export interface PermissionLayerSource {
  scope: PermissionScope;
  label: string;
  filePath: string;
  exists: boolean;
  ruleCount: number;
  summary?: Record<string, unknown>;
}

export interface GlobalPermissionSettings {
  agentMode?: string;
  model?: string;
  allowNonWorkspaceAccess?: boolean;
  sandboxEnabledAtV2Migration?: boolean;
  artifactReviewMode?: string;
}

export interface EffectivePermissionsView {
  projectKey?: string;
  projectName?: string;
  workspacePath?: string;
  antigravityProjectId?: string;
  isTrustedWorkspace: boolean;
  trustedWorkspaces: string[];
  globalSettings: GlobalPermissionSettings;
  layers: PermissionLayerSource[];
  rulesByPrecedence: {
    deny: ParsedPermissionRule[];
    ask: ParsedPermissionRule[];
    allow: ParsedPermissionRule[];
  };
  updatedAt: string;
}

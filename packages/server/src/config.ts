import os from 'node:os';
import path from 'node:path';

export interface AgentDeckConfig {
  host: string;
  port: number;
  geminiHome: string;
  antigravityCliDir: string;
  projectsConfigDir: string;
  sharedConfigPath: string;
  cliSettingsPath: string;
  cliBrainDir: string;
  cliSummaryDbPath: string;
  agyBin: string;
  cliCacheTtlMs: number;
  webDistDir?: string;
}

export function loadConfig(overrides: Partial<AgentDeckConfig> = {}): AgentDeckConfig {
  const geminiHome =
    overrides.geminiHome ??
    process.env.AGENTDECK_GEMINI_HOME ??
    path.join(os.homedir(), '.gemini');

  const antigravityCliDir =
    overrides.antigravityCliDir ?? path.join(geminiHome, 'antigravity-cli');

  const portEnv = process.env.AGENTDECK_PORT ? Number(process.env.AGENTDECK_PORT) : 4097;

  return {
    host: overrides.host ?? process.env.AGENTDECK_HOST ?? '127.0.0.1',
    port: overrides.port ?? (Number.isFinite(portEnv) && portEnv > 0 ? portEnv : 4097),
    geminiHome,
    antigravityCliDir,
    projectsConfigDir: overrides.projectsConfigDir ?? path.join(geminiHome, 'config', 'projects'),
    sharedConfigPath: overrides.sharedConfigPath ?? path.join(geminiHome, 'config', 'config.json'),
    cliSettingsPath: overrides.cliSettingsPath ?? path.join(antigravityCliDir, 'settings.json'),
    cliBrainDir: overrides.cliBrainDir ?? path.join(antigravityCliDir, 'brain'),
    cliSummaryDbPath:
      overrides.cliSummaryDbPath ?? path.join(antigravityCliDir, 'conversation_summaries.db'),
    agyBin: overrides.agyBin ?? process.env.AGENTDECK_AGY_BIN ?? 'agy',
    cliCacheTtlMs: overrides.cliCacheTtlMs ?? 5000,
    webDistDir: overrides.webDistDir ?? process.env.AGENTDECK_WEB_DIST_DIR,
  };
}

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fileUriToPath,
  isPathInside,
  normalizePath,
  normalizeProjectKey,
  projectDisplayName,
  readFileWithRetry,
} from '../utils/path-normalize.js';

describe('path-normalize utilities', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes Windows drive paths and unifies projectKey casing', () => {
    expect(normalizePath('E:\\workspace\\AgentDeck\\')).toBe('e:/workspace/AgentDeck');
    expect(normalizePath('e:/workspace/AgentDeck/')).toBe('e:/workspace/AgentDeck');
    expect(normalizeProjectKey('E:\\workspace\\AgentDeck')).toBe('e:/workspace/agentdeck');
    expect(normalizeProjectKey('e:/Workspace/agentdeck/')).toBe('e:/workspace/agentdeck');
  });

  it('decodes file:// URIs including percent-encoded Windows drive colons', () => {
    expect(fileUriToPath('file:///E:/terabits/pubgym-backend')).toBe(
      'e:/terabits/pubgym-backend'
    );
    expect(fileUriToPath('file:///e%3A/workspace/plan-spec')).toBe('e:/workspace/plan-spec');
    expect(fileUriToPath('file://localhost/C:/Users/wagzh')).toBe('c:/Users/wagzh');
    expect(projectDisplayName('e:/workspace/AgentDeck')).toBe('AgentDeck');
  });

  it('prevents path traversal via isPathInside', () => {
    const root = path.resolve(os.tmpdir(), 'agentdeck-root');
    expect(isPathInside(path.join(root, 'sess-1', 'walkthrough.md'), root)).toBe(true);
    expect(isPathInside(path.join(root, '..', 'outside.txt'), root)).toBe(false);
    expect(isPathInside(path.resolve(os.tmpdir(), 'agentdeck-root-evil', 'x.md'), root)).toBe(
      false
    );
  });

  it('retries EBUSY errors and succeeds on subsequent attempt', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agentdeck-retry-'));
    const target = path.join(tmpDir, 'test.md');
    await fs.writeFile(target, 'hello retry', 'utf8');

    const origReadFile = fs.readFile;
    let attempts = 0;
    vi.spyOn(fs, 'readFile').mockImplementation(((...args: Parameters<typeof fs.readFile>) => {
      attempts++;
      if (attempts === 1) {
        const err = new Error('file busy') as NodeJS.ErrnoException;
        err.code = 'EBUSY';
        return Promise.reject(err);
      }
      return origReadFile(...args);
    }) as typeof fs.readFile);

    const text = await readFileWithRetry(target, [10, 20]);
    expect(text).toBe('hello retry');
    expect(attempts).toBe(2);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('returns null when file does not exist (ENOENT)', async () => {
    const text = await readFileWithRetry(path.join(os.tmpdir(), 'nonexistent-agentdeck-file.md'));
    expect(text).toBeNull();
  });
});

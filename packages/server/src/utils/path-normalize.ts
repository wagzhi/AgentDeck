import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Normalize a filesystem path to POSIX forward slashes with lowercase Windows drive letter.
 * Preserves path casing beyond the drive letter for display purposes.
 */
export function normalizePath(inputPath: string): string {
  const trimmed = inputPath.trim();
  if (!trimmed) return '';

  // Keep already-normalized Windows drive paths consistent across platforms
  const isWinDrive = /^[a-zA-Z]:[\\/]/.test(trimmed);
  let normalized = isWinDrive ? trimmed.replace(/\\/g, '/') : path.resolve(trimmed).replace(/\\/g, '/');

  // Collapse duplicate slashes (except UNC leading //)
  normalized = normalized.replace(/([^:])\/{2,}/g, '$1/');

  // Lowercase Windows drive letter
  if (/^[A-Z]:\//.test(normalized)) {
    normalized = normalized[0]!.toLowerCase() + normalized.slice(1);
  }

  // Strip trailing slash unless root ('/' or 'c:/')
  if (normalized.length > 1 && !/^[a-z]:\/$/.test(normalized)) {
    normalized = normalized.replace(/\/+$/, '');
  }

  return normalized;
}

/**
 * Canonical project grouping key. On Windows paths (drive letter), lowercases the entire key
 * so `E:\workspace\AgentDeck` and `e:/workspace/agentdeck` never create duplicate projects.
 */
export function normalizeProjectKey(inputPath: string): string {
  const norm = normalizePath(inputPath);
  if (!norm) return 'unassigned';
  if (/^[a-z]:\//.test(norm)) {
    return norm.toLowerCase();
  }
  return norm;
}

/**
 * Decode a `file://` URI (including percent-encoded forms like `file:///e%3A/workspace/plan-spec`)
 * into a normalized display path.
 */
export function fileUriToPath(uri: string): string | null {
  const trimmed = uri.trim();
  if (!trimmed) return null;

  if (!trimmed.toLowerCase().startsWith('file://')) {
    return normalizePath(trimmed);
  }

  let rest = trimmed.slice('file://'.length);
  if (rest.toLowerCase().startsWith('localhost/')) {
    rest = rest.slice('localhost'.length);
  }

  try {
    rest = decodeURIComponent(rest);
  } catch {
    // Keep raw string if malformed percent-encoding
  }

  // Strip leading slash before Windows drive letter: `/e:/workspace/...` -> `e:/workspace/...`
  if (/^\/[a-zA-Z]:/.test(rest)) {
    rest = rest.slice(1);
  }

  return normalizePath(rest);
}

/**
 * Extract a short human-friendly workspace folder name from a normalized path.
 */
export function projectDisplayName(workspacePath: string): string {
  const norm = normalizePath(workspacePath);
  if (!norm || norm === 'unassigned') return 'Unassigned Workspace';
  const parts = norm.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? norm;
}

/**
 * Verify that `candidatePath` resolves strictly inside `rootDir` (prevents path traversal).
 */
export function isPathInside(candidatePath: string, rootDir: string): boolean {
  const normCandidate = normalizeProjectKey(path.resolve(candidatePath));
  const normRoot = normalizeProjectKey(path.resolve(rootDir));
  if (!normRoot) return false;
  return normCandidate === normRoot || normCandidate.startsWith(`${normRoot}/`);
}

/**
 * Read a UTF-8 file with short exponential backoff retries to tolerate Windows EBUSY/EPERM locks
 * while Antigravity CLI is actively flushing files to disk.
 */
export async function readFileWithRetry(
  filePath: string,
  delaysMs: number[] = [50, 150, 300]
): Promise<string | null> {
  for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') return null;
      if (
        (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') &&
        attempt < delaysMs.length
      ) {
        await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt]));
        continue;
      }
      throw err;
    }
  }
  return null;
}

export async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function dirExists(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

import { lstatSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';

const PROTECTED_NAMES = new Set([
  'sessions', 'projects', 'skills', 'plugins', 'profiles',
  'settings.yaml', 'config.toml', 'models.json', '.credentials.yaml',
  'auth.json', 'auth.toml', 'workbuddy.db',
]);
const LOG_RE = /\.(?:log|old\.log|jsonl)$/i;

export function isProtectedPath(filePath) {
  const name = basename(filePath).toLowerCase();
  return PROTECTED_NAMES.has(name) || /\.(?:db|sqlite|sqlite3)(?:-(?:shm|wal))?$/i.test(name);
}

export function validateRetentionDays(value, fallback = 7) {
  const days = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(days) || days < 0) throw new Error('日志保留天数必须是大于或等于 0 的数字');
  return days;
}

function canonicalPath(path) {
  const resolved = resolve(path);
  const real = realPath(resolved);
  return real ? normalize(real) : resolved;
}

export function isInside(parent, child) {
  const parentPath = canonicalPath(parent);
  const childPath = canonicalPath(child);
  const rel = relative(parentPath, childPath);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

function realPath(path) {
  try { return realpathSync(path); } catch { return null; }
}

function walkFiles(root, onFile, depth = 0, maxDepth = 24) {
  if (depth > maxDepth) return;
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const full = resolve(root, entry.name);
    if (entry.isSymbolicLink()) continue;
    try {
      if (entry.isDirectory()) walkFiles(full, onFile, depth + 1, maxDepth);
      else if (entry.isFile()) onFile(full);
    } catch { /* 文件在扫描期间消失时跳过 */ }
  }
}

function findToolResultDirs(projectsRoot) {
  const dirs = [];
  let projects;
  try { projects = readdirSync(projectsRoot, { withFileTypes: true }); } catch { return dirs; }
  for (const project of projects) {
    if (!project.isDirectory() || project.isSymbolicLink()) continue;
    const projectPath = resolve(projectsRoot, project.name);
    let sessions;
    try { sessions = readdirSync(projectPath, { withFileTypes: true }); } catch { continue; }
    for (const session of sessions) {
      if (!session.isDirectory() || session.isSymbolicLink()) continue;
      const candidate = resolve(projectPath, session.name, 'tool-results');
      try {
        if (lstatSync(candidate).isDirectory() && !lstatSync(candidate).isSymbolicLink()) dirs.push(candidate);
      } catch { /* 不存在或非目录 */ }
    }
  }
  return dirs;
}

/** 展开清理目标为明确的文件/目录列表；只读且不跟随链接。 */
export function expandTarget(target, options = {}) {
  const now = options.now || Date.now();
  const retentionDays = validateRetentionDays(options.retentionDays, 7);
  const cutoff = now - retentionDays * 86400_000;
  const files = [];
  const directories = [];
  const addFile = (path) => { if (!isProtectedPath(path)) files.push(path); };

  if (target.kind === 'tool-results') {
    directories.push(...findToolResultDirs(target.roots[0]));
  } else if (target.kind === 'stale-logs') {
    for (const root of target.roots) {
      walkFiles(root, (path) => {
        try {
          const st = lstatSync(path);
          if (!st.isSymbolicLink() && st.mtimeMs < cutoff && LOG_RE.test(path)) addFile(path);
        } catch { /* 忽略扫描竞争 */ }
      });
    }
  } else {
    for (const root of target.roots) {
      try {
        const st = lstatSync(root);
        if (st.isSymbolicLink() || isProtectedPath(root)) continue;
        if (st.isDirectory()) directories.push(root);
        else if (st.isFile()) addFile(root);
      } catch { /* 目录不存在 */ }
    }
  }
  return { files: [...new Set(files)], directories: [...new Set(directories)] };
}

function measure(path) {
  let size = 0;
  let files = 0;
  let truncated = false;
  let stack;
  try {
    const st = lstatSync(path);
    if (st.isSymbolicLink()) return { size, files, truncated };
    if (st.isFile()) return { size: st.size, files: 1, truncated };
    if (!st.isDirectory()) return { size, files, truncated };
    stack = [path];
  } catch { return { size, files, truncated }; }
  const walk = (dir, depth) => {
    if (depth > 24) { truncated = true; return; }
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { truncated = true; return; }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = join(dir, entry.name);
      try {
        if (entry.isDirectory()) walk(full, depth + 1);
        else if (entry.isFile()) { size += statSync(full).size; files++; }
      } catch { truncated = true; }
    }
  };
  for (const root of stack) walk(root, 0);
  return { size, files, truncated };
}

/** 删除前重新校验：实际路径仍在白名单内、非链接、非受保护对象。 */
function assertSafeToDelete(target, path) {
  if (target.kind === 'stale-logs') {
    if (!LOG_RE.test(path)) throw new Error('仅允许删除日志文件');
    if (!target.roots.some((root) => isInside(root, path))) throw new Error('日志路径越界');
  } else {
    const allowed = expandTarget(target, { retentionDays: 0 });
    const allowedPaths = [...allowed.files, ...allowed.directories].map((candidate) => resolve(candidate));
    if (!allowedPaths.some((candidate) => resolve(candidate) === resolve(path))) {
      throw new Error('路径不在注册表白名单内，已拒绝删除');
    }
  }
  if (isProtectedPath(path)) throw new Error('路径属于受保护对象，已拒绝删除');
  const st = lstatSync(path);
  if (st.isSymbolicLink()) throw new Error('符号链接不处理');
  const real = realPath(path);
  if (!real || canonicalPath(real) !== canonicalPath(path)) throw new Error('路径解析不一致，已拒绝删除');
  if (target.kind === 'tool-results') {
    if (basename(path) !== 'tool-results' || !isInside(target.roots[0], path)) {
      throw new Error('tool-results 路径层级不合法');
    }
    const projectsRoot = canonicalPath(target.roots[0]);
    let cursor = canonicalPath(path);
    while (cursor !== projectsRoot) {
      const st = lstatSync(cursor);
      if (st.isSymbolicLink()) throw new Error('tool-results 父路径包含符号链接');
      const parent = dirname(cursor);
      if (parent === cursor) throw new Error('tool-results 父路径越界');
      cursor = parent;
    }
  } else if (target.kind !== 'stale-logs' && !target.roots.some((root) => canonicalPath(root) === canonicalPath(path) || isInside(root, path))) {
    throw new Error('路径超出目标根目录');
  }
}

/** 精确删除，返回逐项结果；失败不会扩大删除范围。 */
export function deleteExpandedTarget(target, expanded) {
  const result = { removed: [], failed: [], freedBytes: 0 };
  for (const path of expanded.files) {
    try {
      assertSafeToDelete(target, path);
      const size = measure(path).size;
      rmSync(path, { force: false });
      result.removed.push(path);
      result.freedBytes += size;
    } catch (error) { result.failed.push({ path, error: error.stack || error.message }); }
  }
  for (const path of expanded.directories) {
    try {
      assertSafeToDelete(target, path);
      const size = measure(path).size;
      rmSync(path, { recursive: true, force: false });
      result.removed.push(path);
      result.freedBytes += size;
    } catch (error) { result.failed.push({ path, error: error.stack || error.message }); }
  }
  return result;
}

export { measure as measurePath };

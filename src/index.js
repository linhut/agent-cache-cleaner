import { CACHE_LEVELS, DEFAULT_RETENTION_DAYS, createRegistry } from './registry.js';
import { deleteExpandedTarget, expandTarget, measurePath, validateRetentionDays } from './filesystem.js';

function validateLevel(level) {
  if (!CACHE_LEVELS.includes(level)) throw new Error(`未知清理级别：${level}，可选 safe / temp / deep`);
}

export async function scanAgentCaches(options = {}) {
  const retentionDays = validateRetentionDays(options.retentionDays, DEFAULT_RETENTION_DAYS);
  const targets = [];
  for (const target of createRegistry(options)) {
    if (options.agents?.length && !options.agents.includes(target.agent)) continue;
    if (options.level && target.level !== options.level) continue;
    if (options.targetId && target.id !== options.targetId) continue;
    const expanded = expandTarget(target, { retentionDays, now: options.now });
    let size = 0;
    let fileCount = 0;
    let truncated = false;
    for (const path of [...expanded.files, ...expanded.directories]) {
      const measured = measurePath(path);
      size += measured.size;
      fileCount += measured.files;
      truncated ||= measured.truncated;
    }
    targets.push({ ...target, size, fileCount, truncated, paths: expanded.directories, files: expanded.files });
  }
  targets.sort((a, b) => b.size - a.size);
  const agents = Object.values(targets.reduce((groups, target) => {
    groups[target.agent] ||= { agent: target.agent, size: 0, targetCount: 0 };
    groups[target.agent].size += target.size;
    groups[target.agent].targetCount += 1;
    return groups;
  }, {})).sort((a, b) => b.size - a.size);
  return {
    mode: 'scan', retentionDays,
    totalBytes: targets.reduce((sum, target) => sum + target.size, 0),
    totalFiles: targets.reduce((sum, target) => sum + target.fileCount, 0),
    agents, targets,
  };
}

export async function planCleanup(options = {}) {
  const level = options.level || 'safe';
  validateLevel(level);
  return {
    mode: 'plan', level,
    ...(await scanAgentCaches({ ...options, level })),
    mode: 'plan', level,
  };
}

export async function executeCleanup(options = {}) {
  if (options.confirm !== true) throw new Error('执行清理必须显式传入 confirm=true；请先扫描或使用 clean --preview 预览');
  const level = options.level || 'safe';
  validateLevel(level);
  if (level === 'deep' && options.confirmDeep !== true) {
    throw new Error('深度清理必须显式传入 confirmDeep=true');
  }
  const targets = createRegistry(options).filter((target) => target.level === level
    && (!options.agents?.length || options.agents.includes(target.agent))
    && (!options.targetId || target.id === options.targetId));
  if (options.targetId && targets.length === 0) throw new Error(`未知或不属于 ${level} 级别的缓存项：${options.targetId}`);
  const results = [];
  for (const target of targets) {
    const expanded = expandTarget(target, options);
    const result = deleteExpandedTarget(target, expanded);
    results.push({ id: target.id, agent: target.agent, name: target.name, ...result });
  }
  return {
    mode: 'clean', level,
    freedBytes: results.reduce((sum, result) => sum + result.freedBytes, 0),
    removedCount: results.reduce((sum, result) => sum + result.removed.length, 0),
    failedCount: results.reduce((sum, result) => sum + result.failed.length, 0),
    results,
  };
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

export { CACHE_LEVELS, DEFAULT_RETENTION_DAYS };

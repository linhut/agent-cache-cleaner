import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * 缓存注册表是唯一事实源：扫描、预览和删除共享同一份声明。
 * roots 为可删除的根；kind 为目录/文件/过期日志/WorkBuddy 工具结果。
 * 未在此注册的路径一律不处理，不接受任意用户路径。
 */
export function createRegistry(context = {}) {
  const home = context.home || homedir();
  const dshHome = context.dshHome || join(home, '.dsh');
  const manager = join(dshHome, 'manager');
  const wb = join(home, '.workbuddy');
  const claude = join(home, '.claude');
  const codex = join(home, '.codex');
  const atom = join(home, '.atomcode');
  const buddy = join(home, '.codebuddy');
  const targets = [];
  const add = (id, agent, name, level, kind, roots, hint) => targets.push({
    id, agent, name, level, kind, roots: Array.isArray(roots) ? roots : [roots], hint,
  });

  add('wb-cache', 'WorkBuddy', '缓存与产品溢出', 'safe', 'directory', join(wb, 'cache'), '产品配置和会话溢出缓存，可再生');
  add('wb-pending-telemetry', 'WorkBuddy', '待上报遥测', 'safe', 'directory', join(wb, 'pending-telemetry'), '待上报遥测队列');
  add('wb-tmp', 'WorkBuddy', '临时文件', 'temp', 'directory', [join(wb, 'tmp'), join(wb, 'tmp_ppt')], '任务临时目录');
  add('wb-clipboard', 'WorkBuddy', '剪贴板图片', 'temp', 'directory', join(wb, 'clipboard-images'), '剪贴板临时图片');
  add('wb-shell-snapshots', 'WorkBuddy', 'Shell 快照', 'temp', 'directory', join(wb, 'shell-snapshots'), '终端会话快照');
  add('wb-logs', 'WorkBuddy', '过期运行日志', 'temp', 'stale-logs', join(wb, 'logs'), '仅删除超过保留期的日志文件，不删除数据库与活跃文件');
  add('wb-tool-results', 'WorkBuddy', '会话工具结果缓存', 'deep', 'tool-results', join(wb, 'projects'), '仅会话桶内的 tool-results；不动会话 JSONL');
  add('wb-file-history', 'WorkBuddy', '文件编辑历史', 'deep', 'directory', join(wb, 'file-history'), '可能影响文件回滚，清理前请确认');
  add('wb-blobs', 'WorkBuddy', 'Blob 内容存储', 'deep', 'directory', join(wb, 'blobs'), '内容寻址对象，可能影响附件与历史内容');

  add('dsh-plugin-cache', 'DSH', '插件下载缓存', 'safe', 'directory', join(manager, 'plugin-cache'), '插件包缓存，可重新下载');
  add('dsh-marketplace-cache', 'DSH', '插件市场缓存', 'safe', 'file', join(manager, 'marketplace-cache.json'), '市场索引缓存文件');
  add('dsh-trash', 'DSH', '回收站 _trash', 'safe', 'directory', join(dshHome, '_trash'), '已移入回收站的文件');
  add('dsh-logs', 'DSH', '过期运行日志', 'temp', 'stale-logs', join(dshHome, 'logs'), '仅删除超过保留期的日志文件');

  add('claude-cache', 'Claude Code', '缓存', 'safe', 'directory', join(claude, 'cache'), '可再生缓存');
  add('claude-backups', 'Claude Code', '配置备份', 'temp', 'directory', join(claude, 'backups'), '旧配置备份，不影响当前配置');
  add('codex-tmp', 'Codex CLI', '临时文件', 'temp', 'directory', join(codex, 'tmp'), '临时目录');
  add('codex-logs', 'Codex CLI', '日志数据库', 'temp', 'codex-logs', [join(codex, 'logs_2.sqlite'), join(codex, 'logs_2.sqlite-shm'), join(codex, 'logs_2.sqlite-wal')], '请退出 Codex 后清理日志数据库');
  add('atom-telemetry', 'AtomCode', '遥测', 'safe', 'directory', join(atom, 'telemetry'), '遥测数据');
  add('atom-logs', 'AtomCode', '过期运行日志', 'temp', 'stale-logs', join(atom, 'logs'), '仅删除超过保留期的日志文件');
  add('atom-staged', 'AtomCode', '暂存区', 'deep', 'directory', join(atom, 'staged'), '暂存内容可能尚未提交，谨慎清理');
  add('codebuddy-diagnostics', 'CodeBuddy', '诊断输出', 'safe', 'directory', join(buddy, 'diagnostics'), '诊断输出');
  add('codebuddy-logs', 'CodeBuddy', '过期运行日志', 'temp', 'stale-logs', join(buddy, 'logs'), '仅删除超过保留期的日志文件');
  return targets;
}

export const CACHE_LEVELS = ['safe', 'temp', 'deep'];
export const LEVEL_LABELS = { safe: '安全缓存', temp: '过期日志与临时文件', deep: '深度缓存' };
export const DEFAULT_RETENTION_DAYS = 7;

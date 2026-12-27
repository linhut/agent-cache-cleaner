import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';

const START = '<!-- agent-cache-cleaner:workspace-cache -->';
const END = '<!-- /agent-cache-cleaner:workspace-cache -->';
const BLOCK_RE = /\n?<!-- agent-cache-cleaner:workspace-cache -->[\s\S]*?<!-- \/agent-cache-cleaner:workspace-cache -->\n?/;

export function normalizeCacheDir(value) {
  const raw = String(value || '').trim().replace(/^['"]|['"]$/g, '');
  if (!raw) throw new Error('缓存目录不能为空');
  if (/\0|\r|\n|<!--/.test(raw)) throw new Error('缓存目录不能包含换行或提示词标记');
  if (!isAbsolute(raw)) throw new Error('缓存目录必须是绝对路径');
  return resolve(raw);
}

function buildBlock(dir) {
  return `${START}\n# Agent 过程缓存工作目录\n- 所有 Agent 的可再生过程缓存统一使用根目录：${dir}\n- 临时脚本、下载、日志、转换中间产物按工作区与任务分别存放，避免项目间互相覆盖。\n- 正式交付物、源码、配置和长期知识仍写入用户指定位置，不放入过程缓存目录。\n- 任务完成后清理本任务临时文件；未经用户明确确认，不删除其他任务或历史文件。\n${END}`;
}

export function setWorkspaceCache(input) {
  const dir = normalizeCacheDir(input.dir);
  const enabled = input.enabled !== false;
  const agentsFile = input.agentsFile || join(input.dshHome || join(homedir(), '.dsh'), 'AGENTS.md');
  const existed = existsSync(agentsFile);
  const previous = existed ? readFileSync(agentsFile, 'utf-8') : '';
  let next = previous;
  if (!enabled) next = previous.replace(BLOCK_RE, '');
  else if (BLOCK_RE.test(previous)) next = previous.replace(BLOCK_RE, `\n${buildBlock(dir)}\n`);
  else next = previous.trimEnd() ? `${previous.replace(/\s+$/, '')}\n\n${buildBlock(dir)}\n` : `${buildBlock(dir)}\n`;
  if (next === previous) return { success: true, changed: false, enabled, dir, agentsFile };
  if (enabled) mkdirSync(dir, { recursive: true });
  mkdirSync(dirname(agentsFile), { recursive: true });
  writeFileSync(agentsFile, next, 'utf-8');
  return { success: true, changed: true, enabled, dir, agentsFile };
}

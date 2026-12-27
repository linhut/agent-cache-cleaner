#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { CACHE_LEVELS, executeCleanup, formatBytes, planCleanup, scanAgentCaches } from '../src/index.js';
import { setWorkspaceCache } from '../src/workspace-cache.js';

const LEVEL_NAMES = { safe: '安全缓存', temp: '过期日志与临时文件', deep: '深度缓存' };

function parseArgs(argv) {
  const [command = 'help', ...args] = argv;
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) throw new Error(`未知参数：${arg}`);
    const [rawKey, inline] = arg.slice(2).split('=', 2);
    const key = rawKey.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (['yes', 'json', 'preview', 'disable', 'confirmDeep'].includes(key)) options[key] = inline === undefined ? true : inline === 'true';
    else options[key] = inline === undefined ? args[++i] : inline;
  }
  return { command, options };
}

function contextFrom(options) {
  return {
    level: options.level,
    targetId: options.target,
    agents: options.agent ? String(options.agent).split(',') : undefined,
    retentionDays: options.days === undefined ? undefined : Number(options.days),
    home: options.home,
    dshHome: options.dshHome,
  };
}

function printPlan(plan) {
  console.log(`\nAgent 垃圾清理大师｜${plan.mode === 'plan' ? '清理预览' : '缓存盘点'}｜${LEVEL_NAMES[plan.level] || '全部级别'}`);
  console.log(`可清理 ${formatBytes(plan.totalBytes)}，共 ${plan.totalFiles} 个文件；日志保留期 ${plan.retentionDays} 天。\n`);
  if (plan.targets.length === 0) console.log('未发现匹配的缓存目标。');
  for (const target of plan.targets) {
    console.log(`${target.agent}｜${target.name}｜${formatBytes(target.size)}｜${target.fileCount} 个文件｜${target.id}`);
    console.log(`  ${target.hint}`);
    if (target.paths.length > 0) console.log(`  ${target.paths.length} 个目录${target.files.length > 0 ? `，${target.files.length} 个日志/缓存文件` : ''}`);
    if (target.truncated) console.log('  注意：部分深层目录未能完整统计，清理前请复核。');
  }
  console.log('\n保护范围：会话记录、配置、凭据、数据库、技能、插件不会被清理；符号链接不跟随。');
  if (plan.mode === 'plan') console.log('这是预览，没有删除任何文件。执行需添加 --yes，深度清理请同时添加 --confirm-deep。');
}

async function confirmExecution(plan, options) {
  if (plan.totalBytes === 0) { console.log('没有可清理内容，未执行任何操作。'); return false; }
  if ((options.level || 'safe') === 'deep' && options.confirmDeep !== true) {
    throw new Error('深度清理可能影响文件回滚、附件或历史结果，必须添加 --confirm-deep 再次确认');
  }
  if (options.yes === true) return true;
  if (!stdin.isTTY) throw new Error('非交互环境必须添加 --yes 才会执行删除；默认仅预览');
  const rl = createInterface({ input: stdin, output: stdout });
  const answer = await rl.question(`\n确认永久删除以上 ${formatBytes(plan.totalBytes)} 缓存吗？请输入 DELETE：`);
  rl.close();
  if (answer.trim() !== 'DELETE') { console.log('已取消，未删除任何文件。'); return false; }
  return true;
}

function help() {
  console.log(`Agent 垃圾清理大师 (agent-cache-cleaner)

用法：
  agent-cache-cleaner scan [--json] [--agent WorkBuddy,DSH] [--days 7]
  agent-cache-cleaner clean [--level safe|temp|deep] [--target ID] [--preview] [--yes]
  agent-cache-cleaner cache-dir --dir "绝对路径" [--disable]

默认行为：
  scan 只读盘点；clean 先预览，交互输入 DELETE 或显式 --yes 才删除。
  temp 默认只清理超过 7 天的日志文件；deep 额外要求 --confirm-deep。

示例：
  agent-cache-cleaner clean --level safe --yes
  agent-cache-cleaner clean --level temp --days 14 --preview
  agent-cache-cleaner clean --level deep --target wb-tool-results --yes --confirm-deep
  agent-cache-cleaner cache-dir --dir "D:\\agent-cache"

选项：
  --json         输出 JSON（便于自动化和其他 Agent 调用）
  --agent        逗号分隔的 Agent 名称过滤
  --target       只处理指定缓存项 ID
  --days         日志保留天数，默认 7
  --home         覆盖用户主目录（主要用于隔离测试）
  --dsh-home     覆盖 DSH 数据目录（主要用于隔离测试）
  --preview      仅显示清理计划，不请求确认
  --yes          确认执行清理（脚本/非交互环境必须）
  --confirm-deep 额外确认深度清理

受保护对象：会话、配置、凭据、数据库、技能、插件。所有删除目标必须来自内置注册表。`);
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (['help', '--help', '-h'].includes(command)) { help(); return; }
  if (command === 'scan') {
    const result = await scanAgentCaches(contextFrom(options));
    if (options.json) console.log(JSON.stringify(result, null, 2)); else printPlan(result);
    return;
  }
  if (command === 'clean') {
    const plan = await planCleanup(contextFrom(options));
    if (options.json && options.preview) { console.log(JSON.stringify(plan, null, 2)); return; }
    if (!options.json) printPlan(plan);
    if (options.preview) return;
    if (!(await confirmExecution(plan, options))) return;
    const result = await executeCleanup({ ...contextFrom(options), confirm: true, confirmDeep: options.confirmDeep === true });
    if (options.json) { console.log(JSON.stringify(result, null, 2)); return; }
    console.log(`\n清理完成：释放 ${formatBytes(result.freedBytes)}，删除 ${result.removedCount} 个路径，失败 ${result.failedCount} 个。`);
    for (const item of result.results) for (const failure of item.failed) console.error(`失败：${failure.path}｜${failure.error}`);
    if (result.failedCount > 0) process.exitCode = 2;
    return;
  }
  if (command === 'cache-dir') {
    const result = setWorkspaceCache({ dir: options.dir, enabled: !options.disable, dshHome: options.dshHome });
    console.log(options.json ? JSON.stringify(result, null, 2) : `已${result.enabled ? '设置' : '停用'} Agent 过程缓存目录：${result.dir}\n提示词文件：${result.agentsFile}`);
    return;
  }
  throw new Error(`未知命令：${command}。运行 agent-cache-cleaner help 查看用法。`);
}

main().catch((error) => { console.error(`错误：${error.message}`); process.exitCode = 1; });

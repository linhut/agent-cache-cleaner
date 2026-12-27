import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineTool } from '@deepseek-ai/dsh-tools';
import Schema from '@deepseek-ai/schemastery';
import { executeCleanup, formatBytes, planCleanup, scanAgentCaches } from '../src/index.js';
import { setWorkspaceCache } from '../src/workspace-cache.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const GUIDANCE = `本机已安装 Agent 垃圾清理大师（agent-cache-cleaner）。当用户提到 Agent 缓存、临时文件、垃圾文件、磁盘占用、清理 WorkBuddy/DSH/Claude/Codex/AtomCode/CodeBuddy 缓存时使用。先调用 scan 做只读盘点并展示分级、路径、大小和风险，再按用户选定的级别调用 clean。默认 dry-run；只有用户明确要求删除并确认范围后才允许 confirm=true。deep 级别还须用户再次确认。绝不清理会话、配置、凭据、数据库、技能或插件。`;

function registerCleanerTool(ctx) {
  ctx.tools.register(defineTool({
    name: 'agentCacheCleaner',
    description: '扫描或分级清理本机 Agent 缓存；scan 只读，clean 默认预览，confirm=true 才执行删除。',
    parameters: {
      action: { type: 'string', required: true, description: 'scan / clean / cache-dir' },
      level: { type: 'string', description: 'safe / temp / deep，clean 默认 safe' },
      target: { type: 'string', description: '指定缓存项 ID（可选）' },
      agent: { type: 'string', description: 'Agent 名称过滤，如 WorkBuddy / DSH / Claude Code' },
      days: { type: 'number', description: '日志保留天数，默认 7' },
      confirm: { type: 'boolean', description: '用户明确确认后才传 true 执行删除；默认仅预览' },
      dir: { type: 'string', description: 'cache-dir 的绝对路径' },
      enabled: { type: 'boolean', description: 'cache-dir 是否启用，默认 true' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      const context = {
        agents: args.agent ? [args.agent] : undefined,
        targetId: args.target,
        retentionDays: args.days,
      };
      if (args.action === 'scan') return scanAgentCaches(context);
      if (args.action === 'clean') {
        const level = args.level || 'safe';
        const plan = await planCleanup({ ...context, level });
        if (args.confirm !== true) return { ...plan, message: '预览完成，未删除文件。请向用户展示后请求明确确认。' };
        if (exec?.confirm && typeof exec.confirm === 'function') {
          const approved = await exec.confirm({
            title: `清理 ${level} 级 Agent 缓存`,
            message: `将永久删除 ${formatBytes(plan.totalBytes)} 缓存；会话、配置、凭据、数据库、技能与插件不受影响。`,
            severity: level === 'deep' ? 'critical' : 'warning',
          });
          if (!approved) return { success: false, cancelled: true, message: '用户取消，未删除任何文件' };
        }
        if (level === 'deep') {
          return { success: false, requiresDeepConfirmation: true, message: '深度缓存可能影响文件回滚、附件或历史结果，请用户针对具体目标再次确认后使用 CLI --confirm-deep。' };
        }
        return executeCleanup({ ...context, level, confirm: true, confirmDeep: true });
      }
      if (args.action === 'cache-dir') return setWorkspaceCache({ dir: args.dir, enabled: args.enabled });
      return { success: false, error: 'action 必须是 scan / clean / cache-dir' };
    },
  }));
}

function registerSettings(ctx) {
  ctx.inject(['settings'], (settingsCtx) => {
    try {
      const schema = Schema.object({
        retentionDays: Schema.number().min(0).default(7).description('日志与临时文件保留天数'),
        defaultLevel: Schema.union(['safe', 'temp', 'deep']).default('safe').description('默认清理级别'),
      });
      const scope = settingsCtx.settings.register('agent-cache-cleaner', schema, { applies: 'live' });
      const face = {
        getConfig: () => ({ retentionDays: 7, defaultLevel: 'safe' }),
        setConfig: (config) => scope.update(config),
      };
      const slots = settingsCtx.get('slots');
      const settingsScope = settingsCtx.get('settingsScope');
      if (slots?.inject && settingsScope?.bind) {
        const bound = settingsScope.bind({ namespace: 'agent-cache-cleaner' });
        slots.inject('settings.section', () => slots.register({
          name: 'settings.section', id: 'agent-cache-cleaner', order: 30, label: 'Agent 缓存清理',
          locale: 'settings', inject: () => ({ face, scope: bound }),
        }, 'AgentCacheCleanerSettings'));
      }
    } catch (error) { ctx.logger?.warn?.(`agent-cache-cleaner settings: ${error.message}`); }
  });
}

export const name = 'agent-cache-cleaner';
export const description = 'Agent 垃圾清理大师：多 Agent 缓存扫描、分级清理与缓存目录管理';
export const inject = ['tools'];

export function apply(ctx) {
  try { registerCleanerTool(ctx); } catch (error) { ctx.logger?.warn?.(`agent-cache-cleaner tool: ${error.message}`); }
  registerSettings(ctx);
  try {
    const sp = ctx.get('systemPrompt');
    if (sp?.section) sp.section({ name: 'plugin:agent-cache-cleaner', order: 100, text: GUIDANCE });
    const skills = ctx.get('skills');
    const file = join(root, 'SKILL.md');
    if (skills?.register && existsSync(file)) skills.register({
      name, description, content: readFileSync(file, 'utf-8'),
      resourceBase: { kind: 'directory', path: root },
      invocation: { modelInvocable: true, userInvocable: true },
    });
  } catch (error) { ctx.logger?.warn?.(`agent-cache-cleaner skill: ${error.message}`); }
}

export async function call(_ctx, args) {
  const context = { agents: args.agent ? [args.agent] : undefined, targetId: args.target, retentionDays: args.days };
  if (args.action === 'scan') return scanAgentCaches(context);
  if (args.action === 'clean') {
    if (args.confirm !== true) return planCleanup({ ...context, level: args.level || 'safe' });
    return executeCleanup({ ...context, level: args.level || 'safe', confirm: true, confirmDeep: args.confirmDeep === true });
  }
  if (args.action === 'cache-dir') return setWorkspaceCache({ dir: args.dir, enabled: args.enabled });
  return { success: false, error: 'action 必须是 scan / clean / cache-dir' };
}

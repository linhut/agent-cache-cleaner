import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeCleanup, planCleanup, scanAgentCaches } from '../src/index.js';
import { setWorkspaceCache } from '../src/workspace-cache.js';

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'agent-cache-cleaner-'));
  const wb = join(home, '.workbuddy');
  const dshHome = join(home, '.dsh');
  const now = Date.now();
  const old = new Date(now - 30 * 86400_000);
  mkdirSync(join(wb, 'cache'), { recursive: true });
  writeFileSync(join(wb, 'cache', 'cache.json'), 'cache');
  mkdirSync(join(wb, 'logs'), { recursive: true });
  writeFileSync(join(wb, 'logs', 'old.log'), 'old');
  utimesSync(join(wb, 'logs', 'old.log'), old, old);
  writeFileSync(join(wb, 'logs', 'active.log'), 'active');
  writeFileSync(join(wb, 'logs', 'diagnostic.txt'), 'keep');
  mkdirSync(join(wb, 'projects', 'demo', 'session', 'tool-results'), { recursive: true });
  writeFileSync(join(wb, 'projects', 'demo', 'session', 'tool-results', 'large.txt'), 'result');
  writeFileSync(join(wb, 'projects', 'demo', 'session.jsonl'), 'conversation');
  mkdirSync(join(dshHome, 'manager', 'plugin-cache'), { recursive: true });
  writeFileSync(join(dshHome, 'manager', 'plugin-cache', 'pkg.tgz'), 'package');
  writeFileSync(join(dshHome, 'settings.yaml'), 'settings');
  writeFileSync(join(dshHome, '.credentials.yaml'), 'credentials');
  return { home, dshHome, now, old };
}

function cleanup(fixtureData) { rmSync(fixtureData.home, { recursive: true, force: true }); }

describe('Agent 缓存扫描与分级清理', () => {
  it('扫描缓存但不修改文件，过期日志按保留期计算', async () => {
    const f = fixture();
    try {
      const report = await scanAgentCaches({ home: f.home, dshHome: f.dshHome, retentionDays: 7, now: f.now });
      assert.ok(report.totalBytes > 0);
      const logs = report.targets.find((t) => t.id === 'wb-logs');
      assert.deepEqual(logs.files, [join(f.home, '.workbuddy', 'logs', 'old.log')]);
      assert.equal(logs.size, 3);
      assert.ok(existsSync(join(f.home, '.workbuddy', 'cache', 'cache.json')));
      const paths = report.targets.flatMap((t) => [...t.files, ...t.paths]);
      assert.ok(!paths.some((p) => p.endsWith('session.jsonl')));
      assert.ok(!paths.some((p) => p.endsWith('settings.yaml')));
    } finally { cleanup(f); }
  });

  it('clean 默认只生成预览，execute 未确认时拒绝删除', async () => {
    const f = fixture();
    try {
      const plan = await planCleanup({ home: f.home, dshHome: f.dshHome, level: 'safe' });
      assert.equal(plan.mode, 'plan');
      await assert.rejects(() => executeCleanup({ home: f.home, dshHome: f.dshHome, level: 'safe' }), /confirm=true/);
      assert.ok(existsSync(join(f.home, '.workbuddy', 'cache')));
    } finally { cleanup(f); }
  });

  it('安全清理仅删除白名单缓存，配置与会话完整保留', async () => {
    const f = fixture();
    try {
      const result = await executeCleanup({ home: f.home, dshHome: f.dshHome, level: 'safe', confirm: true });
      assert.ok(result.freedBytes > 0);
      assert.equal(result.failedCount, 0);
      assert.ok(!existsSync(join(f.home, '.workbuddy', 'cache')));
      assert.ok(!existsSync(join(f.dshHome, 'manager', 'plugin-cache')));
      assert.ok(existsSync(join(f.home, '.workbuddy', 'projects', 'demo', 'session.jsonl')));
      assert.ok(existsSync(join(f.dshHome, 'settings.yaml')));
      assert.ok(existsSync(join(f.dshHome, '.credentials.yaml')));
      assert.ok(existsSync(join(f.home, '.workbuddy', 'logs', 'old.log')), 'safe 不应清理日志');
    } finally { cleanup(f); }
  });

  it('过期日志只删除旧文件，深度清理仅删除 tool-results', async () => {
    const f = fixture();
    try {
      const temp = await executeCleanup({ home: f.home, dshHome: f.dshHome, level: 'temp', retentionDays: 7, now: f.now, confirm: true });
      assert.ok(temp.freedBytes > 0);
      assert.ok(!existsSync(join(f.home, '.workbuddy', 'logs', 'old.log')));
      assert.ok(existsSync(join(f.home, '.workbuddy', 'logs', 'active.log')));
      assert.ok(existsSync(join(f.home, '.workbuddy', 'logs', 'diagnostic.txt')));
      await executeCleanup({ home: f.home, dshHome: f.dshHome, level: 'deep', targetId: 'wb-tool-results', confirm: true, confirmDeep: true });
      assert.ok(!existsSync(join(f.home, '.workbuddy', 'projects', 'demo', 'session', 'tool-results')));
      assert.ok(existsSync(join(f.home, '.workbuddy', 'projects', 'demo', 'session.jsonl')));
    } finally { cleanup(f); }
  });

  it('符号链接处理：能创建链接时不跟随，无法创建时验证扫描边界', async () => {
    const f = fixture();
    try {
      const external = join(f.home, 'external');
      mkdirSync(external);
      writeFileSync(join(external, 'important.txt'), 'important');
      let linked = false;
      try {
        symlinkSync(external, join(f.home, '.workbuddy', 'cache', 'linked'), 'junction');
        linked = true;
      } catch (error) {
        assert.match(error.code || '', /EPERM|UNKNOWN|EACCES/);
      }
      const report = await scanAgentCaches({ home: f.home, dshHome: f.dshHome, targetId: 'wb-cache' });
      const target = report.targets[0];
      assert.equal(target.paths.length, 1);
      assert.equal(target.truncated, false);
      if (linked) {
        const result = await executeCleanup({ home: f.home, dshHome: f.dshHome, level: 'safe', targetId: 'wb-cache', confirm: true });
        assert.equal(result.failedCount, 0);
      } else {
        await executeCleanup({ home: f.home, dshHome: f.dshHome, level: 'safe', targetId: 'wb-cache', confirm: true });
      }
      assert.ok(existsSync(join(external, 'important.txt')));
    } finally { cleanup(f); }
  });

  it('未知级别、未知目标、非法日志保留期被拒绝', async () => {
    const f = fixture();
    try {
      await assert.rejects(() => planCleanup({ level: 'everything' }), /未知清理级别/);
      await assert.rejects(() => executeCleanup({ level: 'safe', targetId: 'not-exist', confirm: true }), /未知/);
      await assert.rejects(() => scanAgentCaches({ retentionDays: -1 }), /保留天数/);
    } finally { cleanup(f); }
  });

  it('缓存目录提示词幂等更新，停用保留其他规则', () => {
    const f = fixture();
    try {
      const agentsFile = join(f.dshHome, 'AGENTS.md');
      writeFileSync(agentsFile, '# 自定义规则\n');
      const cacheDir = join(f.home, 'cache-root');
      const first = setWorkspaceCache({ dir: cacheDir, agentsFile, enabled: true });
      assert.equal(first.changed, true);
      const second = setWorkspaceCache({ dir: cacheDir, agentsFile, enabled: true });
      assert.equal(second.changed, false);
      setWorkspaceCache({ dir: cacheDir, agentsFile, enabled: false });
      assert.ok(!readFileSync(agentsFile, 'utf-8').includes('agent-cache-cleaner:workspace-cache'));
      assert.throws(() => setWorkspaceCache({ dir: 'relative-cache', agentsFile }), /绝对路径/);
    } finally { cleanup(f); }
  });
});

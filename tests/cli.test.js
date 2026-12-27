import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/agent-cache-cleaner.js', import.meta.url));

function run(args) { return execFileSync(process.execPath, [cli, ...args], { encoding: 'utf-8' }); }

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'agent-cache-cli-'));
  mkdirSync(join(home, '.workbuddy', 'cache'), { recursive: true });
  writeFileSync(join(home, '.workbuddy', 'cache', 'cache.json'), 'cache');
  return { home, dshHome: join(home, '.dsh') };
}

describe('CLI 端到端行为', () => {
  it('scan --json 输出结构化结果，clean --preview 不删除', () => {
    const f = fixture();
    try {
      const scan = JSON.parse(run(['scan', '--home', f.home, '--dsh-home', f.dshHome, '--json']));
      assert.ok(scan.totalBytes > 0);
      const preview = JSON.parse(run(['clean', '--home', f.home, '--dsh-home', f.dshHome, '--level', 'safe', '--preview', '--json']));
      assert.equal(preview.mode, 'plan');
      assert.ok(existsSync(join(f.home, '.workbuddy', 'cache', 'cache.json')));
    } finally { rmSync(f.home, { recursive: true, force: true }); }
  });

  it('非交互 clean 无 --yes 拒绝删除，--yes 执行后清理缓存', () => {
    const f = fixture();
    try {
      assert.throws(() => run(['clean', '--home', f.home, '--dsh-home', f.dshHome, '--level', 'safe']), /必须添加 --yes/);
      assert.ok(existsSync(join(f.home, '.workbuddy', 'cache', 'cache.json')));
      const result = JSON.parse(run(['clean', '--home', f.home, '--dsh-home', f.dshHome, '--level', 'safe', '--yes', '--json']));
      assert.equal(result.failedCount, 0);
      assert.ok(result.freedBytes > 0);
      assert.ok(!existsSync(join(f.home, '.workbuddy', 'cache')));
    } finally { rmSync(f.home, { recursive: true, force: true }); }
  });

  it('cache-dir 生成提示词，帮助可用', () => {
    const f = fixture();
    try {
      const dir = join(f.home, 'shared-cache');
      run(['cache-dir', '--dsh-home', f.dshHome, '--dir', dir]);
      assert.ok(readFileSync(join(f.dshHome, 'AGENTS.md'), 'utf-8').includes(dir));
      assert.match(run(['help']), /默认行为/);
    } finally { rmSync(f.home, { recursive: true, force: true }); }
  });
});

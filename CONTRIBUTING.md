# 贡献指南

欢迎补充 Agent 缓存目标、改进扫描性能或增强安全验证。

## 开发约定

- Node.js >= 20，ES Modules，核心 CLI 不新增运行时第三方依赖。
- 先读 `docs/SAFETY.md`，任何新路径都必须有注册表与隔离测试。
- 保持默认只读和 dry-run，禁止为了方便而绕过用户确认。
- 不提交真实用户目录扫描结果、日志、配置、凭据或隐私信息。
- 测试使用临时目录，不接触真实用户缓存。

## 验证

```bash
node --test
node --check bin/agent-cache-cleaner.js
node --check src/index.js
node --check src/filesystem.js
```

## 提交说明

建议提交信息包含变更范围与验证结果，例如：

```text
feat: add Claude Code stale log cleanup

- add retention-based target and fixture
- preserve sessions, config and SQLite files
- verified with node --test
```

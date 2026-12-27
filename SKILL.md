---
name: agent-cache-cleaner
description: Agent 垃圾清理大师。扫描 WorkBuddy、DSH、Claude Code、Codex CLI、AtomCode、CodeBuddy 的可再生缓存，按安全缓存、过期日志与临时文件、深度缓存三级展示占用并预览清理。支持设置共享 Agent 过程缓存目录。零第三方运行时依赖，克隆即用。
whenToUse: 用户需要查看或清理 AI Agent 产生的缓存、日志、临时文件、工具结果、回收站，或希望集中指定 Agent 过程缓存目录时使用。
user-invocable: true
metadata:
  author: Jose AI
  repo: https://github.com/linhut/agent-cache-cleaner
  license: MIT
  node: ">=20"
---

# Agent 垃圾清理大师

## 强制工作流

1. **先盘点**：任何清理请求都必须先运行 `agent-cache-cleaner scan --json`，或使用插件工具的 `action=scan`。向用户展示 Agent、缓存项、级别、路径、大小与风险。
2. **再预览**：使用 `clean --level safe|temp|deep --preview` 生成清理计划。默认仅预览，不删除文件。
3. **后确认**：只有用户明确指定清理范围并确认后，才允许执行。`safe/temp` 需要 `--yes`；`deep` 还需要 `--confirm-deep`。
4. **报告结果**：报告释放空间、删除路径数、失败数与失败原因；失败不得静默忽略。

## 安全红线

- 只处理 `src/registry.js` 注册表内的目标，禁止传入任意路径执行删除。
- 会话记录（包括 `projects/*.jsonl`）、配置、凭据、数据库、技能、插件严禁清理。
- 符号链接不跟随、不删除；发现路径与注册表不一致时停止该项。
- 日志默认只清理超过 7 天的 `.log` / `.jsonl` 文件，不删除整个日志目录。
- `wb-file-history`、`wb-blobs`、`atom-staged` 属于深度缓存，必须单独说明影响。
- 不允许将“缓存文件多”泛化为“整个用户目录都是垃圾”。

## CLI 用法

```bash
agent-cache-cleaner scan
agent-cache-cleaner scan --json
agent-cache-cleaner clean --level safe --preview
agent-cache-cleaner clean --level safe --yes
agent-cache-cleaner clean --level temp --days 14 --yes
agent-cache-cleaner clean --level deep --target wb-tool-results --yes --confirm-deep
agent-cache-cleaner cache-dir --dir "D:\\agent-cache"
```

没有全局安装时，在项目根目录使用 `node ./bin/agent-cache-cleaner.js <命令>`。

## DSH 工具

插件工具名：`agentCacheCleaner`。

- `action=scan`：只读盘点。
- `action=clean`：默认预览；用户明确确认后才传 `confirm=true`。
- `action=cache-dir`：设置共享过程缓存目录，`dir` 必须为绝对路径。

## 环境边界

纯对话环境不能声称已扫描或清理。应给出命令并引导用户在终端执行。CLI 扫描和清理不依赖数据库或后端服务。

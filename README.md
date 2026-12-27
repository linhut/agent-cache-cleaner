# Agent 垃圾清理大师（agent-cache-cleaner）

跨 Agent 缓存盘点、分级预览与安全清理工具。支持 WorkBuddy、DeepSeek Harness（DSH）、Claude Code、Codex CLI、AtomCode 和 CodeBuddy。

**先扫描，后预览，再确认；默认不删除任何文件。**

## 为什么做这个工具

AI Agent 长期运行会产生产品缓存、日志、临时脚本、剪贴板图片、终端快照、工具结果、插件下载包和回收站文件。它们散落于不同用户目录，普通磁盘清理工具很难区分“可重新生成的缓存”和“必须保留的会话/配置”。

本项目把这些路径整理成显式注册表，以三级风险呈现，并复用 `gongwen-skill` 的 **CLI + SKILL.md + DSH 插件** 项目形态：既可独立运行，也可被 AI Agent 调用。

## 核心能力

- **只读盘点**：按 Agent、缓存项、级别、路径、文件数和占用空间展示。
- **分级清理**：安全缓存、过期日志与临时文件、深度缓存。
- **双重确认**：`clean` 默认预览；`--yes` 才执行，深度清理额外要求 `--confirm-deep`。
- **日志保留期**：默认仅清理超过 7 天的 `.log` / `.jsonl` 文件，不直接删除整个日志目录。
- **缓存目录约束**：通过 `AGENTS.md` 标记块设置共享过程缓存目录，不覆盖其他规则。
- **可编程调用**：支持 JSON 输出与 DSH `agentCacheCleaner` 工具。

## 安装与运行

要求 Node.js 20 或更高版本；核心 CLI 无第三方运行时依赖。

```bash
git clone https://github.com/linhut/agent-cache-cleaner.git
cd agent-cache-cleaner
node ./bin/agent-cache-cleaner.js scan
```

也可以全局链接：

```bash
npm link
agent-cache-cleaner scan
# 或使用短命令 agent-clean
```

## 使用方法

### 1. 只读扫描

```bash
agent-cache-cleaner scan
agent-cache-cleaner scan --json
agent-cache-cleaner scan --agent WorkBuddy,DSH
```

### 2. 清理安全缓存

```bash
agent-cache-cleaner clean --level safe --preview
agent-cache-cleaner clean --level safe --yes
```

非交互环境使用 JSON：

```bash
agent-cache-cleaner clean --level safe --yes --json
```

### 3. 清理过期日志与临时文件

```bash
agent-cache-cleaner clean --level temp --days 14 --preview
agent-cache-cleaner clean --level temp --days 14 --yes
```

`--days` 默认是 7。临时目录按注册表清理；日志按文件修改时间筛选，不删除活跃日志和非日志文件。

### 4. 深度缓存

```bash
agent-cache-cleaner clean --level deep --preview
agent-cache-cleaner clean --level deep --target wb-tool-results --yes --confirm-deep
```

深度级别可能删除文件回滚历史、附件内容或暂存内容，必须确认具体目标，不建议全量无脑执行。

### 5. 设置共享过程缓存目录

```bash
agent-cache-cleaner cache-dir --dir "D:\\agent-cache"
agent-cache-cleaner cache-dir --dir "D:\\agent-cache" --disable
```

该操作在 `~/.dsh/AGENTS.md` 中写入独立标记块，约束 Agent 把临时脚本、下载和中间产物集中到指定位置。它**不会迁移旧缓存，也不会强制第三方软件改变内部存储路径**。

## 清理级别

| 级别 | 主要内容 | 使用建议 |
| --- | --- | --- |
| `safe` | 产品缓存、待上报遥测、插件下载/市场缓存、DSH 回收站、Claude 缓存、CodeBuddy 诊断 | 定期清理，仍应先预览 |
| `temp` | 过期日志、临时目录、剪贴板图片、Shell 快照、Claude 旧备份、Codex 日志库 | 退出对应 Agent 后清理 |
| `deep` | WorkBuddy 工具结果、文件历史、Blob 内容、AtomCode 暂存区 | 逐项确认，可能影响历史结果和回滚 |

当前注册表及每项用途见 [`src/registry.js`](src/registry.js)。

## 安全设计

1. **注册表白名单**：扫描和删除使用同一份声明，CLI 不接受任意删除路径。
2. **硬保护**：会话 JSONL、配置、凭据、数据库、技能、插件不进入删除集合。
3. **不跟随符号链接**：链接目标不被统计或递归处理。
4. **删除前复核**：再次检查路径层级、注册表归属、链接状态和真实路径。
5. **默认 dry-run**：扫描和预览永不删除；执行必须明确确认。
6. **逐项结果**：报告释放空间、成功路径和失败路径，不将失败静默算作成功。

> 删除操作不可由本工具恢复。重要数据请提前备份；`deep` 级操作尤其如此。

## DSH 插件

`dsh/index.js` 注册 `agentCacheCleaner` 工具：

- `action=scan`：只读扫描。
- `action=clean`：默认预览；用户明确确认后才传 `confirm=true`。
- `action=cache-dir`：设置共享过程缓存目录。

`SKILL.md` 强制 Agent 按“扫描 → 预览 → 确认 → 报告”执行，不允许以“垃圾清理”为由清空整个 Agent 用户目录。

## 开发与测试

```bash
node --test
node --check ./bin/agent-cache-cleaner.js
node --check ./src/index.js
node --check ./src/filesystem.js
```

测试使用系统临时目录构造缓存夹具，覆盖扫描、过期日志、三级清理、路径保护、默认预览、CLI 确认和缓存目录设置，不读取或删除真实用户缓存。

## 项目结构

```text
bin/                 CLI 入口
src/registry.js      Agent 缓存注册表
src/filesystem.js    扫描、路径保护与精确删除
src/index.js         公共 API、清理计划与执行
src/workspace-cache.js 共享过程缓存提示词
dsh/                 DSH 插件适配层
tests/               隔离测试与 CLI 端到端测试
docs/                安全与贡献文档
```

## 已知边界

- 本工具不声称识别所有 AI Agent 的所有内部缓存；新增目标必须显式审核并写入注册表。
- Windows 上正在使用的文件可能因占用无法删除，工具会报告失败而不会强制结束进程。
- Blob、文件历史与暂存区是否可重新生成取决于对应 Agent 的使用状态，因此全部放在深度级。
- 缓存目录提示词只约束遵循该提示词的 Agent，不等于操作系统级重定向。

## 许可

[MIT](LICENSE) © 2026 Jose AI

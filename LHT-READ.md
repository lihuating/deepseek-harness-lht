# DeepSeek Harness (dsh) 使用指南

本文档整理了 dsh 的文档资源、可运行示例和核心能力，供快速查阅。

## 📖 文档资源

| 类型 | 路径 | 说明 |
|---|---|---|
| **用户快速入门** | `docs/user/guide/index.md`（[中文](docs/user/guide/index.zh.md)） | Web UI 启动、配置模型、选工作区、跑任务 |
| **模型配置** | `docs/user/guide/providers.md`（[中文](docs/user/guide/providers.zh.md)） | DeepSeek/OpenAI/Anthropic/自定义 OpenAI 兼容端点 |
| **Python SDK** | `docs/user/guide/python-sdk.md`（[中文](docs/user/guide/python-sdk.zh.md)） | 用 Python 编程控制 dsh |
| **第一个插件** | `docs/user/develop/basic/index.md`（[中文](docs/user/develop/basic/index.zh.md)） | 创建插件 → 注册到 cordis.yml → 启动 |
| **添加工具** | `docs/user/develop/basic/tool.md`（[中文](docs/user/develop/basic/tool.zh.md)） | 用 `defineTool` 写自定义工具 |
| **插件配置/发布** | `docs/user/develop/basic/config.md`、`publish.md` | 插件 Config 和发布流程 |
| **事件/服务** | `docs/user/develop/framework/events.md`、`service.md` | Cordis 事件系统和服务机制 |
| **扩展 Cookbook** | `docs/cookbook/` | 工具/包/LLM 适配器/设置卡片/会话节点的参考模板 |
| **架构总览** | `docs/architecture.md`（[中文](docs/architecture.zh.md)） | 系统架构和扩展点全图 |
| **Cordis 教程** | `docs/cordis-tutorial/`（7 章，中文） | 从第一个插件 → 生命周期 → 服务 → 事件 → 配置 → 组合 |
| **可运行示例** | `examples/` | 6 个开箱示例（见下） |
| **社区** | [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions) · [Discord](https://discord.gg/Ycq5dCaS4) | 提问和交流 |

在仓库里直接看就行（`docs/user/develop/basic/index.zh.md` 等），也可以用 `pnpm run website:build` 构建 VitePress 文档站。

## 🔧 可运行示例（`examples/`）

- **headless-agent** — 非交互式 agent，接受一个任务、运行、输出结果
- **jsonrpc-agent** — 通过 Python SDK + JSON-RPC 驱动的无人值守编码 agent
- **acp-agent** — Agent Client Protocol 自动化服务器（会话/权限/取消）
- **web-cordis** — 自省 agent：能检查和修改自己的插件树（"Agent 改造自己的运行时"）
- **web-schedule** — 持久化会话级定时提醒
- **mcp-memory** — 通过 MCP 协议连接第三方记忆服务器

## 💪 dsh 核心能力

### 1. 一切皆插件

不是口号——工具、技能、模型适配器、UI 组件、沙箱策略、权限控制、计划模式、压缩策略、子代理……全都是独立插件。一个 `cordis.yml` 文件决定加载哪些插件，随时热插拔（HMR）。

### 2. 多模型/多 provider 热切换

同时配置 DeepSeek、GLM、mimo、OpenAI、Anthropic、自定义端点，运行中随时切换模型，对话历史不丢。支持 reasoning effort（思考深度）控制。

### 3. 工作区指令级联

`AGENTS.md`/`CLAUDE.md` 从用户全局 → 项目根 → 子目录逐级加载，越具体的目录优先级越高。模型每次触及新目录时**动态发现**并注入对应的指令文件。

默认候选文件（可通过 cordis.yml 的 `instructionFileCandidates` 配置）：

| 层级 | 文件 | 位置 |
|---|---|---|
| 用户全局 | `AGENTS.md` | `~/.dsh/AGENTS.md`（`$DSH_HOME`） |
| 项目级候选 | `AGENTS.md`、`CLAUDE.md` | 项目根到 cwd 的每一级目录 |
| 本地覆盖层 | `AGENTS.local.md`、`CLAUDE.local.md` | 同上，作为覆盖层加载 |

### 4. 技能系统

`SKILL.md` 文件定义技能（frontmatter + body），自动扫描多个根目录：

| 优先级 | 来源 | 路径 |
|---|---|---|
| 100 | project-dsh | `<项目根>/.dsh/skills/` |
| 200 | project-agents | `<项目根>/.agents/skills/` |
| 300 | custom | `Config.customSkillDirs` |
| 400 | user-dsh | `~/.dsh/skills/` |
| 500 | user-agents | `~/.agents/skills/` |

技能格式：目录型（`<name>/SKILL.md` + 资源文件）或扁平型（`<name>.md`）。frontmatter 必需 `name`（kebab-case）和 `description`。模型按描述自动调用，用户用 `/技能名` 手动调用。

### 5. 子代理与工作流（实例化讲解）

dsh 的子代理系统是其最强大的能力之一，允许一个 agent 将工作委派给独立的子 agent，实现分工协作。有三种核心模式：

#### 5.1 subagent — 委派任务给独立子 agent

**做什么**：把一个自包含任务交给另一个 agent 处理，子 agent 有自己的上下文（看不到父级对话），完成后只返回结果。

**模型看到的工具 schema**：

```json
{
  "name": "subagent",
  "description": "Delegate a self-contained task to a subagent...",
  "parameters": {
    "description": "A short (3-5 word) description of the delegated task",
    "prompt": "The complete, self-contained task for the subagent",
    "run_in_background": "Whether to run as a background job (default false)"
  }
}
```

**实际使用场景**（模型调用示例）：

```
# 前台委派 — 等待结果
subagent(description="审查代码安全性", prompt="分析 src/auth.ts 的安全漏洞，
检查 SQL 注入、XSS、CSRF 等常见问题，给出修复建议。")

# 后台委派 — 异步执行
subagent(description="运行测试套件", prompt="执行 pnpm run test 并分析失败用例",
         run_in_background=true)
# 后续用 job_output 收集结果，job_kill 停止
```

**支持的子 agent 提供方**（`packages/subagent/`）：

| 提供方 | 说明 | 特点 |
|---|---|---|
| `spawn` | 进程内全新子 agent | 轻量，不共享对话历史 |
| `fork` | 从父 agent 历史 fork | 共享父级上下文 |
| `codex` | 启动 OpenAI Codex 实例 | 真实的 Codex app-server |
| `claude-code` | 启动 Claude Code 实例 | 通过 Claude Agent SDK |
| `acp` | 通过 ACP 协议启动 | 进程外，标准化协议 |
| `dsh-sdk` | 通过 TypeScript SDK | 进程外 Harness 子 agent |

**相关工具**：

- `send_message` — 给后台子 agent 发后续消息
- `list_agents` — 列出所有子 agent 及其状态
- `interrupt_agent` — 中断正在运行的子 agent

**配置示例**（`cordis.yml`）：

```yaml
# 使用 spawn 提供方，默认工具名 "subagent"
- id: '@deepseek-ai/dsh-tool-subagent'
  config:
    provider: spawn
    toolName: subagent
    enableRunInBackground: true
    backgroundMode: one-shot    # one-shot | continuable
    maxDepth: 3                 # 最大嵌套深度（0=禁止委派）
```

---

#### 5.2 workflow — JS 脚本编排多子 agent 扇出

**做什么**：用一段 JavaScript 脚本编排多个子 agent 的执行流程——串行、并行、流水线——适合大规模扇出任务（审计多个文件、多角度研究、迁移等）。

**模型看到的工具 schema**：

```json
{
  "name": "workflow",
  "parameters": {
    "script": "plain-JS workflow script body",
    "meta": { "name": "audit", "description": "..." }
  }
}
```

**脚本内置钩子**：

```javascript
// ① agent(prompt, opts) — 运行单个子 agent
const result = await agent("分析 src/auth.ts 的安全性", {
  label: "安全审查",
  schema: { type: "object", properties: { issues: { type: "array" } } }  // 可选：要求结构化输出
})

// ② pipeline(items, ...stages) — 流水线（无屏障，逐项通过各阶段）
const results = await pipeline(
  ['src/auth.ts', 'src/db.ts', 'src/api.ts'],
  async (prev, file) => {                // 阶段1：审查
    return await agent(`审查 ${file} 的代码质量`)
  },
  async (prev, review) => {              // 阶段2：生成修复建议
    return await agent(`基于审查结果生成修复方案：${review}`)
  }
)

// ③ parallel(thunks) — 并行执行（有屏障，等全部完成）
const [security, performance, style] = await parallel([
  () => agent("分析安全性", { label: "安全" }),
  () => agent("分析性能", { label: "性能" }),
  () => agent("分析代码风格", { label: "风格" })
])

// ④ phase(title) / log(message) — 进度报告
phase("第一轮：收集信息")
log("已完成 3/10 个文件的分析")
```

**实际使用场景**（模型调用示例）：

```javascript
// 审计项目中所有 TypeScript 文件
workflow({
  meta: { name: "full-audit", description: "全项目代码审计" },
  script: `
    phase("收集文件")
    const files = await agent("列出 src/ 下所有 .ts 文件，返回 JSON 数组",
      { schema: { type: "array", items: { type: "string" } } })

    phase("并行审查")
    const reviews = await pipeline(
      files.slice(0, 10),  // 限制并发
      async (_, file) => {
        const review = await agent(\`审查 \${file}，找出 bug 和改进建议\`)
        return { file, review }
      }
    )

    phase("汇总")
    const summary = await agent(
      \`汇总以下审查结果并生成报告：\${JSON.stringify(reviews)}\`
    )
    return { reviews, summary }
  `
})
```

**工作流在工作区中的执行模型**：

```
父 agent（你的对话）
  ├── workflow 脚本（在 worker thread 中运行，不能访问文件系统/网络）
  │   ├── agent("任务A") → 子 agent 1（独立上下文，可读写文件）
  │   ├── agent("任务B") → 子 agent 2（独立上下文）
  │   └── agent("任务C") → 子 agent 3（独立上下文）
  └── 返回最终 JSON 结果
```

脚本本身只做编排（不能访问文件系统），实际工作由子 agent 完成。

---

#### 5.3 ralph — 迭代式 fresh-agent 循环

**做什么**：每一轮启动一个**全新**的子 agent（无对话历史），只给它一个不可变的目标 + 上一轮的交接报告。工作区文件是跨轮次的唯一"记忆"。适合需要反复迭代直到完成的任务。

**模型看到的工具 schema**：

```json
{
  "name": "ralph",
  "parameters": {
    "objective": "The immutable completion objective for every fresh Ralph round",
    "maxRounds": "Optional positive safe-integer round cap (default 256)"
  }
}
```

**执行流程**：

```
Round 1: 全新 agent → 读工作区 → 执行 → 报告 { status: continue, summary, evidence, nextSteps }
  ↓ 交接报告传给下一轮
Round 2: 全新 agent → 读工作区 → 继续 → 报告 { status: continue, ... }
  ↓
Round N: 全新 agent → 读工作区 → 完成 → 报告 { status: complete, summary, evidence }
  ↓
返回给父 agent：最终报告 + 启动的轮次数
```

**每轮报告格式**（结构化输出）：

```json
{
  "status": "continue | complete | blocked",
  "summary": "本轮完成的工作摘要",
  "evidence": ["证据1", "证据2"],
  "nextSteps": ["下一步1", "下一步2"],
  "blocker": "如果 blocked，说明阻塞原因"
}
```

**实际使用场景**（模型调用示例）：

```
# 迭代式代码重构
ralph(objective="将 src/utils/ 下所有 JavaScript 文件重构为 TypeScript，
保持所有测试通过。每轮处理一个文件，完成后验证测试。",
      maxRounds=20)

# 迭代式故障排查
ralph(objective="定位并修复 9200 基站 OssRestart 复位问题。
分析日志 → 形成假设 → 验证 → 修复，直到问题解决。",
      maxRounds=50)
```

**ralph vs subagent vs workflow 对比**：

| 特性 | subagent | workflow | ralph |
|---|---|---|---|
| 子 agent 数量 | 1 个 | 多个（脚本编排） | 多个（自动迭代） |
| 对话历史共享 | 否（独立上下文） | 否 | 否（每轮全新） |
| 跨轮次记忆 | 无 | 脚本变量 | 工作区文件 |
| 适用场景 | 单个独立任务 | 大规模并行/流水线 | 需要反复迭代的任务 |
| 编排方式 | 手动（模型决定） | JS 脚本 | 固定循环（自动） |
| 结果 | 子 agent 最终文本 | 脚本返回值 | 结构化报告 |

**源码参考**：

- `packages/subagent/` — 子代理能力家族（11 个包）
- `packages/workflow/` — 工作流能力家族（4 个包）
- `packages/subagent/tool-subagent/src/index.ts` — subagent 工具定义
- `packages/workflow/tool-workflow/src/index.ts` — workflow 工具定义
- `packages/workflow/tool-ralph/src/index.ts` — ralph 工具定义
- `docs/tool-catalog.md` — 所有工具的完整 schema 和说明

### 6. 代码模式（Code Mode）

`run_code` 工具在沙箱内执行代码（Python/TypeScript/Shell），模型可读写文件、运行命令，实现"边想边做"。

### 7. 持久会话与恢复

- 会话日志持久化（SQLite/JSONL），支持恢复、压缩、checkpoint
- 快照测试（keyless replay）——不调真实 API 也能验证模型输出

### 8. Web GUI + CLI + SDK 三入口

- **Web GUI**（`dsh web`）— 完整的对话界面、设置、模型选择、技能菜单
- **CLI headless**（`dsh --profile headless "任务"`）— 命令行一行跑完
- **Python SDK** — 编程控制，适合自动化和集成

### 9. 沙箱与权限

- 文件系统策略（workspace-write / danger-full-access）
- 工具执行审批（approval policy）
- 沙箱隔离（Landlock、macOS sandbox-exec）

### 10. ACP 协议支持

Agent Client Protocol 服务器，让外部程序（IDE、CI/CD、自动化脚本）通过标准化协议驱动 dsh 会话。

### 11. 其他亮点

- **计划模式**（`/plan`）— 结构化规划 + 用户审批
- **MCP 协议** — 连接第三方 MCP 服务器扩展能力
- **Agent 预设**（presets）— 一键切换不同的工具/技能组合
- **上下文管理** — 自动压缩、token 预算控制、指令去重/截断
- **跨平台** — Linux/macOS/Windows（Wine CI 验证）
- **MIT 开源** — 完全自由使用和扩展

## 🚀 建议的探索顺序

1. `docs/user/guide/index.zh.md` — 快速入门，跑通 Web UI
2. `examples/headless-agent` — 跑一个非交互式 agent 示例
3. `docs/user/develop/basic/tool.zh.md` — 写一个自定义工具
4. `docs/architecture.zh.md` — 理解系统全貌
5. `docs/cordis-tutorial/` 第一章 → 第七章 — 从零学会写 harness 插件

## 🔗 常用命令

```sh
pnpm install                    # 安装依赖
pnpm dsh web                    # 启动 Web UI（源码运行）
npx @deepseek-ai/dsh web        # 启动 Web UI（npm 安装）
pnpm run build                  # 构建
pnpm run test                   # 单元测试
pnpm run test:coverage          # 覆盖率门禁
pnpm run test:e2e               # 端到端测试
pnpm run typecheck              # 类型检查
pnpm run lint                   # 代码检查
pnpm run hygiene                # 发布检查
pnpm run doc-sync               # 文档同步检查
pnpm dsh --profile headless "task"  # headless 模式运行任务
```

### dsh web 后台服务（systemd 用户级托管）

`dsh web` 已由用户级 systemd 服务 `dsh-web` 托管：进程崩溃自动拉起、登录自启、`NODE_USE_ENV_PROXY=1`（公司代理）固化在服务内，不依赖 shell 环境。

```sh
systemctl --user status dsh-web      # 状态
systemctl --user restart dsh-web     # 手动重启
systemctl --user stop dsh-web        # 手动停止（不会自动拉起）
journalctl --user -u dsh-web -f      # 看日志
```

服务文件：`~/.config/systemd/user/dsh-web.service`；默认端口 `58901`；另有一个 `com.dsh.doctor.service`（doctor 常驻 supervisor，负责监控/修复事件，与 web 服务互不冲突）。

---

## 🔄 实战经验：master → lhtdev 同步与 dsh-web 恢复流程（2026-10-20 定型）

### 根因链（为什么合并 master 后 dsh-web 必然异常）

merge origin/master 到 lhtdev 只 commit 了源码还不够——运行态横跨四个层面，任何一层停留在旧版本都会出问题：

1. **源码**（merge commit 本身）；
2. **node_modules**（`pnpm install` 重建 workspace 链接，否则报 `archify-skill-filesystem ENOENT apps/cli/node_modules/...`）;
3. **构建产物**（服务虽是 tsx 源码直跑，但 client bundles 从 `lib/` 读；产物与源码不匹配会重演 2026-10-08 的崩溃循环）；
4. **profile 插件**（`~/.dsh/profiles/web/node_modules`；peer 版本门禁按 runtime 版本精确匹配，差一个 pre-release 号就 disabling）。

服务干净退出（exit 0）且日志无报错 = 被人工 stop（通常就是做合并前的操作），不是故障。

### 标准流程（按序执行）

```sh
# 0. 完成合并（冲突解决后）
git commit --no-edit                    # 结束 merge 状态

# 1. 同步 workspace 依赖
pnpm install --frozen-lockfile
# 注意：root postinstall install-lefthook.mjs 因 git 2.27<2.31 失败属预期，
# 依赖本身已装好；.git/hooks 保持为空（lefthook 装不上反而避免 git 2.27 卡死）

# 2. 全量构建（必须，覆盖 Host/Client bundles + Web）
pnpm run build:artifacts
# 若报 subagent-iflow 的 TS2353（字段不存在）→ 先做下节 API 适配再重建

# 3. subagent-iflow 重新打包（peer 用 workspace:*，pack 时自动解析为当前版本）
#    先 bump package.json 版本号（如 0.1.1-rc.4 → rc.5），强制 pnpm 干净重装
pnpm --filter @deepseek-ai/dsh-subagent-iflow pack --pack-destination ~/.dsh/tgz

# 4. 更新 profile（先备份 package.json），两处：
#    - @deepseek-ai/dsh-subagent-claude-code 升到与 runtime 同版本（内网源有对应版本）
#    - subagent-iflow 的 file: tgz 路径指向新版本号
cd ~/.dsh/profiles/web && pnpm install

# 5. 重启（在 dsh-web 会话外部执行！）
export XDG_RUNTIME_DIR=/run/user/$(id -u) && systemctl --user restart dsh-web
```

### subagent-iflow API 适配对照（随 master 版本演进，TS2353 时查这里）

| runtime 版本 | SubagentCapabilities 字段 | SubagentRun 字段 | 备注 |
|---|---|---|---|
| 0.2.1-alpha.1 | `agentOptions/outputSchema/depthLimit/toolFilter/persona` | 含 `localAgent` | 2026-08-31 加 `agentOptions: false` |
| 0.2.1-rc.2 | `agentOptions/agentPreset/outputSchema/depthLimit` | 仅 `id/result/dispose` | 删 `toolFilter`/`persona`/`localAgent`，新增 `agentPreset` |

适配点共 3 个文件 5 处：`src/index.ts`（capabilities 声明+注释）、`src/run.ts`（返回对象删 `localAgent: undefined`）、`tests/subagent-iflow.spec.ts`（两处断言）。iflow 是 out-of-process CLI，capabilities 全 false。

### 验证要点

- HTTP 探活 `curl --noproxy '*' http://127.0.0.1:58901/` 返回 **401** = 正常（token 认证拦截）；000 = 还在启动（tsx 源码模式启动约 30s），等一会再探；
- 启动日志确认无 `dsh: disabling profile plugin row`（**日志时间戳是 UTC，CST 需 -8h 切分启动段**，直接 tail 会把上次启动的旧消息混进来）；
- `@nanmicoder/dsh-agent-teams` skipping 属已知保持现状项（等上游适配 peer）；
- `[dsh-task-board] session/list failed ... reading 'signal'` 是 @linxin666 插件无 peer 连接时的轮询容错噪音，不致命；
- `pnpm --filter ... pack` 后用 `tar -xzOf <tgz> package/package.json` 校验 peer 是否已解析为目标版本。

---

## 🔄 实战案例：iflow + Claude Code 双 Agent 并行对比

### 场景描述

同一个任务同时交给本地的 iflow 和 Claude Code 两个 agent 执行，各自完成后对结果进行对比分析。

### 架构图

```
用户任务: "分析 src/auth.ts 的安全性"
        │
        ▼
┌─────────────────────────────────────────┐
│         dsh 主 agent（你的对话）          │
│                                         │
│  ┌───────────────┐  ┌────────────────┐  │
│  │ iflow 子 agent │  │ Claude 子 agent │  │
│  │ (subagent-iflow)│  │(subagent-claude)│ │
│  │               │  │                │  │
│  │ iflow -p "..." │  │ claude-code SDK│  │
│  │ → stdout      │  │ → result       │  │
│  └───────┬───────┘  └───────┬────────┘  │
│          │                  │           │
│          ▼                  ▼           │
│     结果 A              结果 B          │
│          │                  │           │
│          └────────┬─────────┘           │
│                   ▼                     │
│            对比分析 agent                │
│            → 最终报告                    │
└─────────────────────────────────────────┘
```

### 方案一：快速方案（零代码，立即可用）

直接在 dsh 对话中用工具组合实现，无需写任何插件：

```
# 步骤 1：后台启动 iflow（通过 bash 工具）
bash(command="iflow -p '分析 src/auth.ts 的安全性，列出所有安全漏洞和修复建议' 2>/dev/null",
     run_in_background=true)
→ 返回 job_id_1

# 步骤 2：后台启动 Claude Code（通过 subagent 工具）
subagent(description="Claude Code 安全分析",
         prompt="分析 src/auth.ts 的安全性，列出所有安全漏洞和修复建议",
         run_in_background=true)
→ 返回 job_id_2

# 步骤 3：收集两个结果（阻塞等待）
job_output(job_id=job_id_1, wait=true)  → iflow 结果
job_output(job_id=job_id_2, wait=true)  → Claude Code 结果

# 步骤 4：对比分析（主 agent 自行完成）
# "对比以下两个安全分析结果，找出共识点和分歧点，
#  综合两方意见给出最终安全评估：\n\n[iflow结果]\n\n[Claude结果]"
```

**优点**：零代码，立即可用
**缺点**：iflow 通过 bash 调用，不是真正的子 agent 会话（无会话日志、无恢复）

### 方案二：正式方案（注册 iflow 子代理提供方）

将 iflow 注册为 dsh 的子代理提供方，获得完整的会话管理、日志、取消等能力。

#### 步骤 1：创建 iflow 提供方插件

创建文件 `~/.dsh/plugins/subagent-iflow.ts`：

```typescript
/**
 * iflow CLI 子代理提供方 — 将 iflow CLI 封装为 dsh 子代理。
 * 通过 `iflow -p "<prompt>"` 调用 iflow，捕获 stdout 作为结果。
 */
import type { Context } from '@deepseek-ai/cordis'
import { spawn } from 'node:child_process'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {
  ResolvedSubagentStartRequest,
  SubagentCapabilities,
  SubagentProvider,
  SubagentRun,
  SubagentResult,
} from '@deepseek-ai/dsh-subagent'

export const name = 'subagent-iflow'
export const inject = ['subagents']

/** 配置 */
export interface Config {
  /** 注册到 ctx.subagents 的名称（默认 'iflow'） */
  providerName?: string
  /** iflow CLI 可执行文件路径（默认 'iflow'，从 PATH 查找） */
  iflowBin?: string
  /** 传递给 iflow 的额外参数 */
  extraArgs?: string[]
  /** 超时时间（毫秒，默认 300000 = 5 分钟） */
  timeoutMs?: number
}

class IflowProvider implements SubagentProvider {
  readonly capabilities: SubagentCapabilities = {
    outputSchema: false,  // iflow 不支持结构化输出
    depthLimit: false,
    toolFilter: false,
    persona: false,
  }
  readonly inheritsParentContext = false

  constructor(
    readonly name: string,
    private iflowBin: string,
    private extraArgs: string[],
    private timeoutMs: number,
  ) {}

  start(request: ResolvedSubagentStartRequest): Promise<SubagentRun> {
    // 从父 agent 获取工作目录
    const cwd = request.parent.session.header.cwd ?? process.cwd()
    const prompt = request.descriptor.prompt
    const sessionId = SessionId(`iflow-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)

    // 启动 iflow 子进程
    const child = spawn(this.iflowBin, ['-p', prompt, ...this.extraArgs], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
      timeout: this.timeoutMs,
    })

    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString() })
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString() })

    // 构造结果 Promise
    const resultPromise = new Promise<SubagentResult>((resolve) => {
      child.on('close', (exitCode) => {
        const content = stdout.trim() || stderr.trim() || '(iflow 无输出)'
        resolve({
          stopReason: exitCode === 0 ? 'completed' : 'error',
          content: [{ type: 'text' as const, text: content }],
          error: exitCode !== 0 ? `iflow 退出码 ${exitCode}: ${stderr}` : undefined,
        })
      })
      child.on('error', (err) => {
        resolve({
          stopReason: 'error' as const,
          content: [{ type: 'text' as const, text: `iflow 进程错误: ${err.message}` }],
          error: err.message,
        })
      })
    })

    // 返回 SubagentRun 句柄
    return Promise.resolve({
      id: sessionId,
      localAgent: undefined,
      result: resultPromise,
      dispose: async () => {
        if (!child.killed) {
          child.kill('SIGTERM')
          // 给 2 秒优雅退出，否则强制杀死
          setTimeout(() => { if (!child.killed) child.kill('SIGKILL') }, 2000)
        }
      },
    })
  }
}

export function apply(ctx: Context, config: Config): void {
  const provider = new IflowProvider(
    config.providerName ?? 'iflow',
    config.iflowBin ?? 'iflow',
    config.extraArgs ?? ['2>/dev/null'],
    config.timeoutMs ?? 300_000,
  )
  ctx.subagents.registerProvider(provider)
  ctx.logger.info(`subagent-iflow: registered provider "${provider.name}"`)
}
```

#### 步骤 2：在 cordis.yml 中注册

编辑 `~/.dsh/profiles/headless/cordis.patch.yml`（或你的 Web profile 的 cordis.yml）：

```yaml
# 注册 iflow 子代理提供方
- id: iflow-provider
  name: '/home/10186806@zte.intra/.dsh/plugins/subagent-iflow.ts'

# 确保 Claude Code 提供方已加载（如果已安装 dsh-subagent-claude-code）
# - id: '@deepseek-ai/dsh-subagent-claude-code'
#   config:
#     providerName: claude-code
#     permissionMode: dontAsk

# 注册 subagent 工具绑定到 iflow 提供方
- id: '@deepseek-ai/dsh-tool-subagent'
  config:
    provider: iflow
    toolName: subagent_iflow
    enableRunInBackground: true
    backgroundMode: one-shot

# 注册 subagent 工具绑定到 claude-code 提供方（如果已安装）
# - id: '@deepseek-ai/dsh-tool-subagent'
#   config:
#     provider: claude-code
#     toolName: subagent_claude
#     enableRunInBackground: true
#     backgroundMode: one-shot
```

#### 步骤 3：用 workflow 编排并行对比

在 dsh 对话中，模型可以调用 `workflow` 工具实现并行对比：

```javascript
workflow({
  meta: {
    name: "dual-agent-compare",
    description: "同时用 iflow 和 Claude Code 执行任务并对比结果"
  },
  script: `
    // 并行启动两个 agent
    const [iflowResult, claudeResult] = await parallel([
      () => agent(
        "分析 src/auth.ts 的安全性，列出所有安全漏洞和修复建议",
        { provider: 'iflow', label: 'iFlow 分析' }
      ),
      () => agent(
        "分析 src/auth.ts 的安全性，列出所有安全漏洞和修复建议",
        { provider: 'claude-code', label: 'Claude Code 分析' }
      )
    ])

    // 对比分析
    const comparison = await agent(
      \`对比以下两个安全分析结果：
       1. 找出两方的共识点（都发现的问题）
       2. 找出分歧点（一方发现另一方没发现的）
       3. 综合两方意见给出最终评估

       --- iFlow 结果 ---
       \${iflowResult}

       --- Claude Code 结果 ---
       \${claudeResult}\`,
      { label: '对比分析' }
    )

    return {
      iflow: iflowResult,
      claude: claudeResult,
      comparison: comparison
    }
  `
})
```

#### 步骤 4：也可以手动触发（不用 workflow）

直接在对话中让模型依次调用：

```
用户: "同时用 iflow 和 Claude Code 分析 src/auth.ts 的安全性，然后对比"

模型会自动执行:
1. subagent_iflow(description="iFlow安全分析", prompt="分析 src/auth.ts...", run_in_background=true) → job_1
2. subagent_claude(description="Claude安全分析", prompt="分析 src/auth.ts...", run_in_background=true) → job_2
3. job_output(job_id=job_1, wait=true) → iflow 结果
4. job_output(job_id=job_2, wait=true) → Claude 结果
5. 综合对比两个结果 → 最终报告
```

### 两种方案对比

| 特性 | 方案一（bash+subagent） | 方案二（注册提供方） |
|---|---|---|
| 需要写代码 | ❌ 不需要 | ✅ 需要写提供方插件 |
| 立即可用 | ✅ 是 | ❌ 需要配置 |
| iflow 会话日志 | ❌ 无（bash 子进程） | ✅ 有（子代理会话） |
| 取消/中断 | ❌ 只能 kill 进程 | ✅ dispose 优雅退出 |
| 结果持久化 | ❌ 不在会话日志中 | ✅ 记录在会话日志 |
| 扩展性 | 低（硬编码） | 高（可配置 provider/model） |
| 适用场景 | 快速验证、一次性任务 | 长期使用、需要审计追踪 |

### 相关源码

- `packages/subagent/subagent/src/types.ts` — SubagentProvider 接口定义
- `packages/subagent/subagent-spawn-in-process/src/index.ts` — 最简单的提供方参考实现
- `packages/subagent/subagent-claude-code/src/index.ts` — Claude Code 提供方（进程外 CLI 封装）
- `packages/subagent/subagent-codex/src/run.ts` — Codex 提供方（子进程生命周期管理）
- `packages/workflow/tool-workflow/src/index.ts` — workflow 工具（JS 脚本编排）
- `packages/workflow/tool-ralph/src/index.ts` — ralph 工具（迭代式 fresh-agent 循环）
- `docs/tool-catalog.md` — 所有工具的完整 schema

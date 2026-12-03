# AgentDeck

**AgentDeck** 是一个面向本地 CLI Agent 的多 Agent 本地控制台，采用“本地共享后台服务 + 瘦网页客户端（Vue 3）”的分层架构与 CQRS 读写分离设计。

## 第一期（MVP）核心能力

- **纯只读观测模式（Observer Mode）**：直接以只读方式读取 `~/.gemini/antigravity-cli/conversation_summaries.db`（Node 24 原生 `node:sqlite`）、增量监听 `brain/` 下的 `transcript.jsonl` 与 Markdown 工件，并按需调用带缓存的 `agy conversations list`。
- **三栏高密度工程控制台（Vue 3 + Pinia + Tailwind CSS v4）**：
  - 左侧栏：按规范化工作区路径分组的项目树、混合运行态呼吸灯、子代理缩进层级与 Plan / Walkthrough 标记；
  - 中间主区：结构化执行时间线、折叠思考块、工具调用与执行结果配对卡片、支持按需拉取 `transcript_full.jsonl` 完整内容；
  - 右侧抽屉：`Plan`、`Walkthrough`（支持 TOC、代码块复制、导出 `.md`/`.html`）、`Telemetry`（Token 流量进度与子代理树）与 `Permissions`（三层权限只读合并视图）。
- **单连接 SSE 实时同步**：内置 `Last-Event-ID` 环形缓冲补发与 30s 心跳保活。
- **默认本机安全边界**：默认绑定 `127.0.0.1:4097`，一期全量接口为纯只读 `GET`。

## 快速开始

```powershell
# 安装依赖
pnpm install

# 开发模式（同时启动后端 127.0.0.1:4097 与前端 Vite 5173）
pnpm dev

# 类型检查与测试
pnpm typecheck
pnpm test

# 生产构建并单端口托管启动（访问 http://127.0.0.1:4097）
pnpm build
pnpm start
```

## 目录结构

- `packages/protocol`：共享 TypeScript 领域模型、CQRS 接口（`AgentObserver` / `AgentController`）、`CanonicalEvent` 与 Zod Schema
- `packages/server`：Hono 网关、只读 SQLite / CLI / 权限采集器、插件化 Watcher 与 SSE 事件总线
- `packages/web`：Vue 3.5 + Vite + Pinia + Tailwind CSS v4 三栏控制台
- `docs/reference`：需求规划参考文档

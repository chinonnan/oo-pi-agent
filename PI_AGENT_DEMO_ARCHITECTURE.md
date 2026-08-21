# pi-agent-demo 系统架构与微前端接入说明

> 本文依据 `pi-agent-demo` 与 `oo` 两个项目的当前源码整理，更新日期为 2026-08-14。对应可视化版本：[HTML](PI_AGENT_DEMO_ARCHITECTURE.html) / [PNG](PI_AGENT_DEMO_ARCHITECTURE.png) / [JPG](PI_AGENT_DEMO_ARCHITECTURE.jpg)。

## 1. 架构结论

`pi-agent-demo` 采用“**双入口、单业务内核**”架构：

- **独立入口**：Next.js 页面，通过 `/pi-agent` 独立访问。
- **微前端入口**：Vite 构建的 qiankun parcel，由 `oo` 主应用按需加载。
- **共享 UI 内核**：两个入口共用 React `ChatPanel`、Ant Design X 消息组件和 SSE 协议。
- **服务端内核**：Next.js Route Handler 负责参数校验、RAG 检索、由深度思考开关决定模型、Pi Agent 调用、引用校验和问答追踪。
- **数据层**：PostgreSQL + pgvector 保存文档、章节、分块、向量、问答 trace 和引用关系。
- **观测层**：LangSmith 仅记录模型、Token、成本、耗时和路由等非内容数据。
- **宿主职责**：`oo` 主应用只负责 AI 助手窗口、主题、加载生命周期和会话重置信号，不持有模型密钥或问答业务逻辑。

一句话概括：

> `pi-agent-demo` 是一个以 Next.js 为服务端和独立页面载体、以 Vite 构建 qiankun 客户端、以 React/Ant Design X 为交互层、以 Pi Agent Core 为模型执行层、以 PostgreSQL/pgvector 为 RAG 数据层的 OmicsOne AI 助手；`oo` 主应用以非路由 parcel 形式按需加载并管理窗口、主题和生命周期。

## 2. 系统架构图

```mermaid
flowchart TB
    User[OmicsOne 用户]

    subgraph OO[OO 主应用：Vue 3 + Vite]
        Layout[主布局 Layout]
        Window[AI 助手窗口：吸附 / 浮动 / 全屏]
        Theme[主应用主题：useTheme / isDark]
        ExistingApps[既有路由型 qiankun 子应用]
    end

    subgraph Micro[pi-agent-demo 微前端客户端：Vite + React]
        Lifecycle[qiankun 生命周期：bootstrap / mount / update / unmount]
        Shadow[Shadow DOM 严格样式隔离]
        Provider[AntProvider：主题、CSS-in-JS、Portal]
        ChatUI[ChatPanel：多轮、深度思考开关、停止、重新生成]
        MessageUI[Bubble / Think / Sources / Markdown / Drawer]
    end

    subgraph Next[pi-agent-demo 服务端：Next.js]
        Standalone[独立页面 /pi-agent]
        ChatAPI[POST /pi-agent/api/chat]
        SSE[SSE：start / metadata / thinking / text / done / error]
        Orchestrator[OmicsOne Agent 编排层]
        Retriever[向量 + 关键词混合检索]
        ModelRouter[深度思考开：复杂模型 + thinking<br/>深度思考关：简单模型 + thinking off]
        Citation[来源构造和引用校验]
        PiAgent[Pi Agent Core]
        PiAI[Pi AI Anthropic Provider]
    end

    subgraph Data[数据与知识库]
        PG[(PostgreSQL + pgvector)]
        Docs[documents / sections]
        Chunks[chunks / chunk_embeddings]
        Traces[qa_traces / qa_citations]
        Embedding[本地多语言 Embedding]
    end

    subgraph Ingest[离线知识入库]
        Docx[OmicsOne DOCX 手册]
        Parser[Mammoth + Cheerio]
        Chunker[按章节分块]
        EmbedBatch[批量生成向量]
    end

    subgraph External[外部服务]
        Claude[Anthropic Claude]
        LangSmith[LangSmith：仅用量观测]
    end

    User --> Layout
    Layout --> Window
    Layout --> ExistingApps
    Theme --> Window
    Window -->|loadMicroApp + props| Lifecycle
    Lifecycle --> Shadow --> Provider --> ChatUI --> MessageUI
    User --> Standalone --> ChatUI
    ChatUI -->|POST JSON| ChatAPI
    ChatAPI --> SSE -->|流式事件| ChatUI
    ChatAPI --> Orchestrator
    Orchestrator --> Retriever
    Retriever --> Embedding
    Retriever --> PG
    Orchestrator --> ModelRouter --> PiAgent --> PiAI --> Claude
    Orchestrator --> Citation --> PG
    PiAgent -.模型、Token、成本、耗时.-> LangSmith
    Docx --> Parser --> Chunker --> EmbedBatch --> PG
    PG --- Docs
    PG --- Chunks
    PG --- Traces
```

## 3. 分层职责

### 3.1 `oo` 主应用：宿主和窗口管理者

`oo` 不负责 AI 问答业务，只负责：

- 只在 OmicsOne 主壳中显示 AI 助手入口。
- 管理右侧吸附、自由浮动、拖动和全屏窗口。
- 通过 `loadMicroApp()` 按需挂载微应用。
- 传递 `embedded`、`apiEndpoint`、`conversationsEndpoint`、`ownerId`、`sessionKey`、`theme`。
- 主题变化时调用 `microApp.update()`，不重置聊天会话。
- 新建会话时递增 `sessionKey`，让 React 重建 `ChatPanel`。
- 普通关闭时隐藏窗口并递增 `sessionKey`，让 React 重建 `ChatPanel`、中止流式请求，同时保留微应用实例和样式节点。
- 宿主销毁或故障恢复时调用 `unmount()`，彻底释放微应用资源。

关键代码：

- [`oo/src/layout/index.vue`](../oo/src/layout/index.vue)：只在主壳挂载 `AiAssistantWindow`，并传入 `isDark`。
- [`oo/src/layout/components/aiAssistantWindow.vue`](../oo/src/layout/components/aiAssistantWindow.vue)：窗口状态、qiankun parcel 生命周期、主题同步和会话重置。

### 3.2 Vite 微前端客户端：qiankun 适配层

Next.js 页面本身没有 qiankun 生命周期，因此项目新增独立 Vite 构建：

- 应用名固定为 `pi-agent-demo`。
- 开发端口为 `3001`。
- 生产资源基址为 `/pi-agent/micro-app/`。
- 产物输出到 `public/micro-app`，由 Next/同源 Web 服务发布。
- 开发时 `/pi-agent` 代理至本地 Next 服务 `localhost:3000`。

关键代码：

- [`vite.micro.config.ts`](vite.micro.config.ts)
- [`micro-app/index.html`](micro-app/index.html)
- [`src/micro/main.tsx`](src/micro/main.tsx)

构建关系：

```text
pnpm build
├── pnpm build:micro  -> public/micro-app/*
└── next build        -> /pi-agent 页面和 API
```

### 3.3 React UI：双入口共享

独立 Next 页面和 qiankun 微应用都渲染同一个 `ChatPanel`：

```text
Next 独立页面 ─┐
               ├── AntProvider ── ChatPanel
qiankun 微应用 ─┘
```

`ChatPanel` 负责：

- 浏览器会话内多轮消息。
- 深度思考开关与 `Think` 展示。
- SSE 流式正文和思考增量。
- 停止生成与组件卸载清理。
- 重新生成和失败重试。
- 每条回答独立的 `Sources`。
- `[S1]` 引用点击及来源详情 Drawer。
- `requestId + messageId + sequence` 防止旧流污染新回答。

关键代码：

- [`src/components/chat-panel.tsx`](src/components/chat-panel.tsx)
- [`src/components/chat-message.tsx`](src/components/chat-message.tsx)
- [`src/components/citation-link.tsx`](src/components/citation-link.tsx)
- [`src/components/source-details-drawer.tsx`](src/components/source-details-drawer.tsx)

### 3.4 Next.js API：SSE 传输边界

聊天接口为：

```text
POST /pi-agent/api/chat
```

API 层承担：

1. 使用 Zod 校验消息、UUID、历史条数和总字符数。
2. 在流开始前执行准备阶段检索，尽可能保留正确 HTTP 状态码。
3. 建立原生 `ReadableStream` 和 SSE 响应。
4. 把 Agent 回调转换成结构化 SSE 事件。
5. 将客户端断开和取消信号传递到 Pi Agent。
6. 设置 `X-Accel-Buffering: no` 和 `Cache-Control: no-transform`，减少代理缓冲。

事件协议：

```text
start
  -> metadata
  -> thinking_start?
  -> thinking_delta*
  -> thinking_end?
  -> text_delta*
  -> done | error
```

关键代码：

- [`src/app/api/chat/route.ts`](src/app/api/chat/route.ts)
- [`src/lib/shared/chat.ts`](src/lib/shared/chat.ts)

### 3.5 Agent 编排层

[`src/lib/agent/omicsone-agent.ts`](src/lib/agent/omicsone-agent.ts) 串联完整业务链路：

```text
标准化有限历史
-> 构造检索 Query
-> 混合检索知识库
-> 模型路由
-> 生成来源和 Prompt
-> 调用 Pi Agent
-> 最终引用校验
-> 保存 qa_traces / qa_citations
-> 返回 ChatResponse
```

同一份 `sources` 被用于：

- Prompt 的 `<retrieved_sources>`。
- SSE `metadata`。
- 前端来源列表和详情。
- `[S1]` 引用合法性校验。
- 最终 `done` 响应。
- 数据库 `qa_citations` 审计记录。

### 3.6 混合 RAG 检索

[`src/lib/rag/retriever.ts`](src/lib/rag/retriever.ts) 同时执行：

- **向量检索**：本地多语言 MiniLM Embedding + pgvector 余弦相似度。
- **关键词检索**：在 `section_path`、`heading`、`content` 上匹配，并对 OmicsOne 领域词加权。
- **融合排序**：RRF、向量分数、关键词分数。
- **章节多样性**：控制同一章节的候选数量，避免结果集中在单一章节。

Embedding 实现位于 [`src/lib/rag/embeddings.ts`](src/lib/rag/embeddings.ts)，默认模型为 `Xenova/paraphrase-multilingual-MiniLM-L12-v2`。

### 3.7 模型路由与 Pi Agent

模型路由位于 [`src/lib/llm/model-router.ts`](src/lib/llm/model-router.ts)。当前模型选择严格由前端传入的 `deepThinking` 开关决定，不再根据问题长度、复杂意图、检索置信度或证据跨度自动升级模型：

| 深度思考开关 | 模型 | Thinking | `maxTokens` | 路由原因 |
|---|---|---|---:|---|
| 开启 | `ANTHROPIC_MODEL`，默认 `claude-opus-4-7` | 开启，级别由 `ANTHROPIC_EFFORT` 约束 | 4096 | `user_requested_deep_thinking` |
| 关闭 | `ANTHROPIC_SIMPLE_MODEL`，默认 `claude-haiku-4-5-20251001` | 关闭 | 普通问题 2048；简单问候 1024 | `focused_high_confidence_question`、`simple_direct_question` 或 `casual_or_system_question` |

这意味着“深度思考”同时控制模型档位与 thinking：开关开启才会调用复杂模型；开关关闭时，即使问题较长、包含比较或总结意图、检索分数较低、证据跨多个章节，也仍调用简单模型。

[`src/lib/agent/omicsone-agent.ts`](src/lib/agent/omicsone-agent.ts) 负责把请求中的 `deepThinking` 传入路由器，并将选中的模型、路由原因和 thinking 状态写入 SSE metadata、数据库 trace 与 LangSmith metadata。

唯一模型调用入口为 [`src/lib/llm/anthropic.ts`](src/lib/llm/anthropic.ts)：

```text
OmicsOne Agent
-> @earendil-works/pi-agent-core Agent
-> @earendil-works/pi-ai Models
-> anthropicProvider
-> Anthropic Claude
```

Pi Agent 的订阅事件会转换为 thinking/text 回调；最终仍从完整 `AssistantMessage` 提取权威答案和 usage。

### 3.8 数据和观测

PostgreSQL 表：

- `documents`
- `sections`
- `chunks`
- `chunk_embeddings`
- `qa_traces`
- `qa_citations`

Schema 位于 [`src/lib/db/schema.sql`](src/lib/db/schema.sql)。

LangSmith 适配器位于 [`src/lib/observability/langsmith.ts`](src/lib/observability/langsmith.ts)，只上传：

- 模型和 provider。
- thinking level、max tokens、缓存配置。
- 输入、输出、缓存和总 Token。
- 成本、耗时和停止原因。
- request/message ID、路由原因等非内容 metadata。

明确不上传用户问题、系统 Prompt、历史消息、RAG 来源、回答正文和 thinking 内容。观测故障采用 best-effort，不影响聊天主链路。

## 4. 问答时序

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户
    participant UI as React ChatPanel
    participant API as Next Chat Route
    participant Agent as OmicsOne Agent
    participant Search as 混合检索器
    participant DB as PostgreSQL / pgvector
    participant Router as 模型路由器
    participant Pi as Pi Agent Core
    participant Claude as Anthropic Claude
    participant LS as LangSmith

    User->>UI: 输入问题
    UI->>UI: 追加用户消息和助手占位消息
    UI->>API: POST message + history + deepThinking
    API->>API: Zod 校验
    API-->>UI: SSE start
    API->>Agent: prepareAnswerQuestion()
    Agent->>Search: 当前问题 + 有限历史
    par 向量检索
        Search->>DB: pgvector 相似度查询
    and 关键词检索
        Search->>DB: 章节、标题、正文匹配
    end
    DB-->>Search: 候选 chunks
    Search-->>Agent: 融合、排序、去重后的 Top-K
    Agent->>Router: deepThinking + 问题 / 证据
    Router-->>Agent: 开启→复杂模型 + thinking；关闭→简单模型 + thinking off
    Agent-->>API: metadata
    API-->>UI: 来源和模型信息
    Agent->>Pi: Agent.prompt()
    Pi->>Claude: Anthropic 流式请求
    Pi-.->LS: 开始模型用量 trace
    loop 模型流式生成
        Claude-->>Pi: thinking / text delta
        Pi-->>Agent: 回调
        Agent-->>API: 流式增量
        API-->>UI: SSE 增量
    end
    Claude-->>Pi: 最终 AssistantMessage + Usage
    Pi-.->LS: Token、成本、耗时、停止原因
    Pi-->>Agent: 完整答案和 thinking summary
    Agent->>Agent: validateCitations()
    Agent->>DB: 保存 qa_traces / qa_citations
    Agent-->>API: 最终 ChatResponse
    API-->>UI: SSE done
    UI->>UI: 用校验后的最终答案覆盖临时文本
```

## 5. 微前端接入 `oo` 的方式

### 5.1 与普通路由型微应用的区别

`oo` 原有业务微应用通过 `registerMicroApps()` 注册，由 `/omics-*` 路由激活，并渲染到 `#subapp-viewport`。

AI 助手则使用 `loadMicroApp()` 手动加载：

| 项目 | 普通业务微应用 | AI 助手 |
|---|---|---|
| 加载方式 | `registerMicroApps` | `loadMicroApp` |
| 激活方式 | `activeRule` 路由 | 用户点击入口 |
| 容器 | `#subapp-viewport` | 助手窗口内部容器 |
| 路由占用 | 占用业务路由 | 不改变当前路由 |
| 并存策略 | 全局 `singular: true` | parcel `singular: false` |
| 关闭方式 | 路由离开 | 隐藏窗口并 `update(sessionKey)`；销毁时 `unmount()` |
| 页面形态 | 整页业务系统 | 全局浮层或侧栏 |

因此 AI 助手可以与当前业务子应用同时存在，切换业务路由不会卸载助手。

### 5.2 宿主下发的 props 契约

```ts
{
  embedded: true,
  apiEndpoint: '/pi-agent/api/chat',
  conversationsEndpoint: '/pi-agent/api/conversations',
  ownerId: string,
  sessionKey: number,
  theme: 'light' | 'dark'
}
```

| 参数 | 作用 |
|---|---|
| `embedded` | 隐藏 React 自带顶部栏，使用父容器尺寸布局 |
| `apiEndpoint` | 指定同源聊天 API |
| `conversationsEndpoint` | 指定同源历史会话 API；默认 `/pi-agent/api/conversations` |
| `ownerId` | 当前登录用户的稳定标识，用于隔离 PostgreSQL 中的会话；它不是认证凭证，生产环境需由服务端校验宿主身份 |
| `sessionKey` | 新建会话信号；变化时 React 重建 `ChatPanel`，历史列表仍从服务端恢复 |
| `theme` | 主应用向微应用同步浅色或深色主题 |

### 5.3 qiankun 生命周期

[`src/micro/main.tsx`](src/micro/main.tsx) 导出：

- `bootstrap()`：预留初始化。
- `mount(props)`：定位 `#pi-agent-root`、创建 React Root 并渲染。
- `update(props)`：合并新 props，更新主题或重建会话。
- `unmount()`：卸载 React Root 并清理模块级引用。

不在 qiankun 环境时会自动独立挂载，便于访问 Vite 开发入口调试。

### 5.4 微前端接入时序

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户
    participant Host as AiAssistantWindow.vue
    participant Qiankun as qiankun-cus
    participant Asset as Vite 微应用资源
    participant Life as React 生命周期
    participant Chat as ChatPanel
    participant API as Next Chat API

    User->>Host: 点击 AI 助手
    Host->>Host: 打开右侧吸附窗口
    Host->>Qiankun: loadMicroApp()
    Note over Host,Qiankun: singular=false<br/>strictStyleIsolation=true
    Qiankun->>Asset: 加载 /pi-agent/micro-app/index.html
    Asset-->>Qiankun: HTML、JS、CSS
    Qiankun->>Qiankun: 创建 JS 沙箱和 ShadowRoot
    Qiankun->>Life: bootstrap() / mount(props)
    Note over Host,Life: embedded、apiEndpoint、sessionKey、theme
    Life->>Life: 在 ShadowRoot 中定位 #pi-agent-root
    Life->>Chat: 渲染 AntProvider + ChatPanel
    Chat-->>User: 展示欢迎页
    User->>Chat: 发送问题
    Chat->>API: POST /pi-agent/api/chat
    API-->>Chat: SSE 流式回答

    alt 主应用切换主题
        Host->>Life: microApp.update(theme)
        Note over Life,Chat: sessionKey 不变，会话保留
    end

    alt 用户新建会话
        Host->>Host: sessionKey++
        Host->>Life: microApp.update(sessionKey)
        Life->>Chat: React key 变化，重建 ChatPanel
    end

    alt 吸附 / 浮动 / 全屏
        Host->>Host: 只更新 Vue 窗口布局
        Note over Host,Chat: 微应用不卸载，会话保留
    end

    alt 用户关闭助手
        Host->>Host: 隐藏窗口并 sessionKey++
        Host->>Life: update(sessionKey)
        Life->>Chat: 重建 ChatPanel
        Chat->>Chat: 中止正在进行的 SSE 请求
        Note over Host,Qiankun: 保留 parcel、ShadowRoot 和样式节点
    end

    alt 宿主销毁或故障恢复
        Host->>Life: unmount()
        Life->>Chat: 卸载 React Root
    end
```

## 6. 样式和主题隔离

AI 助手 parcel 单独启用 qiankun `strictStyleIsolation`，运行在 Shadow DOM 中；其他路由型微应用继续沿用主应用原有全局配置。

隔离包括四层：

1. **Shadow DOM**：阻止 `oo` 的全局 `*`、`body`、`div`、`button` 等规则进入助手。
2. **Ant Design CSS-in-JS**：`StyleProvider` 将动态样式注入当前 ShadowRoot。
3. **Portal**：`getPopupContainer`、`getTargetContainer` 和 Drawer `getContainer` 都指向 `#pi-agent-root`。
4. **基础继承边界**：`#pi-agent-root { all: initial; ... }` 显式重建字体、颜色、行高和背景。

主题同步链路：

```text
oo useTheme().isDark
-> AiAssistantWindow dark prop
-> theme: light | dark
-> loadMicroApp props / microApp.update()
-> #pi-agent-root[data-theme]
-> Ant Design algorithm + CSS variables
```

主题变化不修改 `sessionKey`，所以聊天内容不会丢失。

## 7. 离线知识入库

```mermaid
flowchart LR
    Manual[OmicsOne DOCX 手册]
    Mammoth[Mammoth：DOCX 转 HTML]
    Cheerio[Cheerio：标题、段落、列表、表格]
    Section[构建章节树和 sectionPath]
    Chunk[按章节切块：900 字符 / 160 重叠]
    Embed[Xenova 多语言 MiniLM：384 维]
    PG[(PostgreSQL + pgvector)]

    Manual --> Mammoth --> Cheerio --> Section --> Chunk --> Embed
    Section -->|documents / sections| PG
    Chunk -->|chunks| PG
    Embed -->|chunk_embeddings| PG
```

入口和关键实现：

- [`src/scripts/ingest-omicsone.ts`](src/scripts/ingest-omicsone.ts)
- [`src/lib/ingest/docx.ts`](src/lib/ingest/docx.ts)
- [`src/lib/rag/chunker.ts`](src/lib/rag/chunker.ts)
- [`src/lib/rag/embeddings.ts`](src/lib/rag/embeddings.ts)

## 8. 开发与生产部署拓扑

### 开发环境

```text
浏览器
├── oo Vite Dev Server：localhost:7001
│   ├── 加载微应用入口：http://localhost:3001/
│   └── /pi-agent/* 代理至 localhost:3000
├── 微应用 Vite Dev Server：localhost:3001
│   └── /pi-agent/* 代理至 localhost:3000
└── Next.js：localhost:3000
    ├── /pi-agent
    └── /pi-agent/api/chat
```

环境配置：

```text
VITE_PI_AGENT_ENTRY=http://localhost:3001/
VITE_PI_AGENT_API=/pi-agent/api/chat
```

#### 本地运行边界

当前开发方式不是把整个应用放进 Docker：

- **本机 Node.js 进程**：Next.js、Vite 微前端和 React UI。
- **Docker Desktop**：只运行 `docker-compose.yml` 中的 PostgreSQL 16 + pgvector。
- **外部服务**：Anthropic Claude 和可选的 LangSmith。

因此，知识库检索、引用和问答审计需要 PostgreSQL 正常运行；普通闲聊在数据库临时不可用时仍可返回答案，但会提示审计记录保存失败。

#### 第一次初始化

在 `pi-agent-demo` 根目录执行：

```bash
# 1. 先启动 Docker Desktop，再创建并启动 PostgreSQL 容器
docker compose up -d postgres

# 2. 安装 Node.js 依赖
pnpm install

# 3. 确认数据库健康状态为 healthy
docker compose ps

# 4. 创建 pgvector 扩展、知识库表和问答审计表
pnpm db:init

# 5. 新数据库需要知识库内容时执行；已有数据卷可跳过
pnpm ingest

# 6. 启动 Next.js 页面和 API
pnpm dev
```

Next.js 启动后访问：

```text
http://localhost:3000/pi-agent
```

#### 日常启动

数据库已经初始化并完成入库后，每次开发通常只需要：

```bash
# 确保 Docker Desktop 已运行
docker compose up -d postgres
docker compose ps
pnpm dev
```

`docker compose up -d postgres` 是幂等命令：容器已经运行时不会重复创建数据库，数据保存在 `omicsone_pgdata` Volume 中。

#### OO / qiankun 联调

联调微前端时保留 Next.js 终端，再打开第二个终端：

```bash
# 终端 1：Next 页面和 SSE API，端口 3000
pnpm dev

# 终端 2：qiankun 微前端入口，端口 3001
pnpm dev:micro
```

Vite 3001 会把 `/pi-agent/*` 代理到 Next 3000；OO 主应用在 7001 加载 `http://localhost:3001/`。

#### 停止服务

- Next.js 和 Vite：在对应终端按 `Ctrl+C`。
- PostgreSQL：执行 `docker compose stop postgres`。
- `stop` 只停止容器，不删除 `omicsone_pgdata`，下次启动仍保留 Schema、知识库和审计记录。
- 如需查看数据库状态，执行 `docker compose ps`；不要使用 `docker compose down -v`，除非明确要删除全部本地数据。

Docker Desktop 不是强制依赖。如果本机或远程已经安装 PostgreSQL 16 和 pgvector，可以不启动容器，只需把 `.env` 中的 `DATABASE_URL` 指向该数据库，然后执行 `pnpm db:init`。

### 生产环境

```text
同源 Web 服务
├── oo 主应用静态资源
├── /pi-agent/micro-app/*  微应用静态资源
└── /pi-agent/*            Next 页面和 API
```

环境配置：

```text
VITE_PI_AGENT_ENTRY=/pi-agent/micro-app/index.html
VITE_PI_AGENT_API=/pi-agent/api/chat
```

生产网关需要：

- 发布 `/pi-agent/micro-app/*` 静态资源。
- 将 `/pi-agent/api/*` 转发到 Next 服务。
- 不移除 Next 的 `/pi-agent` basePath。
- 对 SSE 禁止代理缓冲和响应转换。
- 尽量保持同源，避免额外 CORS、Cookie 和 CSP 配置。

## 9. 状态所有权

| 状态 | 所有者 |
|---|---|
| 助手打开/关闭 | `oo` Vue 宿主 |
| 吸附、浮动、全屏 | `oo` Vue 宿主 |
| 浮窗坐标 | `oo` Vue 宿主 |
| 全局主题 | `oo` `useTheme()` |
| qiankun 微应用实例 | `AiAssistantWindow.vue` |
| 当前聊天消息 | React `ChatPanel` + PostgreSQL 会话快照 |
| 历史会话列表与归属 | PostgreSQL；通过宿主 `ownerId` 隔离 |
| 当前流式请求 | React `AbortController` |
| 会话重置信号 | `oo` `sessionKey` |
| 会话持久化 | PostgreSQL `chat_conversations` / `chat_conversation_messages` |
| 问答审计 trace | PostgreSQL |
| 模型用量 trace | LangSmith |
| Anthropic 密钥 | Next 服务端环境变量 |

由此得到的交互语义：

- **窗口模式切换**：不卸载微应用，会话保留。
- **主题切换**：只调用 `update(theme)`，会话保留。
- **新建会话**：调用 `update(sessionKey++)`，重建 ChatPanel 并显示空白会话；历史列表继续从 PostgreSQL 恢复。
- **关闭助手**：隐藏窗口并调用 `update(sessionKey++)`，重建 ChatPanel、清理当前请求，但保留微应用实例、ShadowRoot 样式和已保存历史。
- **重新打开**：显示已有窗口和微应用实例；当前区为空白，左侧历史会话可重新选择恢复。
- **宿主销毁或故障恢复**：显式 `unmount()`，清理 React Root、DOM、Portal 和微应用资源。

## 10. 核心架构判断

1. Next.js 没有被直接改造成 qiankun 子应用。
2. qiankun 只加载 Vite 浏览器客户端产物，不承载服务端能力。
3. 页面、聊天 API 和微应用静态资源统一位于 `/pi-agent` 路径体系。
4. 微前端通过 HTTP/SSE 调用 Next API，而不是通过 qiankun props 传输问答数据。
5. qiankun props 仅承载宿主配置和生命周期信号。
6. AI 助手使用手动 parcel，可与原有路由型 qiankun 子应用同时运行。
7. Shadow DOM、Ant Design StyleProvider 和 Portal 定向共同形成完整样式隔离。
8. `oo` 是窗口和主题的状态源；React 是当前交互状态源；PostgreSQL 保存按 `ownerId` 隔离的历史会话；Next 是服务端业务边界。
9. 深度思考开关是模型档位的唯一选择信号：开启使用复杂模型并启用 thinking，关闭使用简单模型并关闭 thinking。

## 11. `pi-agent-demo` 目录结构与职责

### 11.1 核心目录树

以下目录树聚焦源码、运行配置和设计产物；`.next/`、`node_modules/` 等生成目录单独说明：

```text
pi-agent-demo/
├── .claude/                         # Claude Code 项目级配置
├── micro-app/                       # Vite 微前端 HTML/TSX 入口
│   ├── index.html
│   └── main.tsx
├── public/
│   └── micro-app/                   # build:micro 生成的微前端静态资源
├── src/
│   ├── app/                         # Next.js 独立页面、全局样式和 Route Handler
│   │   ├── api/chat/route.ts        # POST /pi-agent/api/chat，SSE 聊天接口
│   │   ├── api/conversations/       # 历史会话列表、详情与快照保存接口
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/                  # React 聊天 UI、消息、引用、来源和主题组件
│   ├── lib/
│   │   ├── agent/                   # 问答准备、RAG/模型编排、引用校验和 trace 保存
│   │   ├── db/                      # PostgreSQL 连接池和数据库 Schema
│   │   ├── ingest/                  # DOCX 解析与结构化
│   │   ├── llm/                     # 模型路由和 Pi Agent / Anthropic 调用入口
│   │   ├── observability/           # LangSmith 非内容用量观测
│   │   ├── rag/                     # 分块、Embedding、混合检索、来源和类型
│   │   ├── shared/                  # 前后端共享聊天协议与 TypeScript 类型
│   │   └── env.ts                   # 脚本环境变量加载
│   ├── micro/                       # qiankun 生命周期与 React 微应用挂载实现
│   └── scripts/                     # 数据库初始化、知识入库和模型连通性测试
├── PI_AGENT_DEMO_ARCHITECTURE.*     # 本设计文档及 HTML/PNG/JPG 架构图
├── docker-compose.yml               # 本地 PostgreSQL + pgvector 容器
├── next.config.ts                   # Next basePath 和服务端外部包配置
├── vite.micro.config.ts             # 微前端开发、代理、构建和发布路径
├── package.json                     # 依赖与 dev/build/ingest/check 脚本
├── pnpm-workspace.yaml              # pnpm 工作区和依赖构建策略
├── tsconfig.json                    # TypeScript 编译配置
└── .env / .env.example              # 服务端模型、数据库和观测环境变量
```

### 11.2 源码目录职责

| 目录 | 主要职责 | 代表文件 |
|---|---|---|
| `micro-app/` | Vite 的构建根目录，提供 qiankun 可加载的 HTML 入口；`main.tsx` 仅转出实际生命周期实现。 | `micro-app/index.html`、`micro-app/main.tsx` |
| `public/micro-app/` | `pnpm build:micro` 的生成产物，由 Next 或同源 Web 服务以 `/pi-agent/micro-app/*` 发布；不应手工维护业务逻辑。 | `index.html`、`assets/*` |
| `src/app/` | Next.js App Router 边界，提供独立页面、全局 CSS 和服务端 API。由于 `basePath` 为 `/pi-agent`，聊天与历史会话接口分别位于 `/pi-agent/api/chat`、`/pi-agent/api/conversations`。 | `page.tsx`、`layout.tsx`、`api/chat/route.ts`、`api/conversations/route.ts` |
| `src/components/` | 双入口共享的 React UI。负责可折叠历史栏、会话切换、消息状态、输入、深度思考开关、SSE 消费、停止/重试、Markdown、引用和来源详情。 | `chat-panel.tsx`、`conversation-sidebar.tsx`、`chat-message.tsx`、`ant-provider.tsx` |
| `src/lib/agent/` | 服务端问答编排。标准化历史、执行检索、调用模型路由、构造 Prompt/来源、流式生成、校验引用并保存问答 trace。 | `omicsone-agent.ts` |
| `src/lib/db/` | PostgreSQL/pgvector 数据访问和表结构定义，同时保存按 `ownerId` 隔离的历史会话快照。 | `pool.ts`、`conversations.ts`、`schema.sql` |
| `src/lib/ingest/` | 将 OmicsOne DOCX 手册转换为可分块的章节和内容块。 | `docx.ts` |
| `src/lib/llm/` | 模型策略与唯一生成入口。`model-router.ts` 由深度思考开关选择简单/复杂模型；`anthropic.ts` 通过 Pi Agent Core 和 Pi AI 发起流式调用。 | `model-router.ts`、`anthropic.ts` |
| `src/lib/observability/` | 封装 LangSmith 用量 trace，只记录模型、Token、成本、耗时和非内容 metadata，失败时不阻断主流程。 | `langsmith.ts` |
| `src/lib/rag/` | 知识库核心：章节分块、本地多语言 Embedding、向量与关键词混合检索、RRF 排序、来源构造和引用验证。 | `retriever.ts`、`embeddings.ts`、`citations.ts` |
| `src/lib/shared/` | 浏览器与服务端共享的请求、响应、SSE 事件、消息和来源类型，保证协议一致。 | `chat.ts` |
| `src/micro/` | qiankun `bootstrap/mount/update/unmount` 生命周期，负责在宿主容器或 ShadowRoot 中创建 React Root、同步主题、透传用户/接口配置并按 `sessionKey` 重建当前空白会话。 | `main.tsx` |
| `src/scripts/` | 仅在开发、部署准备或运维时运行的命令行入口。 | `db-init.ts`、`ingest-omicsone.ts`、`claude-smoke.ts` |

### 11.3 工具、缓存与生成目录

| 目录 | 作用 | 是否属于业务源码 |
|---|---|---|
| `.claude/` | Claude Code 的项目级设置、计划或辅助配置。 | 否，开发工具配置 |
| `.next/` | Next.js 开发和生产构建缓存、服务端及页面产物。 | 否，可重新生成 |
| `.npm-cache/` | 本地 npm/pnpm 下载缓存。 | 否，可重新生成 |
| `node_modules/` | pnpm 安装的第三方依赖。 | 否，可通过锁文件恢复 |
| `public/micro-app/` | Vite 微前端构建产物，虽然需要部署，但源代码位于 `micro-app/` 和 `src/micro/`。 | 生成产物 |

### 11.4 关键根文件职责

| 文件 | 作用 |
|---|---|
| `next.config.ts` | 设置 `basePath: '/pi-agent'`，并声明 Pi Agent、Pi AI、Transformers 和 `pg` 为服务端外部包。 |
| `vite.micro.config.ts` | 设置微前端入口、开发端口 3001、`/pi-agent` 代理、生产 base 和 `public/micro-app` 输出目录。 |
| `package.json` | 定义 Next/Vite 双构建流程以及 `dev`、`dev:micro`、`build`、`check`、`lint`、`db:init`、`ingest`、`claude:smoke` 等命令。 |
| `docker-compose.yml` | 为本地开发启动 PostgreSQL + pgvector。 |
| `.env` / `.env.example` | 配置 Anthropic 模型、API、Prompt Cache、Effort、数据库、Embedding 和 LangSmith；`.env` 只用于本地秘密，不应提交。 |
| `PI_AGENT_DEMO_ARCHITECTURE.md/html/png/jpg` | 系统设计说明及其可视化版本；HTML 是 PNG/JPG 的渲染源。 |

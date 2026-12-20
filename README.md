# 示例AI 智能客服站

一套**零第三方依赖**的 Node.js AI 客服站：用户在网页里和 AI 对话（SSE 流式），回答来自一份 `data/knowledge.md` 知识库；答不上来的问题自动记成「知识库缺口」，由真人客服在客服工作台和后台接管处理。

> 只需要 Node.js 18+，没有第三方依赖，不用 `npm install`。

## 能做什么

- **网页对话**：`web/index.html`，SSE 流式回答；支持截图上传、AI 识图、跨会话记忆、免费句数、限流
- **知识库**：`data/knowledge.md` 是 AI 唯一的事实来源（需自备），改完热更新（不用重启）
- **知识库缺口**：模型标记「答不上来」自动记录、归并、去重，可在 `web/gaps.html` 看和录入答案
- **客服工作台 + 后台**：`web/workbench.html` / `web/admin.html`，按人聚合、真人接管、Web Push、审计
- **知识库 API**：`/v1/kb/*`，给合作方用的只读接口（可选）
- **独立子包**：`packages/kb-gap-standalone/`，知识库缺口模块的单拎版

## 3 分钟跑起来

要求：Node.js 18 或更高（`node -v` 检查）。

```bash
# 1. 复制配置模板，填上你自己的 API Key（必填）
cp .env.example .env

# 2. 复制知识库模板，改成你自己的内容
# 自备：新建 data/knowledge.md，写你自己的知识库（仓库不提供）

# 3. 启动
node src/server.mjs
```

然后打开：

| 入口 | 地址 |
|---|---|
| 正式站（用户端） | http://127.0.0.1:8899/ |
| 测试台 | http://127.0.0.1:8899/lab.html |
| 客服工作台 | http://127.0.0.1:8899/workbench.html |
| 后台 | http://127.0.0.1:8788/admin.html |

后台密码在 `.env` 的 `ADMIN_PASSWORD`；不填会随机生成并打印在启动日志里。

### 你要改的东西（只改这两类）

| 改什么 | 在哪 |
|---|---|
| API Key、端口、限流、保留天数等 | `.env`（见 `.env.example` 的注释） |
| 知识库正文（自备） | `data/knowledge.md` |

想改品牌名、欢迎语、快捷按钮：`web/index.html` 顶部 `CONFIG` 配置区。

## 目录结构

```
├── README.md            本文件
├── .env.example         全部环境变量模板（带注释）
├── .gitignore
├── src/                 后端代码
│   ├── server.mjs       主服务：HTTP、SSE、后台、全部业务接口
│   ├── kb-api.mjs       知识库索引与 /v1/kb/* API
│   └── kb-gap.mjs       知识库缺口：判定、归并、存储
├── web/                 前端页面（7 个单文件页面 + PWA 资源）
├── assets/shots/        页面配图（对外 /shots/ 路径）
├── data/                你的数据（模板 + 运行时数据）
│   ├── knowledge.example.md  最小占位示例（无业务内容）
│   ├── blocklist.txt    IP 黑名单（哈希）
│   └── README.md        数据目录说明
├── docs/                文档：架构、配置、数据、部署、知识库 API
├── scripts/             部署 / 同步脚本（可选，看 docs/04-deployment.md）
├── tests/               核心自测脚本
└── packages/
    └── kb-gap-standalone/   知识库缺口独立版（可单独发布）
```

## 文档

- [docs/01-architecture.md](docs/01-architecture.md) — 系统架构、模块分工、请求怎么走
- [docs/02-configuration.md](docs/02-configuration.md) — `.env` 每个变量
- [docs/03-data-and-knowledge.md](docs/03-data-and-knowledge.md) — 数据文件、知识库怎么写
- [docs/04-deployment.md](docs/04-deployment.md) — 本机 / Linux 服务器部署
- [docs/05-knowledge-api.md](docs/05-knowledge-api.md) — `/v1/kb/*` 知识库 API
- [packages/kb-gap-standalone/README.md](packages/kb-gap-standalone/README.md) — 知识库缺口独立版

## 许可

MIT（见 [LICENSE](LICENSE)）。

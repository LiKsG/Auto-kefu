# 架构说明

## 运行形态

一个 Node.js 18+ 单进程，内部起两个 HTTP 服务：

| 服务 | 变量 | 默认 | 说明 |
|---|---|---|---|
| 用户端 | `PORT` | 8899（`.env.example`） | 静态站 `web/` + `/api/chat` + `/api/*` + `/v1/kb/*` |
| 管理端 | `ADMIN_PORT` | 8788 | 只绑 `127.0.0.1`；`/api/admin/*` 和 `web/admin.html` |

零第三方依赖，只用 Node 内置模块（`http` / `fs` / `path` / `crypto` / `zlib`）。

## 模块

| 文件 | 职责 |
|---|---|
| `src/server.mjs` | 主程序：HTTP 路由、静态文件、`/api/chat` SSE 代理、限流、记忆、后台接口 |
| `src/kb-api.mjs` | 知识库索引（中文 2-gram + BM25）、`/v1/kb/*` 对外 API、Key 鉴权与限额 |
| `src/kb-gap.mjs` | 知识库缺口：判定、归并去重、状态存储（可独立 import） |

## 页面（`web/`）

| 页面 | 用途 |
|---|---|
| `index.html` | 用户端聊天界面（顶部 `CONFIG` 是品牌名/欢迎语/快捷按钮配置区） |
| `lab.html` | 测试台（自己试问题） |
| `admin.html` | 后台（对话记录、按人聚合、缺口、审计） |
| `workbench.html` | 客服工作台（真人接管） |
| `gaps.html` | 知识库缺口列表 + 录入正确答案 |
| `kb-api.html` | 知识库 API 对接说明页 |
| `poster.html` | 海报页 |
| `sw.js` / `manifest.webmanifest` / `icons/` | PWA + Web Push |

## 一次对话怎么走

1. 浏览器打开 `index.html`，`POST /api/chat` 带上会话历史。
2. `server.mjs` 组系统提示：`RULES`（业务规则）+ 整份 `data/knowledge.md` + 当前时间（+ 跨会话记忆块）。
3. 调 DeepSeek 的 `/chat/completions` 流式接口，边收边通过 SSE 把 delta 写回浏览器。
4. 结尾用 `replace` 事件校正最终文本；同一份文本写 `data/logs/YYYY-MM-DD.jsonl`。
5. 答不上来的（模型标记 `[[KB:0]]` 或出现「没把握」）由 `kb-gap.mjs` 记为知识库缺口。

## 数据（`data/`）

运行数据全部在 `data/` 下，`data/knowledge.md` 是知识库正文（唯一答案来源，需自备）。数据文件、
目录约定和保留期见 [03-data-and-knowledge.md](03-data-and-knowledge.md)。

## 主要 HTTP 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 + 当日计数 |
| POST | `/api/chat` | 对话（SSE 流式） |
| GET | `/api/session/<sid>` | 会话恢复 |
| POST | `/api/contact` / `/api/share` / `/api/feedback` | 联系方式 / 分享 / 反馈 |
| GET | `/v1/kb/health` 等 | 知识库 API，见 05-knowledge-api.md |
| * | `/api/admin/*` | 后台管理接口（需登录：ADMIN_PASSWORD + 6 位动态码） |

## 安全

- 静态服务按扩展名白名单，防路径穿越（`.env`、`data/` 都出不去）。
- 后台只绑 127.0.0.1；`ADMIN_LOCAL_ONLY=1` 时非本机访问 403。
- API Key 只在服务端；支持 `DEEPSEEK_KEY_FILE` 文件热轮换。
- 密钥、日志、截图、会话存档一律在 `.gitignore` 里，不进 git。

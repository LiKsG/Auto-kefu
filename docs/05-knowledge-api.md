# 知识库 API（`/v1/kb/*`）

给合作方调用的只读知识库接口；不影响客服站本身。接口代码在 `src/kb-api.mjs`，页面在 `web/kb-api.html`。

鉴权：`Authorization: Bearer kb_xxx` 或 `X-API-Key: kb_xxx`。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/v1/kb/health` | 探活 / 章节数 / 知识库更新时间（免鉴权） |
| GET | `/v1/kb/sections` | 全部章节目录（可 `?q=` 过滤） |
| GET | `/v1/kb/section/<id>` | 取某一节全文 |
| POST | `/v1/kb/search` | 检索最相关段落（`query`、`top_k`、`max_chars`） |
| POST | `/v1/kb/ask` | 问答（DeepSeek 生成，带 sources） |
| GET | `/v1/kb/export` | 全量知识库（`format=md/json`、`download=1`） |
| GET | `/v1/kb/usage` | 当前 Key 今天用量 / 剩余额度 |

Key 管理：`node scripts/kb-key.mjs create --name "合作方A"`（Key 只显示一次，`data/kb-keys.json` 只存 sha256）。
默认限额：60 次/分、1000 次/天、问答 200 次/天。
错误统一 `{ok:false,error:{code,message}}`。

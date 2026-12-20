# 数据与知识库

## `data/` 里有什么

| 文件 | 说明 |
|---|---|
| `data/knowledge.md` | **知识库正文 —— AI 唯一的事实来源**（自备：仓库不提供，需自己创建） |
| `data/knowledge.example.md` | 最小占位示例（无业务内容） |
| `data/blocklist.txt` | IP 黑名单（存的是 IP 的哈希，不是明文） |

## 知识库怎么写

- **一问一节**，标题就是用户的问法（「双击没反应」「整个扩展功能是灰的」）。
- 步骤编号，一步一个动作，用「」把菜单名括起来。
- 版本对应写成**表格**，让模型只能照抄，不能推断。
- 明确的禁止项写在文末（「AI 不能回答的」一节）。
- 不确定的事实写「不知道，让用户发截图或联系客服」——**别写「一般情况」「通常」**。
- 篇幅 2 万字以内最划算（约 1.5 万 tokens，正好稳定命中前缀缓存）。

`data/knowledge.md` 改完不用重启：服务按文件 mtime 热更新。

## 运行时会自动生成（不用手工建）

以下都在 `data/`，已在 `.gitignore` 里，**不要提交**：

| 路径 | 内容 | 保留 |
|---|---|---|
| `data/logs/YYYY-MM-DD.jsonl` | 每轮对话（问、答、模式、耗时、token） | `LOG_KEEP_DAYS` |
| `data/logs/images/` | 用户截图 | `IMG_KEEP_HOURS` |
| `data/logs/contacts.jsonl` | QQ 线索 | 不随 30 天清理 |
| `data/logs/kb-gaps.jsonl` | 知识库缺口记录 | `GAP_KEEP_DAYS` |
| `data/logs/kb-gap-answers.json` | 缺口「录入正确答案」 | — |
| `data/logs/kb-api-YYYY-MM-DD.jsonl` | 知识库 API 调用记录 | — |
| `data/sessions/<sid>.json` | 会话存档 | `SESSION_KEEP_DAYS` |
| `data/sessions/_devices.json` | 设备号 → 会话号 | 长期 |
| `data/sessions/_memory.json` | 跨会话记忆 | `MEMORY_KEEP_DAYS` |
| `data/shares/*.json` | 分享记录 | `SHARE_KEEP_DAYS` |
| `data/admin-tokens.json` | 后台「记住设备」token（只存 sha256） | — |
| `data/admin-state.json` | 后台状态 | — |
| `data/push-keys.json` / `data/push-subs.json` | Web Push 密钥 / 订阅 | — |
| `data/kb-keys.json` | 知识库 API Key（只存 sha256） | — |
| `data/kb-gap-state.json` | 知识库缺口状态 | — |

## 备份 / 清理

- 日志按天追加；启动时按上表的保留期自动清理。
- 清理测试数据用后台的 `purge` 流程：先整份备份 → 过滤 → 原子替换 → 复核计数。
- 数据目录可以整体搬走备份；`.env` 单独保管。

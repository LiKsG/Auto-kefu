# data/ — 你的数据

| 文件 | 说明 |
|---|---|
| `knowledge.md` | 知识库正文，AI 唯一的事实来源。**知识库需自备**：自己新建 `knowledge.md` 并写你自己的内容。 |
| `knowledge.example.md` | 最小占位示例（无业务内容）。 |
| `blocklist.txt` | IP 黑名单（IP 的哈希，一行一个；改完重启服务生效）。 |

运行时生成的数据（`logs/`、`sessions/`、`shares/`、`*.json` 等）都在这个目录下，已在 `.gitignore` 里，**不要提交**。
完整清单见 [../docs/03-data-and-knowledge.md](../docs/03-data-and-knowledge.md)。

# scripts/ — 部署 / 同步脚本（可选）

这些是从运维环境带来的 PowerShell 脚本，**用之前要先改 `$Root` 相关的路径和 `.env` 里的 `VPS_*` 变量**。
本地跑 `node src/server.mjs` 不需要它们。

| 脚本 | 作用 |
|---|---|
| `deploy-service.ps1` | 把 `src/server.mjs` + `src/kb-api.mjs` + `src/kb-gap.mjs` 发到服务器、语法检查、备份、重启、健康检查 |
| `sync-pages.ps1` | 同步 `web/` 页面到服务器 |
| `sync-shots.ps1` | 同步 `assets/shots/` 配图到服务器 |
| `sync-kb-api.ps1` | 同步 `src/kb-api.mjs` + `data/kb-keys.json` + `web/kb-api.html` |
| `upload-kb.ps1` | 上传 `data/knowledge.md` 并确认热更新生效 |
| `vps-ssh.ps1` / `vps-bootstrap.ps1` / `vps-setup.sh` | SSH 与服务器初始化辅助 |
| `kb-key.mjs` | 知识库 API Key 管理 CLI（`node scripts/kb-key.mjs --help`） |
| `totp.ps1` | 计算后台 6 位动态码（需 `ADMIN_TOTP_SECRET`） |
| `keepalive.mjs` / `kefu-keepalive.ps1` | 进程守护辅助 |

脚本里的 SSH 私钥约定放 `data/ssh/kefu_vps` 与 `data/ssh/known_hosts`（**不要提交**）。路径按本仓库结构已改。

# 部署

## 本机运行（开发）

```bash
node -v            # 要 18+
cp .env.example .env
# 编辑 .env：填 DEEPSEEK_API_KEY（必填）
# 自备：新建 data/knowledge.md，写你自己的知识库（仓库不提供）
node src/server.mjs
```

访问：用户端 `http://127.0.0.1:8899/`，测试台 `/lab.html`，工作台 `/workbench.html`，后台 `http://127.0.0.1:8788/admin.html`。

## Linux 服务器（systemd + Caddy）

1. 把整个仓库放到 `/opt/exampleai-kefu`（路径可自定，改下面的 unit 即可）。
2. 写 `/etc/systemd/system/exampleai-kefu.service`：

```ini
[Unit]
Description=exampleai-kefu
After=network.target

[Service]
WorkingDirectory=/opt/exampleai-kefu
ExecStart=/usr/bin/node src/server.mjs
Restart=always
RestartSec=2
EnvironmentFile=/opt/exampleai-kefu/.env

[Install]
WantedBy=multi-user.target
```

3. Caddy 反代（SSE 一定要关缓冲，否则回答会「一次性蹦出来」）：

```caddyfile
kefu.example.com {
    reverse_proxy 127.0.0.1:8899 {
        flush_interval -1
    }
}
```

4. `systemctl daemon-reload && systemctl enable --now exampleai-kefu`；`curl http://127.0.0.1:8899/api/health` 看 200。

## 必须注意

- `.env`、`data/knowledge.md`、`data/logs*`、`data/sessions*` 都不要进 git（`.gitignore` 已挡）。
- 后台端口 8788 只绑 `127.0.0.1`，不要把它暴露到公网。
- 公网前要 HTTPS（Caddy 自动签发）；`ADMIN_LOCAL_ONLY=1` 时后台仅本机。
- 改知识库不用重启；改 `src/` 代码后重启服务。
- HTTP 反代需保留 SSE（不要 buffer）——见上面的 `flush_interval -1`。

## 可选：部署脚本

`scripts/` 里是从原运维环境带来的 PowerShell 脚本（deploy-service.ps1 / sync-pages.ps1 / sync-shots.ps1 / sync-kb-api.ps1 / upload-kb.ps1）。它们读 `.env` 的 `VPS_HOST` / `VPS_USER` / `VPS_SSH_PORT`，要求本机有 SSH 私钥（`data/ssh/kefu_vps`）和 known_hosts。**换到你的机器要先改这些路径和变量**。

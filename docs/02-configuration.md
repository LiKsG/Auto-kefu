# 配置说明

所有配置放仓库根目录的 `.env`（从 `.env.example` 复制）。变量按用途分组：

## 必填

| 变量 | 说明 |
|---|---|
| `DEEPSEEK_API_KEY` | DeepSeek API Key。只放服务端，不要写进页面代码 |
| `DEEPSEEK_KEY_FILE` | 可选：把 key 单独放一个文件（优先于 `.env`，支持热轮换） |

## 模型

| 变量 | 默认 | 说明 |
|---|---|---|
| `DS_MODEL` | `deepseek-flash` | 模型名 |
| `DS_BASE_URL` | `https://api.deepseek.com` | 接口地址（第三方中转才改） |

## 端口

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | 8899（见 `.env.example`） | 用户端端口 |
| `ADMIN_PORT` | 8788 | 后台端口（只绑 127.0.0.1） |
| `BIND_HOST` | `0.0.0.0` | 用户端监听地址 |

## 访问控制与限额

| 变量 | 默认 | 说明 |
|---|---|---|
| `ADMIN_PASSWORD` | 空 → 启动时随机生成并打印 | 后台登录密码 |
| `ADMIN_TOTP_SECRET` | 空 | 6 位动态码密钥（可选） |
| `ADMIN_LOCAL_ONLY` | 1 | 1=后台只许 127.0.0.1 访问；0=放开 |
| `RATE_PER_MIN` | 12 | 单 IP 每分钟最多几条 |
| `MAX_CHATS_PER_DAY` | 500 | 全站每天最多多少条 |
| `FREE_TURNS` | 3 | 没留 QQ 的访客每天最多问几句（0 不限） |
| `MAX_QQ_SUBMITS_PER_DAY` | 5 | 同设备每天最多提交几次 QQ |
| `MAX_DEVS_PER_IP_DAY` | 8 | 同 IP 每天最多几台新设备 |
| `AGENT_NAME` | 真人客服 | 真人接管时显示的客服名 |

## 数据保留

| 变量 | 默认 | 说明 |
|---|---|---|
| `LOG_KEEP_DAYS` | 30 | 对话日志保留天数 |
| `SESSION_KEEP_DAYS` | 30 | 会话存档保留天数 |
| `SHARE_KEEP_DAYS` | 30 | 分享记录保留天数 |
| `IMG_KEEP_HOURS` | 48 | 截图保留小时数 |
| `IMG_DESC_PER_DAY` | 200 | 识图每天最多调几次模型（0 关） |
| `GAP_KEEP_DAYS` | 120 | 知识库缺口保留天数 |
| `MEMORY_KEEP_DAYS` | 90 | 跨会话记忆 90 天未更新即删 |
| `MEMORY_TURNS_MAX` | 8 | 每人最多记最近几轮 |
| `MEMORY_USERS_MAX` | 2000 | 记忆最多留多少人 |
| `TAKEOVER_IDLE_MIN` | 15 | 真人接管空闲超时（分钟） |

## 部署脚本用（可选）

| 变量 | 说明 |
|---|---|
| `VPS_HOST` / `VPS_USER` / `VPS_SSH_PORT` | 远程服务器地址、用户、SSH 端口（`scripts/*.ps1` 用） |

`.env.example` 里每一项都有注释；改完重启 `node src/server.mjs` 生效（知识库是热更新，不用重启）。

# 发布清单（私有 zip · MIT）

本包按**私有 zip** 分发，不走 npm 公开源。当前版本 `0.1.1`。

## 0. 当前状态

- [x] 许可证：**MIT**，见 `LICENSE`
- [x] 版权方：`kb-gap-kit contributors`（要换成公司/个人名，改 `LICENSE` 第一行，并同步 `package.json` 的 `author` 如果需要）
- [x] 包名：`kb-gap-kit`
- [x] 代码里没有品牌、真实域名、口令、TOTP、Push 密钥、服务器 IP、内部人名
- [x] `examples/` 全部是合成数据

## 1. 凭据

- [ ] 不要提交 `.env`、`data/`、`*.zip`
- [ ] `ADMIN_TOKEN`、`INGEST_TOKEN` 用新生成的随机串，不要复用任何旧系统的口令
- [ ] 确认代码/文档里没有真实域名、服务器 IP、后台密码、TOTP 密钥、API Key
- [ ] 如果从旧系统拷过 `push-keys.json`、`admin-tokens.json`、`kb-keys.json`、`logs/`，全部删掉

## 2. 数据

- [ ] `examples/` 只用合成数据；真实客户问题不要进包
- [ ] 要附带真实数据的脱敏版，先跑：
  `node sanitize.mjs --in raw.jsonl --out clean.jsonl --hash-sid`
- [ ] 人工抽查 `clean.jsonl`：姓名、方言、订单号、截图引用、上下文暗示
- [ ] 确认 `data/` 不在 zip 里；历史提交里也没有真实数据（新建仓库最省事）

## 3. 代码与安全

- [ ] `node test/kb-gap.test.mjs` 全绿（当前 29/29）
- [ ] `node test/sanitize.test.mjs` 全绿（当前 38/38）
- [ ] `node scripts/check-no-secrets.mjs` 为 0 命中
- [ ] 审查 `server.mjs`：没有把 q/a 写进日志；cookie 是 HttpOnly；POST 要 JSON；登录/上报有限流
- [ ] 审查 `sanitize.mjs`：正则没有灾难性回溯；替换是全局的

## 4. 打 zip

```powershell
# 目录里不该有这些东西
Get-ChildItem -Force   # 确认没有 data/、.env、node_modules/

# 打成 zip（示例）
Compress-Archive -Path . -DestinationPath ..\kb-gap-kit-0.1.1.zip -Force

# 校验值，交付时一起给
Get-FileHash ..\kb-gap-kit-0.1.1.zip -Algorithm SHA256
```

解压到干净目录，跑一遍：

```bash
node test/kb-gap.test.mjs
node test/sanitize.test.mjs
node server.mjs
# 打开 http://127.0.0.1:8790，用 .env 里的 ADMIN_TOKEN 登录
```

## 5. 交付

- [ ] 只把 zip 发给指定的人/渠道；不要放公开下载
- [ ] 附 SHA256 和版本号
- [ ] 附一句使用说明：解压 → `cp .env.example .env` → 填两个令牌 → `node server.mjs`
- [ ] 收件方如果要接机器人：给 `POST /api/gaps/report` 和 `INGEST_TOKEN` 的示例

## 6. 已知边界（写进交付说明）

- 规则脱敏是尽力而为，不保证匿名化；真实数据发布前必须人工复核
- 独立服务没有多租户、没有 SSO、没有 Web Push；通知走 webhook
- 默认 JSONL 单写；多实例部署要先换成 SQLite/Postgres 或单写网关
- 服务默认只绑 `127.0.0.1`；对外用反向代理 + HTTPS

## 这次从原系统里刻意拿掉的东西

- 品牌名、产品名、域名、服务器 IP、后台密码、TOTP 密钥、Push 密钥
- 真实客户问题/QQ/会话 ID/截图路径
- 知识库原文、报价、客服人名、业务口径
- 原系统的后台登录（密码 + 动态码）和工作台跳转

只保留通用逻辑：判定、脱敏、归并、状态、保留期、最小后台页。

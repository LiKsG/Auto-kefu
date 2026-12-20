# kb-gap-kit

把「AI 答不上来的问题」自动记下来、脱敏、归并，交给人工处理。零依赖，Node 18+。

它来自一套真实客服系统的知识库缺口功能，抽出来后去掉了所有品牌、域名、口令和业务数据，只保留通用逻辑：

- **判定**：模型标记「知识库没写」或回答里出现「没把握 / 不确定 / 库里没写」→ 记一条
- **脱敏**：QQ、手机号、邮箱、链接、密钥、IP、证件号、卡号、地址、人名（可配）
- **归并**：同一个问题按去标点后的哈希归并，重复问只加次数
- **状态**：已处理 / 已忽略；处理后又出现会自动重新打开
- **保留期**：默认 120 天，启动时自动裁剪
- **接入**：库、HTTP 服务、命令行三种用法

---

## 目录

```
kb-gap-kit/
├── kb-gap.mjs            # 核心：判定 + 存储 + 归并（可单独 import）
├── sanitize.mjs          # 脱敏：模块 + CLI
├── server.mjs            # 独立 HTTP 服务（零依赖）
├── public/index.html     # 通用后台页（令牌登录）
├── examples/             # 合成示例数据（无真实客户信息）
├── test/                 # 离线测试
├── scripts/check-no-secrets.mjs
├── .env.example
├── README.md
└── PUBLISH.md
```

---

## 快速开始

### 1. 独立服务

```bash
cp .env.example .env
# 改 .env 里的 ADMIN_TOKEN / INGEST_TOKEN
node server.mjs
```

打开 `http://127.0.0.1:8790`，用 `ADMIN_TOKEN` 登录。

机器人上报（任何语言都可以）：

```bash
curl -X POST http://127.0.0.1:8790/api/gaps/report \
  -H "Authorization: Bearer $INGEST_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"q":"能开发票吗？","a":"这个我没有把握。","forced":false,"turn":1,"source":"web"}'
```

返回：

```json
{"ok":true,"gap":true,"gkey":"7b67894126b4"}
```

`forced: true` 表示模型自己标了「知识库没写」；没标也可以，服务会按回答里的「没把握」等措辞兜底。

上报带 `eventId`（或 `sid` + `turn`）时，10 分钟内重复提交会直接返回 `{"duplicate":true}`，不会重复计数——调用方超时重试是安全的。

### 2. 当库用

把 zip 解压到项目里（或只拷 `kb-gap.mjs` / `sanitize.mjs`），按相对路径 import：

```js
import { createGapTracker } from './kb-gap.mjs';
import { createSanitizer } from './sanitize.mjs';

const scrub = createSanitizer({ maskBareNumbers: true });
const gaps = createGapTracker({
  dataFile: 'data/gaps.jsonl',
  stateFile: 'data/state.json',
  notify: (ev) => console.log('new gap', ev.gkey),
});

const clean = scrub.event({ q: question, a: answer, sid, turn });
const g = gaps.check(clean.q, clean.a, forced);
if (g) gaps.record({ ...clean, gap: g, source: 'web' });
```

### 3. 当命令行脱敏

```bash
# 把旧系统的 logs/kb-gaps.jsonl 导成一份可发布的干净数据
node sanitize.mjs --in raw.jsonl --out clean.jsonl --hash-sid

# 看看效果（不落盘）
node sanitize.mjs --in examples/gaps.dirty.sample.jsonl --out /tmp/clean.jsonl
```

`--hash-sid` 保留稳定假名；默认直接丢掉 `sid`。`--keep-urls` 保留链接；`--no-mask-numbers` 只按上下文脱敏；`--names 张三,李四` 额外抹人名。

---

## 配置（环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `8790` | 监听端口 |
| `HOST` | `127.0.0.1` | 监听地址；对外部署建议放在反向代理后面 |
| `ADMIN_TOKEN` | 自动生成 | 后台登录令牌；不填会打印在控制台，重启失效 |
| `INGEST_TOKEN` | 空 | 机器人上报令牌；为空时只有后台会话能上报 |
| `DATA_DIR` | `./data` | 数据目录 |
| `DATA_FILE` | `DATA_DIR/gaps.jsonl` | 缺口事件（JSONL） |
| `STATE_FILE` | `DATA_DIR/state.json` | 已处理/已忽略状态 |
| `KEEP_DAYS` | `120` | 保留天数，最少 7 |
| `SANITIZE_STRICT` | `1` | `1` 连 5–12 位裸数字也抹；`0` 只按上下文 |
| `SANITIZE_NAMES` | 空 | 逗号分隔的额外人名 |
| `TRUST_PROXY` | `0` | 在反向代理后用 `X-Forwarded-For` 取 IP |
| `COOKIE_SECURE` | `0` | HTTPS 下设 `1` |
| `WEBHOOK_URL` | 空 | 新缺口 POST 到 webhook（只发脱敏后的事件；仅公网 https，不跟随重定向） |
| `WEBHOOK_DEDUPE_MIN` | `30` | 同一问题多少分钟内只推一次；`0` = 每次都推 |

---

## HTTP 接口

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| `GET` | `/api/health` | 无 | 健康检查与未处理数量 |
| `POST` | `/api/login` | 令牌 | `{ "token": "ADMIN_TOKEN" }`，成功写 HttpOnly cookie |
| `POST` | `/api/logout` | 无 | 清会话 |
| `GET` | `/api/session` | 无 | `{ admin: true/false }` |
| `GET` | `/api/gaps?status=open&days=90` | 后台 | 列表；`status=open/resolved/ignored/all` |
| `POST` | `/api/gaps/state` | 后台 | `{ gkey, status, note }` |
| `POST` | `/api/gaps/report` | 上报令牌或后台 | 机器人上报；入库前脱敏 |
| `POST` | `/api/gaps/check` | 后台 | 只判定不记录，调规则用 |

所有 `POST` 都要求 `Content-Type: application/json`。没有 CORS 头，跨站页面不能直接调。

---

## 脱敏规则

默认替换为：

| 类型 | 示例 | 结果 |
|---|---|---|
| 密钥 / Token | `sk-…`、`kb_…`、`AKIA…`、`ghp_…`、JWT | `[密钥]` / `[令牌]` |
| 邮箱 | `a@example.com` | `[邮箱]` |
| 链接 | `https://…` | `[链接]` |
| IPv4 / IPv6 | `192.168.1.10` | `[IP]` |
| 手机号 | `138****8000` | `[手机号]` |
| 证件号 | 18 位身份证 | `[证件号]` |
| 卡号 | 16–19 位数字 | `[卡号]` |
| QQ | `QQ：12345678` | `QQ：[QQ]` |
| 微信 | `微信：demo_user` | `微信：[微信]` |
| 地址 | `地址：…` | `地址：[地址]` |
| 裸数字 | `12345678` | `[号码]`（`SANITIZE_STRICT=0` 可关） |

**边界（务必看）**：

- 这是**尽力而为**的规则脱敏，不是匿名化保证。姓名、方言、订单上下文、截图里的信息都可能绕过。
- 默认会把 5–12 位裸数字也抹掉，价格 `111`、版本 `27.2`、日期 `2026-12-04` 不受影响；但产品编号可能被误伤。
- 导出真实数据前请人工抽查；要发布示例数据，优先用合成数据。
- 人名只能靠 `SANITIZE_NAMES` / `extraPatterns` 补充，中文姓名无法可靠自动识别。

---

## 安全建议

- 对外部署时：`HOST=127.0.0.1` + Caddy/Nginx 终止 HTTPS，`TRUST_PROXY=1`、`COOKIE_SECURE=1`。
- `WEBHOOK_URL` 只接受公网 https：不跟随重定向，环回/内网/链路本地地址会被拒绝；发送失败会记到 `data/notify-failed.jsonl`（不会重试，别把 webhook 当可靠队列）。
- `ADMIN_TOKEN`、`INGEST_TOKEN` 用 32 位以上随机串；不要提交 `.env`。
- 上报接口按 IP 限流（120 次/分），登录 5 次/分；不是公网开放接口，别直接裸奔。
- 数据目录默认 `0600` 文件；`data/` 已在 `.gitignore`。
- 缺口里仍是客户原话（已脱敏），按内部数据处理；保留期别设太长。

---

## 测试

以下命令在解压后的源码目录里执行。

```bash
node test/kb-gap.test.mjs
node test/sanitize.test.mjs
node scripts/check-no-secrets.mjs
```

服务联调（先起服务，再跑）：

```bash
node server.mjs
node test/server.test.mjs --base=http://127.0.0.1:8790 --admin-token=... --ingest-token=...
```

`check-no-secrets.mjs` 会扫品牌、真实域名、口令、真实密钥、服务器 IP、内部人名等模式；发布前必须为 0 命中。

---

## 发布

见 [PUBLISH.md](PUBLISH.md)。许可证是 **MIT**（`LICENSE` 已附）；本包按**私有 zip** 分发，不走 npm 公开源。

打包：把整个目录压成 zip，不要带 `data/`、`.env`、`node_modules/`。发布前跑一遍 `node scripts/check-no-secrets.mjs`，确认 0 命中。

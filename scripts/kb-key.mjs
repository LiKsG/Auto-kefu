#!/usr/bin/env node
// tools/kb-key.mjs — 知识库对外 API 的 Key 管理（零依赖）
//
// 用法：
//   node tools/kb-key.mjs create --name "友商A" [--per-min 60] [--per-day 1000] [--ask-per-day 200] [--note "谁在用"]
//   node tools/kb-key.mjs list
//   node tools/kb-key.mjs disable <id或名字>     # 停用，立刻生效（不用重启）
//   node tools/kb-key.mjs enable  <id或名字>
//   node tools/kb-key.mjs delete  <id或名字>
//   node tools/kb-key.mjs rotate  <id或名字>     # 换发一个新 Key，旧 Key 立刻失效
//   node tools/kb-key.mjs limit   <id或名字> --per-min 60 --per-day 1000 --ask-per-day 200   # 改额度
//   node tools/kb-key.mjs stats [--days 7]       # 从 logs/kb-api-*.jsonl 统计调用量
//
// 说明：
//   - kb-keys.json 只存 sha256，不存明文；明文只在 create/rotate 时打印一次，丢了就 rotate。
//   - 本文件改完（发 Key / 停用）服务器上的那份也要同步：tools\sync-kb-api.ps1
//   - 限额是每个 Key 独立的：每分钟次数 / 每天次数 / 每天问答次数（0 = 不限）

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const KEYS_FILE = path.join(ROOT, 'data', 'kb-keys.json');
const LOG_DIR = path.join(ROOT, 'data', 'logs');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function readFileSafe() {
  try {
    const raw = JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8'));
    if (!Array.isArray(raw.keys)) raw.keys = [];
    return raw;
  } catch {
    return { version: 1, keys: [] };
  }
}

function writeFileSafe(data) {
  const tmp = KEYS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, KEYS_FILE);
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { out[key] = next; i++; }
      else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  const t = new Date(d.getTime() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}

function findKey(data, needle) {
  const q = String(needle || '').trim();
  if (!q) return null;
  return data.keys.find((k) => k.id === q)
    || data.keys.find((k) => k.name === q)
    || data.keys.find((k) => k.prefix === q)
    || data.keys.find((k) => k.name.includes(q))
    || null;
}

function newKey() {
  return 'kb_' + crypto.randomBytes(18).toString('base64url');
}

function showExample(key, base = 'https://kefu.example.com') {
  console.log('');
  console.log('  示例（检索）：');
  console.log(`  curl -s ${base}/v1/kb/search -H "Authorization: Bearer ${key}" -H "Content-Type: application/json" -d '{"query":"云端版多少钱","top_k":3}'`);
  console.log('');
  console.log('  示例（问答）：');
  console.log(`  curl -s ${base}/v1/kb/ask -H "Authorization: Bearer ${key}" -H "Content-Type: application/json" -d '{"question":"云端版多少钱？"}'`);
  console.log('');
  console.log(`  对接文档：${base}/kb-api.html`);
}

function cmdCreate(args) {
  const name = String(args.name || '').trim();
  if (!name) { console.error('ERROR: 缺 --name（给谁用，例如 --name "友商A"）'); process.exit(2); }
  const data = readFileSafe();
  const key = newKey();
  const rec = {
    id: crypto.randomBytes(4).toString('hex'),
    name,
    hash: sha256(key),
    prefix: key.slice(0, 10) + '…',
    enabled: true,
    perMin: Number(args.perMin || 60),
    perDay: Number(args.perDay || 1000),
    askPerDay: Number(args.askPerDay || 200),
    scopes: ['search', 'ask', 'sections', 'export'],
    note: String(args.note || ''),
    createdAt: new Date().toISOString(),
  };
  data.keys.push(rec);
  writeFileSafe(data);
  console.log('');
  console.log('  已发一个新 Key（只显示这一次，记下来给友商）：');
  console.log('');
  console.log('  ┌────────────────────────────────────────────────────────────');
  console.log(`  │  ${key}`);
  console.log('  └────────────────────────────────────────────────────────────');
  console.log('');
  console.log(`  名字：${name}`);
  console.log(`  编号：${rec.id}    限额：${rec.perMin} 次/分 · ${rec.perDay} 次/天 · 问答 ${rec.askPerDay} 次/天`);
  showExample(key);
  console.log('');
  console.log('  下一步：跑 tools\\sync-kb-api.ps1 把它推到服务器，友商那边立刻能用。');
}

function cmdList() {
  const data = readFileSafe();
  if (!data.keys.length) { console.log('还没有任何 Key。用 create --name "友商A" 发一个。'); return; }
  console.log('');
  console.log('  编号      名字                 状态    限额                        前缀            创建时间');
  console.log('  ' + '-'.repeat(100));
  for (const k of data.keys) {
    const limits = `${k.perMin}/分 · ${k.perDay}/天 · 问答${k.askPerDay}/天`;
    console.log(`  ${String(k.id).padEnd(9)} ${String(k.name).padEnd(20)} ${(k.enabled === false ? '停用' : '启用').padEnd(6)} ${limits.padEnd(28)} ${String(k.prefix || '-').padEnd(15)} ${fmtDate(k.createdAt)}`);
    if (k.note) console.log(`  ${''.padEnd(9)} 备注：${k.note}`);
  }
  console.log('');
  console.log('  停用：node tools/kb-key.mjs disable <编号>    换发：node tools/kb-key.mjs rotate <编号>');
}

function mutate(args, fn) {
  const data = readFileSafe();
  const k = findKey(data, args._[1]);
  if (!k) { console.error(`ERROR: 找不到 Key「${args._[1] || ''}」，先 node tools/kb-key.mjs list`); process.exit(2); }
  fn(data, k);
  writeFileSafe(data);
}

function cmdDisable(args) {
  mutate(args, (data, k) => { k.enabled = false; console.log(`已停用：${k.name}（${k.id}），服务器同步后立刻失效`); });
}
function cmdEnable(args) {
  mutate(args, (data, k) => { k.enabled = true; console.log(`已启用：${k.name}（${k.id}）`); });
}
function cmdDelete(args) {
  mutate(args, (data, k) => {
    data.keys = data.keys.filter((x) => x.id !== k.id);
    console.log(`已删除：${k.name}（${k.id}），旧 Key 立刻失效（同步后）`);
  });
}
function cmdRotate(args) {
  mutate(args, (data, k) => {
    const key = newKey();
    k.hash = sha256(key);
    k.prefix = key.slice(0, 10) + '…';
    k.enabled = true;
    k.rotatedAt = new Date().toISOString();
    console.log('');
    console.log(`  已换发：${k.name}（${k.id}）新 Key（只显示这一次）：`);
    console.log('');
    console.log('  ┌────────────────────────────────────────────────────────────');
    console.log(`  │  ${key}`);
    console.log('  └────────────────────────────────────────────────────────────');
    showExample(key);
  });
}

function cmdLimit(args) {
  mutate(args, (data, k) => {
    if (args.perMin !== undefined) k.perMin = Math.max(1, Number(args.perMin) || k.perMin);
    if (args.perDay !== undefined) k.perDay = Math.max(0, Number(args.perDay) || 0);
    if (args.askPerDay !== undefined) k.askPerDay = Math.max(0, Number(args.askPerDay) || 0);
    console.log(`已改额度：${k.name}（${k.id}）→ ${k.perMin} 次/分 · ${k.perDay} 次/天 · 问答 ${k.askPerDay} 次/天`);
  });
}

function cmdStats(args) {
  const days = Math.max(1, Number(args.days || 7));
  let files = [];
  try { files = fs.readdirSync(LOG_DIR).filter((f) => /^kb-api-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().slice(-days); }
  catch { console.log('还没有 kb-api 日志（没人调用过）。'); return; }
  if (!files.length) { console.log('还没有 kb-api 日志（没人调用过）。'); return; }

  const byKey = new Map();
  let total = 0;
  for (const f of files) {
    const lines = fs.readFileSync(path.join(LOG_DIR, f), 'utf8').split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      let j; try { j = JSON.parse(line); } catch { continue; }
      const id = j.key || '-';
      const label = j.name || id;
      const cur = byKey.get(id) || { name: label, calls: 0, ask: 0, errors: 0, chars: 0, last: '' };
      cur.calls++;
      if (j.ep === '/v1/kb/ask' && j.status === 200) cur.ask++;
      if (j.status >= 400) cur.errors++;
      if (j.chars) cur.chars += j.chars;
      if (j.t && j.t > cur.last) cur.last = j.t;
      byKey.set(id, cur);
      total++;
    }
  }
  console.log('');
  console.log(`  最近 ${days} 天：${files[0]} ~ ${files[files.length - 1]}，共 ${total} 次调用`);
  console.log('');
  console.log('  编号      名字                 调用    问答    报错    输出字数   最近调用');
  console.log('  ' + '-'.repeat(88));
  for (const [id, v] of byKey) {
    console.log(`  ${String(id).padEnd(9)} ${String(v.name).padEnd(20)} ${String(v.calls).padEnd(7)} ${String(v.ask).padEnd(7)} ${String(v.errors).padEnd(7)} ${String(v.chars).padEnd(10)} ${fmtDate(v.last)}`);
  }
  console.log('');
}

const argv = process.argv.slice(2);
const args = parseArgs(argv);
const cmd = args._[0] || 'list';

const commands = {
  create: () => cmdCreate(args),
  list: () => cmdList(),
  disable: () => cmdDisable(args),
  enable: () => cmdEnable(args),
  delete: () => cmdDelete(args),
  rotate: () => cmdRotate(args),
  limit: () => cmdLimit(args),
  stats: () => cmdStats(args),
};

if (!commands[cmd]) {
  console.error(`未知命令：${cmd}`);
  console.error('可用：create / list / disable / enable / delete / rotate / limit / stats');
  process.exit(2);
}
commands[cmd]();

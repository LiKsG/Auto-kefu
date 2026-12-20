// test-gaps.mjs — 知识库缺口功能的接口自测
//
// 覆盖：登录（密码 + TOTP）→ 手工判定接口 → 列表 / 标记已处理 / 重新打开 → 页面可打开。
// 用法：node tools/test-gaps.mjs        （要求本机 8899 + 8788 已启动）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const PORT = Number(env.PORT || 8899);
const argOf = (name) => {
  const hit = process.argv.slice(2).find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : '';
};
// 默认测本机；线上：--base=https://kefu.example.com --admin=https://admin.example.com
const ADMIN = (argOf('admin') || 'http://127.0.0.1:8788').replace(/\/$/, '');
const BASE = (argOf('base') || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');

function base32(s) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const out = [];
  let bits = 0, val = 0;
  for (const ch of String(s).toUpperCase().replace(/=+$/, '')) {
    const i = abc.indexOf(ch);
    if (i < 0) continue;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret, at = Date.now()) {
  const key = base32(secret);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(at / 30000 / 0x100000000) >>> 0, 0);
  buf.writeUInt32BE(Math.floor(at / 30000) >>> 0, 4);
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const off = h[h.length - 1] & 0x0f;
  return String(((h.readUInt32BE(off) & 0x7fffffff) % 1000000)).padStart(6, '0');
}

let passed = 0, failed = 0;
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
let cookie = '';
async function api(p, opt = {}) {
  const r = await fetch(ADMIN + p, {
    ...opt,
    headers: { 'content-type': 'application/json', cookie, ...(opt.headers || {}) },
  });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (sc.length) cookie = sc.map((x) => x.split(';')[0]).join('; ');
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}

console.log('[1] 后台登录');
{
  const code = totp(env.ADMIN_TOTP_SECRET);
  const r = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: env.ADMIN_PASSWORD, code }) });
  ok(r.status === 200 && r.j && r.j.ok, '密码 + 动态码登录', JSON.stringify(r.j));
  const s = await api('/api/admin/session');
  ok(s.j && s.j.admin === true, '会话已登录');
}

console.log('[2] 手工判定接口 /api/admin/gaps/check');
{
  const gap = await api('/api/admin/gaps/check', { method: 'POST', body: JSON.stringify({ q: '本地版的安装包有多大？', a: '这个我没有把握，库里没写。' }) });
  ok(gap.status === 200 && gap.j.gap === true, '承认没把握 → 判为缺口', JSON.stringify(gap.j));
  const normal = await api('/api/admin/gaps/check', { method: 'POST', body: JSON.stringify({ q: '多少钱', a: '云端版官网 **111**，找客服 **222**。' }) });
  ok(normal.status === 200 && normal.j.gap === false, '正常报价 → 不算缺口', JSON.stringify(normal.j));
  const off = await api('/api/admin/gaps/check', { method: 'POST', body: JSON.stringify({ q: '今天天气', a: '我只负责示例AI助手产品的问题。' }) });
  ok(off.status === 200 && off.j.gap === false, '跑偏题被挡 → 不算缺口');
  const bad = await api('/api/admin/gaps/check', { method: 'POST', body: JSON.stringify({ a: 'x' }) });
  ok(bad.status === 400, '缺 q → 400');
}

console.log('[3] 缺口列表 / 状态');
{
  const list = await api('/api/admin/gaps?status=all&days=120');
  ok(list.status === 200 && Array.isArray(list.j.items), '列表返回数组', JSON.stringify({ count: list.j && list.j.count }));
  const before = list.j.items.length;
  // 先造一条：直接调 check 不会记录，所以这里只验证 state 接口对不存在的键也能安全处理
  const fake = 'abcdef123456';
  const st = await api('/api/admin/gaps/state', { method: 'POST', body: JSON.stringify({ gkey: fake, status: 'resolved', note: '自测' }) });
  ok(st.status === 200 && st.j.ok === true, '标记已处理');
  const reopen = await api('/api/admin/gaps/state', { method: 'POST', body: JSON.stringify({ gkey: fake, status: 'open' }) });
  ok(reopen.status === 200 && reopen.j.ok === true, '重新打开');
  const badKey = await api('/api/admin/gaps/state', { method: 'POST', body: JSON.stringify({ gkey: '../x', status: 'resolved' }) });
  ok(badKey.status === 400, '非法 gkey → 400');
  const after = await api('/api/admin/gaps?status=all&days=120');
  ok(after.j.items.length === before, '自测键不产生假工单');
}

console.log('[4] 页面 / 健康检查');
{
  const page = await fetch(ADMIN + '/gaps.html');
  const html = await page.text();
  ok(page.status === 200 && /知识库缺口/.test(html), 'gaps.html 200');
  const wb = await fetch(ADMIN + '/workbench.html');
  const wbHtml = await wb.text();
  ok(wb.status === 200 && /gaps\.html/.test(wbHtml) && /gap-n/.test(wbHtml), '工作台带缺口入口');
  const health = await (await fetch(BASE + '/api/health')).json();
  ok(health.ok === true && health.gaps && typeof health.gaps.open === 'number', 'health 带 gaps 字段', JSON.stringify(health.gaps));
  const pub = await fetch(BASE + '/gaps.html');
  ok(pub.status === 404, '主端口不放后台页（404）');
}

console.log('\n' + (failed ? '✗ ' : '✓ ') + '通过 ' + passed + ' / ' + (passed + failed));
process.exit(failed ? 1 : 0);

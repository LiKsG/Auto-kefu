// 工作台接口自检：登录（永久记住）→ 会话列表 → 详情 → 档案 → 已读/备注/标签 → 静态页
// 用法：node tools/workbench-selftest.mjs http://127.0.0.1:8790
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = process.cwd();
const env = (() => { try { return fs.readFileSync(path.join(root, '.env'), 'utf8'); } catch { return ''; } })();
const envGet = (k) => { const m = env.match(new RegExp('^' + k + '\\s*=\\s*(.*)$', 'm')); return m ? m[1].trim() : ''; };
// 本机不入库的 local-secrets.txt（key=value）：.env 里没有 ADMIN_PASSWORD 时从这里取；文件不存在返回空
const localSecret = (k) => {
  try {
    const m = fs.readFileSync(path.join(root, 'local-secrets.txt'), 'utf8').match(new RegExp('^' + k + '\\s*=\\s*(.*)$', 'm'));
    return m ? m[1].trim() : '';
  } catch { return ''; }
};
const BASE = (process.argv[2] || 'http://127.0.0.1:8790').replace(/\/$/, '');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32decode(str) {
  let bits = 0, value = 0; const out = [];
  for (const ch of str.replace(/=+$/, '')) {
    const i = B32.indexOf(ch); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret, at = Date.now()) {
  const key = b32decode(secret);
  if (!key.length) return '';
  const counter = Math.floor(at / 30000);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const d = crypto.createHmac('sha1', key).update(buf).digest();
  const off = d[d.length - 1] & 0x0f;
  return ((d.readUInt32BE(off) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
}

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name, extra); } else { fail++; console.log('FAIL', name, extra); } };
const j = async (p, opt = {}) => {
  const r = await fetch(BASE + p, { ...opt, headers: { 'content-type': 'application/json', cookie: COOKIE, ...(opt.headers || {}) } });
  let body = null; try { body = await r.json(); } catch {}
  return { r, body };
};

let COOKIE = '';
const pw = envGet('ADMIN_PASSWORD') || localSecret('ADMIN_PASSWORD');
const secret = (envGet('ADMIN_TOTP_SECRET') || '').toUpperCase();
const code = secret ? totp(secret) : '';

const login = await fetch(BASE + '/api/admin/login', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ password: pw, code, trust: true }),
});
COOKIE = (login.headers.get('set-cookie') || '').split(';')[0];
ok('登录（密码+动态码+永久记住）', login.status === 200 && /adm=/.test(COOKIE), 'status=' + login.status);

const sess = await j('/api/admin/session');
ok('登录态可复用（cookie 认回）', sess.body && sess.body.admin === true);

const st = await j('/api/admin/state', { method: 'POST', body: JSON.stringify({ key: 'sid:__selftest__', patch: { readAt: '2026-11-09T12:00:00.000Z', note: '自检备注', tags: ['自检', '临时'] } }) });
ok('状态写入（已读/备注/标签）', st.r.status === 200 && st.body.note === '自检备注' && st.body.tags.includes('自检'));

const threads = await j('/api/admin/threads?mode=list');
const tl = threads.body && threads.body.threads;
ok('会话列表返回', Array.isArray(tl) && tl.length > 0, 'threads=' + (tl ? tl.length : 0));
if (tl && tl.length) {
  const t = tl[0];
  ok('摘要字段齐全', ['key', 'ip', 'device', 'firstT', 'lastT', 'turns', 'uidLabel', 'needReply'].every((k) => k in t));
  ok('状态字段（已读/备注/标签）', 'readAt' in t && 'note' in t && 'tags' in t);
  const det = await j('/api/admin/thread?key=' + encodeURIComponent(t.key));
  ok('详情返回消息', det.r.status === 200 && Array.isArray(det.body.msgs) && det.body.msgs.length > 0, 'msgs=' + (det.body && det.body.msgs ? det.body.msgs.length : 0));
  const prof = await j('/api/admin/profile?key=' + encodeURIComponent(t.key));
  ok('档案返回', prof.r.status === 200 && prof.body.key === t.key, 'ip=' + (prof.body && prof.body.ip) + ' sameIp=' + (prof.body && prof.body.sameIp ? prof.body.sameIp.length : '?'));
  ok('档案含 IP 历史/历史会话', Array.isArray(prof.body.ipHistory) && Array.isArray(prof.body.history));
}

const devices = await j('/api/admin/devices');
ok('记住的设备清单', devices.r.status === 200 && devices.body.count >= 1, 'count=' + (devices.body && devices.body.count));

const page = await fetch(BASE + '/workbench.html');
const pageText = await page.text();
ok('工作台页面可打开', page.status === 200 && pageText.includes('客服工作台'));
ok('工作台带客户截图查看器', pageText.includes('id="shotbox"') && pageText.includes('data-shot') && pageText.includes('/api/admin/img?f='));

// 客户发来的截图：详情里必须带 imgs，取图接口要真能吐出图片（2026-12-02 老板反馈「客户发的图看不到」）
let shotFile = '';
for (const x of (tl || []).slice(0, 10)) {
  const d = await j('/api/admin/thread?key=' + encodeURIComponent(x.key));
  const hit = ((d.body && d.body.msgs) || []).find((m) => Array.isArray(m.imgs) && m.imgs.length);
  if (hit) { shotFile = hit.imgs[0]; break; }
}
if (shotFile) {
  const r = await fetch(BASE + '/api/admin/img?f=' + encodeURIComponent(shotFile), { headers: { cookie: COOKIE } });
  const buf = Buffer.from(await r.arrayBuffer());
  ok('详情里带客户截图 imgs', true, shotFile);
  ok('截图接口返回真图片', r.status === 200 && /^image\//.test(r.headers.get('content-type') || '') && buf.length > 500,
    'status=' + r.status + ' type=' + r.headers.get('content-type') + ' bytes=' + buf.length);
  const bad = await fetch(BASE + '/api/admin/img?f=' + encodeURIComponent('../.env'), { headers: { cookie: COOKIE } });
  ok('截图接口挡住路径穿越', bad.status === 400, 'status=' + bad.status);
} else {
  console.log('SKIP 本机日志里还没有带截图的会话（第一次发图后会有）');
}
const mani = await fetch(BASE + '/manifest.webmanifest');
ok('PWA 清单', mani.status === 200 && (mani.headers.get('content-type') || '').includes('manifest'));

const logout = await j('/api/admin/logout', { method: 'POST' });
ok('登出', logout.r.status === 200);

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);

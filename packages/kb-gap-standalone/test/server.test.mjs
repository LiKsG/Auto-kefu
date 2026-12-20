// Integration test for the standalone server. Start the server first, then:
//   node test/server.test.mjs --base=http://127.0.0.1:8790 \
//     --admin-token=<ADMIN_TOKEN> --ingest-token=<INGEST_TOKEN>
// It writes test data into the server's data directory; use a throwaway DATA_DIR.

const arg = (n) => {
  const pre = '--' + n + '=';
  const hit = process.argv.find((a) => a.startsWith(pre));
  if (hit) return hit.slice(pre.length);
  const i = process.argv.indexOf('--' + n);
  return i > 0 ? process.argv[i + 1] : '';
};
const BASE = (arg('base') || 'http://127.0.0.1:8790').replace(/\/$/, '');
const ADMIN = arg('admin-token') || process.env.ADMIN_TOKEN || '';
const INGEST = arg('ingest-token') || process.env.INGEST_TOKEN || '';

let cookie = '';
let passed = 0, failed = 0;
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
function absorb(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (list.length) cookie = list.map((x) => x.split(';')[0]).join('; ');
}
async function api(p, opt = {}) {
  const r = await fetch(BASE + p, {
    ...opt,
    headers: { 'content-type': 'application/json', cookie, ...(opt.headers || {}) },
  });
  absorb(r);
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, j, headers: r.headers };
}

console.log('[1] login / session');
{
  const bad = await api('/api/login', { method: 'POST', body: JSON.stringify({ token: 'wrong' }) });
  ok(bad.status === 401, 'wrong token is rejected');
  const good = await api('/api/login', { method: 'POST', body: JSON.stringify({ token: ADMIN }) });
  ok(good.status === 200 && good.j && good.j.ok, 'correct token logs in', JSON.stringify(good.j));
  const s = await api('/api/session');
  ok(s.j && s.j.admin === true, 'session is admin');
}

console.log('[2] page / health / auth');
{
  const page = await fetch(BASE + '/');
  const html = await page.text();
  ok(page.status === 200 && html.includes('知识库缺口'), 'admin page loads');
  const health = await (await fetch(BASE + '/api/health')).json();
  ok(health.ok === true && health.service === 'kb-gap-kit', 'health is ok');
  const anon = await fetch(BASE + '/api/gaps');
  ok(anon.status === 401, 'list without login is 401');
}

console.log('[3] report + sanitize');
let key = '';
{
  const noToken = await fetch(BASE + '/api/gaps/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ q: 'x', a: '没把握' }),
  });
  ok(noToken.status === 403, 'report without ingest token is 403');

  const q = 'QQ 12345678，电话 13800138000，邮箱 demo@example.com，文档 https://example.com/x?token=abc';
  const rep = await api('/api/gaps/report', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + INGEST },
    body: JSON.stringify({ q, a: '这个我没把握。', forced: false, turn: 3, source: 'web', sid: 'user-abc' }),
  });
  ok(rep.status === 200 && rep.j && rep.j.gap === true, 'gap is recorded', JSON.stringify(rep.j));
  key = rep.j && rep.j.gkey;

  const list = await api('/api/gaps?status=all&days=90');
  ok(list.status === 200 && Array.isArray(list.j.items), 'list returns items');
  const item = list.j.items.find((x) => x.gkey === key);
  ok(!!item, 'reported item is listed');
  ok(item.q.includes('[QQ]') && item.q.includes('[手机号]') && item.q.includes('[邮箱]') && item.q.includes('[链接]'), 'question is sanitized', item && item.q);
  ok(!item.q.includes('12345678') && !item.q.includes('13800138000') && !item.q.includes('demo@example.com'), 'raw PII is gone');
  ok(item.sid === '', 'sid is dropped');
  ok(item.answer && !item.answer.includes('demo@example.com'), 'answer is sanitized');
  ok(item.count === 1, 'first occurrence count is 1');
}

console.log('[4] state');
{
  const st = await api('/api/gaps/state', { method: 'POST', body: JSON.stringify({ gkey: key, status: 'resolved', note: 'ok' }) });
  ok(st.status === 200 && st.j && st.j.ok, 'mark resolved');
  const open = await api('/api/gaps?status=open&days=90');
  ok(!open.j.items.some((x) => x.gkey === key), 'resolved item leaves open list');
  const all = await api('/api/gaps?status=all&days=90');
  const item = all.j.items.find((x) => x.gkey === key);
  ok(item && item.state === 'resolved' && item.note === 'ok', 'state and note are kept');
  const bad = await api('/api/gaps/state', { method: 'POST', body: JSON.stringify({ gkey: '../x', status: 'resolved' }) });
  ok(bad.status === 400, 'invalid gkey is 400');
  const chk = await api('/api/gaps/check', { method: 'POST', body: JSON.stringify({ q: '测试', a: '没把握' }) });
  ok(chk.status === 200 && chk.j.gap === true, 'check endpoint works');
}

console.log('[5] logout');
{
  await api('/api/logout', { method: 'POST', body: '{}' });
  const s = await api('/api/session');
  ok(s.j && s.j.admin === false, 'logout clears session');
}

console.log('\n' + (failed ? '✗ ' : '✓ ') + 'passed ' + passed + ' / ' + (passed + failed));
process.exit(failed ? 1 : 0);

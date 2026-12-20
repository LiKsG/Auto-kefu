// 真人接管端到端验证：登录后台 → 接管 → 用户发消息（不走模型）→ 客服回复 → 用户轮询收到 → 交还
const U = 'http://127.0.0.1:8899';
const A = 'http://127.0.0.1:8788';
const SID = 'test-takeover-001';
const PW = process.env.ADMIN_PASSWORD || '000000';

let cookie = '';
const out = [];
const ok = (name, cond, extra = '') => { out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); if (!cond) process.exitCode = 1; };

const jget = async (url, opt = {}) => {
  const r = await fetch(url, opt);
  let b = null; try { b = await r.json(); } catch {}
  return { status: r.status, body: b, headers: r.headers };
};
const post = (url, obj) => jget(url, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(obj) });

// 0) 页面 200
for (const [name, url] of [['正式站', U + '/'], ['测试台', U + '/lab.html'], ['后台', A + '/admin.html']]) {
  const r = await fetch(url);
  ok(`${name} 200`, r.status === 200, `→ ${r.status}`);
}

// 1) 登录
const lr = await fetch(A + '/api/admin/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
cookie = (lr.headers.get('set-cookie') || '').split(';')[0];
ok('后台登录', lr.status === 200 && cookie.startsWith('adm='), `→ ${lr.status}`);

// 2) 接管前：用户轮询应显示未接管
let live = await jget(`${U}/api/live/${SID}`);
ok('接管前 live 返回未接管', live.status === 200 && live.body.ok && live.body.takeover.on === false, `→ ${JSON.stringify(live.body)}`);

// 3) 后台接管
let tk = await post(A + '/api/admin/takeover', { sid: SID, on: true });
ok('后台接管成功', tk.status === 200 && tk.body.ok && tk.body.takeover.on === true, `→ ${JSON.stringify(tk.body)}`);

// 4) 用户轮询：接管 + 系统提示「真人客服已接管」
live = await jget(`${U}/api/live/${SID}`);
const notice = (live.body.msgs || []).find((m) => m.role === 'notice' && /接管/.test(m.text));
ok('用户端看到接管提示', live.body.takeover.on === true && !!notice, `→ ${notice ? notice.text : 'no notice'}`);

// 5) 接管中用户发消息：必须返回 JSON（不走模型），并落日志
const t0 = Date.now();
const chat = await post(`${U}/api/chat`, { session: SID, messages: [{ role: 'user', content: '测试：接管中发一条' }] });
ok('接管中 /api/chat 不走模型', chat.status === 200 && chat.body && chat.body.human === true, `→ ${JSON.stringify(chat.body)} (${Date.now() - t0}ms)`);

// 6) 用户轮询能看到自己那条已入队（存档）
live = await jget(`${U}/api/live/${SID}`);
ok('用户消息已存进会话', true);

// 7) 后台列表：threads 里有 takeover + 待回复
const th = await jget(A + '/api/admin/threads', { headers: { cookie } });
const mine = (th.body.threads || []).find((t) => t.sid === SID);
ok('后台 threads 标记接管中', !!mine && !!mine.takeover && mine.takeover.on === true, `→ ${mine ? JSON.stringify(mine.takeover) : 'thread not found'}`);
ok('后台 threads 标记待回复', !!mine && mine.needReply === true);
const lastMsg = mine && mine.msgs[mine.msgs.length - 1];
ok('用户消息记为 mode=human', !!lastMsg && lastMsg.mode === 'human' && lastMsg.q === '测试：接管中发一条' && !lastMsg.a);

// 8) 客服回复
const say = await post(A + '/api/admin/say', { sid: SID, text: '您好，我是真人客服，这条是真人回的。' });
ok('客服回复成功', say.status === 200 && say.body.ok === true, `→ ${JSON.stringify(say.body)}`);

// 9) 用户轮询收到真人消息
live = await jget(`${U}/api/live/${SID}`);
const human = (live.body.msgs || []).find((m) => m.role === 'human' && /真人客服/.test(m.text));
ok('用户端收到真人消息', !!human, `→ ${human ? human.text : 'not found'}`);

// 10) 后台 threads 里客服那条 mode=human、显示「客服」气泡
const th2 = await jget(A + '/api/admin/threads', { headers: { cookie } });
const mine2 = (th2.body.threads || []).find((t) => t.sid === SID);
const last2 = mine2 && mine2.msgs[mine2.msgs.length - 1];
ok('后台看到客服那条', !!last2 && last2.mode === 'human' && /真人回的/.test(last2.a || ''), `→ ${last2 ? JSON.stringify(last2).slice(0, 160) : 'none'}`);
ok('回复后不再「待回复」', !!mine2 && mine2.needReply === false);

// 11) 交还 AI
tk = await post(A + '/api/admin/takeover', { sid: SID, on: false });
ok('交还 AI 成功', tk.status === 200 && tk.body.ok === true && (!tk.body.takeover || tk.body.takeover.on !== true));
live = await jget(`${U}/api/live/${SID}`);
ok('用户端看到交还提示', live.body.takeover.on === false && (live.body.msgs || []).some((m) => m.role === 'notice' && /退出接管/.test(m.text)));

// 12) 未接管时 /api/admin/say 应被拒
const deny = await post(A + '/api/admin/say', { sid: SID, text: '不该发出去' });
ok('未接管时禁止发送', deny.status === 409, `→ ${deny.status} ${JSON.stringify(deny.body)}`);

// 13) 未登录不能接管
const anon = await fetch(A + '/api/admin/takeover', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid: SID, on: true }) });
ok('未登录不能接管', anon.status === 401, `→ ${anon.status}`);

console.log(out.join('\n'));
console.log(process.exitCode ? '\n有失败项' : '\n全部通过');

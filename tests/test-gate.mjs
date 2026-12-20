// 测「没留 QQ 只能问 3 句」这条闸门 + 假 QQ 防御（2026-11-03 加）
// 跑法：先起服务（node server.mjs），再 node tools/test-gate.mjs
// 会真的调模型 K 次（每条几十 token），验证完会自己把这段会话清干净。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number((fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^PORT=(\d+)/m) || [])[1] || 8899);
const ADMIN_PORT = Number((fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^ADMIN_PORT=(\d+)/m) || [])[1] || 8788);
const PW = (fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^ADMIN_PASSWORD=(.*)$/m) || [])[1].trim();
const BASE = process.env.LAB_BASE || `http://127.0.0.1:${PORT}`;
const ABASE = process.env.LAB_ADMIN_BASE || `http://127.0.0.1:${ADMIN_PORT}`;

const SID = 'gatetest-' + Math.random().toString(16).slice(2, 10);
const DID = 'didtest-' + Math.random().toString(16).slice(2, 10);
const GOOD_QQ = String(300000000 + Math.floor(Math.random() * 90000000)); // 9 位，不像连号
let ok = 0, bad = 0;
const pass = (m) => { ok++; console.log('  ✅ ' + m); };
const fail = (m) => { bad++; console.log('  ❌ ' + m); };
const check = (cond, m) => cond ? pass(m) : fail(m);

async function chat(text, sid = SID) {
  const r = await fetch(BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: text }], session: sid, did: DID }),
    signal: AbortSignal.timeout(90000),
  });
  let body = null;
  if ((r.headers.get('content-type') || '').includes('application/json')) {
    body = await r.json().catch(() => null);
  } else if (r.ok) {
    // 把流读完，别把连接挂着
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    while (true) { const { done } = await reader.read(); if (done) break; }
  }
  return { status: r.status, left: r.headers.get('X-QQ-Left'), limit: r.headers.get('X-QQ-Limit'), body };
}

async function session(sid = SID) {
  const r = await fetch(`${BASE}/api/session/${sid}`);
  return r.json();
}

console.log('\n会话', SID, '· 设备', DID, '\n');

// 1) 没留 QQ：前三句放行、剩余句数递减
for (let i = 1; i <= 3; i++) {
  const r = await chat('测试第 ' + i + ' 句：PS 2023 能装吗？');
  check(r.status === 200, `第 ${i} 句放行（HTTP ${r.status}）`);
  check(r.left === String(3 - i), `第 ${i} 句后剩余 ${r.left}（期望 ${3 - i}）`);
}

// 2) 第 4 句必须被挡住，且不进模型
const g = await chat('测试第 4 句：还想问');
check(g.status === 403 && g.body && g.body.needQQ === true, `第 4 句被挡（HTTP ${g.status}，needQQ=${g.body && g.body.needQQ}）`);
check(g.body && g.body.limit === 3, `挡下来时带 limit=3（${g.body && g.body.limit}）`);

// 3) 会话接口把额度状态带给前端
let s = await session();
check(s.remaining === 0 && s.used === 3 && s.limit === 3, `/api/session 额度状态 used=${s.used} remaining=${s.remaining} limit=${s.limit}`);

// 3b) 点「重新开始」换了 sid：额度按设备算，不能白拿 3 句
const SID2 = 'gatetest2-' + Math.random().toString(16).slice(2, 10);
const gNewSid = await chat('测试：换了一段新对话，还想问', SID2);
check(gNewSid.status === 403 && gNewSid.body && gNewSid.body.needQQ === true, `换个 sid 也照样被挡（HTTP ${gNewSid.status}）`);
const s2 = await session(SID2);
check(s2.remaining === 0, `新 sid 的 /api/session 也显示 remaining=${s2.remaining}`);

// 4) 假 QQ：连号 / 同一位重复 都要退回去
//    （注意：/api/contact 本身还有「同一 IP 每分钟 5 次」的限流，所以假号只测 2 个，
//      免得后面「换号解锁」那步被自己的限流挡住）
for (const [qq, why] of [['123456', '顺序连号'], ['1111111', '同一位重复']]) {
  const r = await fetch(BASE + '/api/contact', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sid: SID, qq, did: DID }),
  });
  const j = await r.json().catch(() => ({}));
  check(r.status === 400, `假 QQ ${qq}（${why}）被拒：HTTP ${r.status} ${j.error || ''}`);
}

// 5) 真格式的 QQ：能存，存完立刻解锁
const c = await fetch(BASE + '/api/contact', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ sid: SID, qq: GOOD_QQ, did: DID }),
});
const cj = await c.json().catch(() => ({}));
check(c.status === 200 && cj.ok, `留 QQ ${GOOD_QQ} 成功（HTTP ${c.status}）`);
const after = await chat('测试：留了 QQ 之后还能不能问（本来该被挡的）');
check(after.status === 200 && after.left === '-1', `留 QQ 后解锁（HTTP ${after.status}，left=${after.left}，-1=不限）`);
s = await session();
check(s.qq === GOOD_QQ && s.remaining === -1, `/api/session 认到 qq=${s.qq} remaining=${s.remaining}`);

// 5b) 留过的 QQ 跟着设备走：换一个 sid（=点了重新开始）也直接解锁
const after2 = await chat('测试：新对话里还能不能问', SID2);
check(after2.status === 200 && after2.left === '-1', `换 sid 后也认这个 QQ（HTTP ${after2.status}，left=${after2.left}）`);

// 6) 后台把这条线索标成「加不上」→ 该用户（含新 sid）重新被限句数
const login = await fetch(ABASE + '/api/admin/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: PW }),
});
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
check(login.status === 200 && cookie.startsWith('adm='), `后台登录（HTTP ${login.status}）`);
const mark = await fetch(ABASE + '/api/admin/lead', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
  body: JSON.stringify({ sid: SID, did: DID, status: 'bad' }),
});
check(mark.status === 200, `标记「加不上」（HTTP ${mark.status}）`);
s = await session();
check(s.qqBad === true && s.remaining === 0, `/api/session 反映 qqBad=${s.qqBad} remaining=${s.remaining}`);
const g2 = await chat('测试：被标假号之后还能不能问');
check(g2.status === 403 && g2.body && g2.body.needQQ === true, `标假号后重新被挡（HTTP ${g2.status}）`);
const g2b = await chat('测试：换个 sid 躲一下', SID2);
check(g2b.status === 403 && g2b.body && g2b.body.needQQ === true, `换个 sid 也躲不掉（HTTP ${g2b.status}）`);

// 7) 同一个「加不上」的号不能原样再交
const dup = await fetch(BASE + '/api/contact', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ sid: SID, qq: GOOD_QQ, did: DID }),
});
const dj = await dup.json().catch(() => ({}));
check(dup.status === 400, `同一个假号再交被拒（HTTP ${dup.status} ${dj.error || ''}）`);

// 8) 换个真实号码 → 又解锁
const NEW_QQ = String(400000000 + Math.floor(Math.random() * 90000000));
const c2 = await fetch(BASE + '/api/contact', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ sid: SID, qq: NEW_QQ, did: DID }),
});
check(c2.status === 200, `换号 ${NEW_QQ} 成功（HTTP ${c2.status}）`);
s = await session();
check(s.qq === NEW_QQ && s.remaining === -1, `换号后解锁（qq=${s.qq} remaining=${s.remaining}）`);

// 收尾：删掉测试会话存档 + 状态标记 + contacts 里这几条测试号，别留在后台
try {
  for (const sid of [SID, SID2]) {
    try { fs.unlinkSync(path.join(ROOT, 'sessions', sid + '.json')); } catch {}
  }
  const stf = path.join(ROOT, 'logs', 'qq-status.json');
  if (fs.existsSync(stf)) {
    const obj = JSON.parse(fs.readFileSync(stf, 'utf8'));
    for (const k of [SID, SID2, 'sid:' + SID, 'sid:' + SID2, 'did:' + DID]) delete obj[k];
    fs.writeFileSync(stf, JSON.stringify(obj), 'utf8');
  }
  const cf = path.join(ROOT, 'logs', 'contacts.jsonl');
  if (fs.existsSync(cf)) {
    const keep = fs.readFileSync(cf, 'utf8').split('\n')
      .filter((l) => l.trim() && !/"sid":"gatetest/.test(l) && !l.includes('"did":"' + DID + '"'));
    fs.writeFileSync(cf, keep.length ? keep.join('\n') + '\n' : '', 'utf8');
  }
  console.log('\n（已清理测试会话、状态标记和 contacts 里的测试号码）');
} catch (e) { console.log('\n（清理时出了点小问题，不影响结论：' + e.message + '）'); }

console.log(`\n结果：${ok} 通过 / ${bad} 失败\n`);
process.exit(bad ? 1 : 0);

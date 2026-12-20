// 测服务端会话存档：聊一轮 → 用 sid 取回 → 换个"设备"（新 fetch）也能拿到
const BASE = process.env.LAB_BASE || 'http://127.0.0.1:8899';
const SID = 'test-' + Math.random().toString(16).slice(2, 10);

async function chat(text) {
  const r = await fetch(BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: text }], session: SID }),
    signal: AbortSignal.timeout(60000),
  });
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const line = chunk.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      const d = line.slice(5).trim();
      if (d === '[DONE]') continue;
      try { const j = JSON.parse(d); if (j.delta) out += j.delta; } catch {}
    }
  }
  return out;
}

console.log('会话 ID:', SID);
console.log('第 1 轮:', (await chat('我买了，插件装不上')).slice(0, 40).replace(/\n/g, ' '));

const r1 = await fetch(`${BASE}/api/session/${SID}`, { signal: AbortSignal.timeout(10000) });
const j1 = await r1.json();
console.log('\n存档条数:', j1.messages?.length);
console.log('第一条:', j1.messages?.[0]?.role, '|', String(j1.messages?.[0]?.text).slice(0, 30));
console.log('第二条:', j1.messages?.[1]?.role, '|', String(j1.messages?.[1]?.text).slice(0, 30));

// 畸形 sid
for (const bad of ['../../etc/passwd', 'a', 'x'.repeat(80), '%2e%2e%2f']) {
  const b = await fetch(`${BASE}/api/session/${encodeURIComponent(bad)}`, { signal: AbortSignal.timeout(10000) });
  console.log('异常 sid', JSON.stringify(bad), '->', b.status);
}

// 从公网地址验证站点是否正常（走隧道）
const BASE = process.argv[2] || 'https://demo.example.com';

async function head(path) {
  try {
    const r = await fetch(BASE + path, { signal: AbortSignal.timeout(25000) });
    const t = await r.text();
    const title = (t.match(/<title>(.*?)<\/title>/) || [])[1] || '';
    return `${path.padEnd(14)} ${r.status}  ${(t.length + ' 字节').padEnd(10)} ${title}`;
  } catch (e) {
    return `${path.padEnd(14)} ERR  ${e.message}`;
  }
}

console.log('--- 页面 ---');
for (const p of ['/', '/lab.html', '/admin.html', '/api/health']) {
  console.log(await head(p));
}

console.log('\n--- 公网真实对话 ---');
try {
  const r = await fetch(BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: '多少钱' }], session: 'pub-test' }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) { console.log('HTTP', r.status, await r.text()); process.exit(0); }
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
  console.log(out.trim().slice(0, 200) || '(空)');
} catch (e) {
  console.log('对话失败：', e.message);
}

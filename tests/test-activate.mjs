// 激活话术自测：问激活/兑换/注册，回复里必须带示例官网可点链接 /go/vip，且短链跳转正确
const ask = async (q) => {
  const r = await fetch('http://127.0.0.1:8899/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: 'test-act-' + Date.now(), messages: [{ role: 'user', content: q }] }),
  });
  const raw = await r.text();
  let out = '';
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const d = line.slice(5).trim();
    if (d === '[DONE]') continue;
    try { const j = JSON.parse(d); if (j.delta) out += j.delta; } catch {}
  }
  return out.trim();
};

// ① 短链本身
const r = await fetch('http://127.0.0.1:8899/go/vip', { redirect: 'manual' });
console.log(`/go/vip -> ${r.status} ${r.headers.get('location')}`);
console.log(r.status === 302 && /vip\.example\.com/.test(r.headers.get('location') || '') ? '✅ 短链跳官网正常' : '❌ 短链不对');

// ② 用户真正会问的几句
for (const q of ['购买后怎么激活', '激活码在哪兑换', '官网怎么注册账号']) {
  const a = await ask(q);
  const hasLink = a.includes('/go/vip') || /vip\.example\.com/.test(a);
  console.log(`\n=== ${q} === ${hasLink ? '✅ 带官网链接' : '❌ 没带链接'}（${a.length} 字）\n${a}`);
}

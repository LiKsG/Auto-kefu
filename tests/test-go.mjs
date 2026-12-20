// 验证短链跳转（不跟随，只看 302 的 Location）
const BASE = process.argv[2] || 'http://127.0.0.1:8899';

for (const p of ['/go/promo', '/go/pan']) {
  const r = await fetch(BASE + p, { redirect: 'manual', signal: AbortSignal.timeout(12000) });
  const loc = r.headers.get('location') || '';
  console.log(p.padEnd(12), r.status, '→', loc.slice(0, 70) + (loc.length > 70 ? '…' : ''));
}

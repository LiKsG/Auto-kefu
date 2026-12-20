// 探测敏感文件是否能从公网/本机扒到
const BASE = process.argv[2] || 'http://127.0.0.1:8899';

const paths = [
  '/.env',
  '/.env.example',
  '/server.mjs',
  '/package.json',
  '/README.md',
  '/入口.md',
  '/logs/',
  '/shares/',
  '/tools/ask.mjs',
  '/shots/%2e%2e/.env',
  '/shots/..%2f.env',
  '/%2e%2e/.env',
  '/shots/%2e%2e%2f%2e%2e%2f.env',
  '/data/knowledge.md',
  '/knowledge.md',
];

let leaks = 0;
for (const p of paths) {
  try {
    const r = await fetch(BASE + p, { redirect: 'manual', signal: AbortSignal.timeout(12000) });
    const t = await r.text();
    const hasKey = /sk-[a-f0-9]{20,}/i.test(t);
    const isEnv = /DEEPSEEK_API_KEY|ADMIN_PASSWORD\s*=/.test(t);
    const flag = hasKey || isEnv ? '❌ 泄露' : (r.status === 200 ? '? 200' : 'ok');
    if (hasKey || isEnv) leaks++;
    console.log(String(r.status).padEnd(4), p.padEnd(34), flag, t.length + 'B',
      hasKey ? '★含 API KEY' : '', isEnv ? '★含配置' : '');
  } catch (e) {
    console.log('ERR ', p, e.message);
  }
}
console.log('\n泄露条目数:', leaks);

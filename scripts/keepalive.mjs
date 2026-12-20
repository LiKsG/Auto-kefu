// 保活：定期访问公网地址，防止隧道因“空闲超时”被断开
// 用法：node tools/keepalive.mjs https://demo.example.com
const url = (process.argv[2] || '').replace(/\/$/, '');
if (!url) { console.error('用法: node tools/keepalive.mjs https://demo.example.com'); process.exit(1); }

let ok = 0, fail = 0;
async function ping() {
  const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  try {
    const r = await fetch(url + '/api/health', { signal: AbortSignal.timeout(15000) });
    ok++;
    if (r.status !== 200) console.log(`[${t}] 状态 ${r.status}`);
    else if (ok % 10 === 1) console.log(`[${t}] 保活中 ok=${ok} fail=${fail}`);
  } catch (e) {
    fail++;
    console.log(`[${t}] 失败 ${fail} 次：${e.message}`);
  }
}
ping();
setInterval(ping, 50000);

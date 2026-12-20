// 临时验证：只发图、不打字时，客服是否只确认收到并请用户补文字
import fs from 'node:fs';

const png = fs.readFileSync(new URL('./sample-error.png', import.meta.url));
const b64 = 'data:image/png;base64,' + png.toString('base64');

async function ask(content) {
  const r = await fetch('http://127.0.0.1:8899/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content }] }),
  });
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('event-stream')) {
    console.log('非流式响应', r.status, await r.text());
    return;
  }
  const raw = await r.text();
  let out = '';
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    const data = line.slice(6).trim();
    if (data === '[DONE]') break;
    try { const j = JSON.parse(data); if (j.delta) out += j.delta; } catch {}
  }
  console.log('---- 只发图 ----\n' + out);
}

await ask([{ type: 'image_url', image_url: { url: b64, detail: 'high' } }]);

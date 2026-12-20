// 测每一轮的请求体 / 响应体到底多大
const BASE = process.env.LAB_BASE || 'http://127.0.0.1:8899';

// 造一张"假截图"：约 200KB 的 base64
const fakeImg = 'data:image/jpeg;base64,' + Buffer.alloc(150 * 1024, 7).toString('base64');

async function turn(label, messages) {
  const body = JSON.stringify({ messages, session: 'size-test' });
  const r = await fetch(BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(60000),
  });
  const reader = r.body.getReader();
  let respBytes = 0, text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    respBytes += value.length;
    const s = new TextDecoder().decode(value);
    for (const line of s.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      if (d === '[DONE]') continue;
      try { const j = JSON.parse(d); if (j.delta) text += j.delta; } catch {}
    }
  }
  console.log(`${label}`);
  console.log(`  请求体  ${(body.length / 1024).toFixed(1)} KB`);
  console.log(`  响应体  ${(respBytes / 1024).toFixed(1)} KB（含 SSE 包装）`);
  console.log(`  纯文字  ${(text.length / 1024).toFixed(1)} KB　→ 包装开销 ${(((respBytes / text.length) - 1) * 100).toFixed(0)}%`);
  return { body, resp: respBytes, text };
}

console.log('=== 第 1 轮：纯文字 ===');
const t1 = await turn('纯文字', [{ role: 'user', content: '我装不上' }]);

console.log('\n=== 第 2 轮：带一张截图（约 200KB base64）===');
const t2 = await turn('截图', [
  { role: 'user', content: '我装不上' },
  { role: 'assistant', content: '好，铃明白了。' },
  { role: 'user', content: [{ type: 'text', text: '这是报错' }, { type: 'image_url', image_url: { url: fakeImg } }] },
]);

console.log('\n=== 页面本身 ===');
const page = await fetch(BASE + '/');
const html = await page.text();
console.log(`  index.html 原始 ${(html.length / 1024).toFixed(1)} KB`);

// 测分享接口：发一段对话 → 拿到链接 → 打开链接验证页面
const BASE = process.env.LAB_BASE || 'http://127.0.0.1:8899';

const payload = {
  session: 'share-test',
  messages: [
    { role: 'user', text: '我装不上，双击没反应' },
    { role: 'ai', text: '好，铃明白了。先确认一下：您下的是 .zip 压缩包还是 .exe 安装包？' },
    { role: 'user', text: 'zip 的' },
    { role: 'ai', text: '那正常，zip 不能双击运行。您解压后放进 PS 的 plugins 文件夹就行。' },
  ],
};

const r = await fetch(BASE + '/api/share', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
  signal: AbortSignal.timeout(20000),
});
const j = await r.json();
console.log('创建分享:', r.status, JSON.stringify(j));
if (!j.ok) process.exit(1);

const page = await fetch(BASE + j.path, { signal: AbortSignal.timeout(20000) });
const html = await page.text();
console.log('\n打开分享页:', page.status, html.length, 'bytes');
console.log('含用户消息:', html.includes('双击没反应'));
console.log('含 AI 回复:', html.includes('铃明白了'));
console.log('只读标记:', html.includes('只读'));

// 越权/畸形 id
for (const bad of ['/s/../../etc/passwd', '/s/zzzzzzzzzzzz', '/s/abcd']) {
  const b = await fetch(BASE + bad, { signal: AbortSignal.timeout(15000) });
  console.log('异常路径', bad, '->', b.status);
}

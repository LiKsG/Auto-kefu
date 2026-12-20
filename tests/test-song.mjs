// 点歌自测：① 第一次要 → 开场小助手腔 + 歌词原文 + 收尾；② 同一场对话第二次要 → 「唱过了」
import fs from 'node:fs';

const KB = fs.readFileSync(new URL('../data/knowledge.md', import.meta.url), 'utf8');
const lyrics = (KB.match(/<!--SONG-LYRICS-->([\s\S]*?)<!--\/SONG-LYRICS-->/) || [])[1]?.trim();
if (!lyrics) { console.error('知识库里找不到 SONG-LYRICS 标记'); process.exit(1); }
const OPEN = '唱就唱，本助手还怕人听不成 (｡•̀ᴗ-)✧';
const CLOSE = '……就这一首，您可别嫌难听。';
const AGAIN = '唱过了，本助手不唱第二遍 (￣^￣)ゞ\n您插件那边怎么样？卡在哪一步了？';

async function ask(q, { sid = '', history = [] } = {}) {
  const r = await fetch('http://127.0.0.1:8899/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: sid, messages: [...history, { role: 'user', content: q }] }),
  });
  const raw = await r.text();
  let out = '';
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const d = line.slice(5).trim();
    if (d === '[DONE]') continue;
    try { const j = JSON.parse(d); if (j.delta) out += j.delta; } catch {}
  }
  return { status: r.status, out: out.trim() };
}

const check = (name, ok, extra = '') => console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`);
const sid = 'test-song-' + Date.now();

// ① 第一次：开场 + 歌词 + 收尾
const first = await ask('唱首歌', { sid });
const want1 = `${OPEN}\n\n${lyrics}\n\n${CLOSE}`;
console.log('\n--- 第一次「唱首歌」---\n' + first.out);
check('第一次内容 = 开场 + 歌词原文 + 收尾', first.out === want1, `${first.out.length} 字`);

// ② 同一场对话、前端没带历史（靠服务端内存）→ 唱过了
const second = await ask('再唱一个', { sid });
console.log('\n--- 第二次「再唱一个」（无历史）---\n' + second.out);
check('第二次回「唱过了」且不重复歌词', second.out === AGAIN && !second.out.includes('昨日一去不复回'));

// ③ 同一场对话、前端带了历史（歌词在历史里）→ 唱过了
const third = await ask('换一首歌', {
  sid,
  history: [
    { role: 'user', content: '唱首歌' },
    { role: 'assistant', content: want1 },
  ],
});
console.log('\n--- 第三次「换一首歌」（带历史）---\n' + third.out);
check('带历史时也一样回「唱过了」', third.out === AGAIN);

// ④ 新开一场 → 又能唱一次
const fresh = await ask('给我唱个歌', { sid: 'test-song-fresh-' + Date.now() });
check('新会话可以再唱一次', fresh.out === want1);

// ⑤ 不误伤业务问题
for (const q of ['云端版多少钱', '来一个体验卡怎么弄']) {
  const r = await ask(q, { sid: 'test-biz-' + Date.now() });
  check(`业务问题「${q}」没被当点歌`, !r.out.includes('昨日一去不复回') && r.out.length > 10, `${r.out.length} 字`);
}

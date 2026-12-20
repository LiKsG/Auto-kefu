#!/usr/bin/env node
// tools/test-kb-api.mjs — 知识库 API 回归测试
//
// 用法（先起一个测试实例，别打正式站）：
//   $env:PORT='8903'; $env:ADMIN_PORT='8790'; node server.mjs
//   $env:KB_BASE='http://127.0.0.1:8903'
//   $env:KB_KEY='<正常 Key>'
//   $env:KB_LOWKEY='<每分钟 3 次的测试 Key>'
//   node tools/test-kb-api.mjs
//
// 覆盖：探活 / 鉴权 / 目录 / 章节 / 检索 / 问答（非流式 + 流式）/ 导出 / 用量 /
//       404 / 405 / CORS 预检 / 400 / 413 / 限流 429

const BASE = (process.env.KB_BASE || 'http://127.0.0.1:8903').replace(/\/$/, '');
const KEY = process.env.KB_KEY || '';
const LOWKEY = process.env.KB_LOWKEY || '';

let pass = 0;
let fail = 0;
const failures = [];

function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✅ ${name}${extra ? '  ' + extra : ''}`); }
  else { fail++; failures.push(name + (extra ? '  ' + extra : '')); console.log(`  ❌ ${name}${extra ? '  ' + extra : ''}`); }
}

async function call(path, { method = 'GET', key = KEY, body, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (key) h.Authorization = `Bearer ${key}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method,
    headers: h,
    body: raw !== undefined ? raw : (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { res, text, json };
}

console.log(`\n知识库 API 回归测试 → ${BASE}\n`);

// 1. 探活（免鉴权）
{
  const r = await call('/v1/kb/health', { key: '' });
  ok('health 返回 200', r.res.status === 200);
  ok('health ok=true 且有章节数', r.json?.ok === true && r.json?.kb?.sections > 50, `sections=${r.json?.kb?.sections}`);
  ok('health 有 CORS 头', r.res.headers.get('access-control-allow-origin') === '*');
}

// 2. 根路径
{
  const r = await call('/v1/kb', { key: '' });
  ok('GET /v1/kb 200 且列出接口', r.res.status === 200 && Array.isArray(r.json?.endpoints));
}

// 3. 鉴权
{
  const r = await call('/v1/kb/sections', { key: '' });
  ok('无 Key → 401 missing_key', r.res.status === 401 && r.json?.error?.code === 'missing_key');
  const r2 = await call('/v1/kb/sections', { key: 'kb_thisisnotarealkey123456' });
  ok('错 Key → 401 invalid_key', r2.res.status === 401 && r2.json?.error?.code === 'invalid_key');
}

// 4. 目录 + 章节
let firstSection = null;
{
  const r = await call('/v1/kb/sections');
  ok('sections 200', r.res.status === 200);
  ok('sections 数量 > 50', r.json?.count > 50, `count=${r.json?.count}`);
  firstSection = r.json?.sections?.[0];
  ok('sections 字段齐全', !!(firstSection?.id && firstSection?.title && Array.isArray(firstSection?.path) && firstSection?.chars >= 0));
}
{
  const r = await call('/v1/kb/section/' + encodeURIComponent(firstSection.id));
  ok('section 200 且取到正文', r.res.status === 200 && typeof r.json?.section?.text === 'string');
  const r2 = await call('/v1/kb/section/sec_notexist');
  ok('不存在的章节 → 404', r2.res.status === 404 && r2.json?.error?.code === 'section_not_found');
}

// 5. 检索
{
  const r = await call('/v1/kb/search', { method: 'POST', body: { query: '云端版多少钱', top_k: 5 } });
  ok('search 200', r.res.status === 200);
  ok('search 有结果', r.json?.count > 0, `count=${r.json?.count}`);
  const joined = (r.json?.results || []).map((x) => x.snippet).join('\n');
  ok('search 结果里能搜到价格数字', /111|222/.test(joined));
  ok('search 结果结构完整', (r.json?.results || []).every((x) => x.id && x.title && typeof x.score === 'number' && typeof x.snippet === 'string'));

  const r2 = await call('/v1/kb/search', { method: 'POST', body: { query: 'ERR_FILE_NOT_FOUND', top_k: 3 } });
  ok('search 英文报错也能搜', r2.json?.count > 0, `count=${r2.json?.count}`);

  const r3 = await call('/v1/kb/search', { method: 'POST', body: {} });
  ok('缺 query → 400', r3.res.status === 400 && r3.json?.error?.code === 'missing_query');
}

// 6. 问答（真实模型，慢一点）
{
  const r = await call('/v1/kb/ask', { method: 'POST', body: { question: '云端版多少钱？' } });
  ok('ask 200', r.res.status === 200, `${(r.res.headers.get('content-type') || '').split(';')[0]}`);
  ok('ask 有答案', typeof r.json?.answer === 'string' && r.json.answer.length > 10, `len=${r.json?.answer?.length}`);
  ok('ask 答案带价格', /111/.test(r.json?.answer || ''));
  ok('ask 带 sources', Array.isArray(r.json?.sources) && r.json.sources.length > 0);
  ok('ask 带 usage', typeof r.json?.usage?.prompt_tokens === 'number' && r.json.usage.prompt_tokens > 0);
}
{
  const res = await fetch(BASE + '/v1/kb/ask', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ question: 'PS 2023 能装吗？', stream: true }),
  });
  const text = await res.text();
  ok('ask 流式 200', res.status === 200 && /text\/event-stream/.test(res.headers.get('content-type') || ''));
  ok('流式先给 sources', text.includes('"type":"sources"'));
  ok('流式有 delta', text.includes('"type":"delta"'));
  ok('流式有 done + [DONE]', text.includes('"type":"done"') && text.includes('[DONE]'));
}

// 7. 导出 + 用量
{
  const r = await call('/v1/kb/export');
  ok('export md 200 且够长', r.res.status === 200 && r.text.length > 60000, `chars=${r.text.length}`);
  ok('export 是 markdown', /text\/markdown/.test(r.res.headers.get('content-type') || ''));
  const r2 = await call('/v1/kb/export?format=json');
  ok('export json 200', r2.res.status === 200 && Array.isArray(r2.json?.sections));
}
{
  const r = await call('/v1/kb/usage');
  ok('usage 200', r.res.status === 200 && r.json?.ok === true);
  ok('usage 有今天的调用数', typeof r.json?.today?.calls === 'number' && r.json.today.calls > 0);
  ok('usage 有限额信息', typeof r.json?.limits?.per_min === 'number');
}

// 8. 杂项
{
  const r = await call('/v1/kb/ask');
  ok('GET /ask → 405', r.res.status === 405 && r.json?.error?.code === 'method_not_allowed');

  const opt = await fetch(BASE + '/v1/kb/search', {
    method: 'OPTIONS',
    headers: { Origin: 'https://partner.example.com', 'Access-Control-Request-Method': 'POST' },
  });
  ok('OPTIONS 预检 204', opt.status === 204);
  ok('预检允许 Authorization 头', /authorization/i.test(opt.headers.get('access-control-allow-headers') || ''));

  const bad = await call('/v1/kb/search', { method: 'POST', raw: '{not json' });
  ok('非法 JSON → 400', bad.res.status === 400 && bad.json?.error?.code === 'invalid_json');

  const big = await call('/v1/kb/search', { method: 'POST', raw: JSON.stringify({ query: 'x'.repeat(300 * 1024) }) });
  ok('超大请求体 → 413', big.res.status === 413 && big.json?.error?.code === 'body_too_large');
}

// 9. 限流（低频 Key：每分钟 3 次）
if (LOWKEY) {
  let last = null;
  for (let i = 0; i < 4; i++) last = await call('/v1/kb/sections', { key: LOWKEY });
  ok('低频 Key 第 4 次 → 429 rate_limited', last.res.status === 429 && last.json?.error?.code === 'rate_limited', `status=${last.res.status}`);
  ok('429 带 Retry-After', !!last.res.headers.get('retry-after'));
} else {
  console.log('  ⚠ 没给 KB_LOWKEY，跳过限流测试');
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log('\n失败项：');
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}

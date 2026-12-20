// 工作台「知识库缺口」页签自测（jsdom，无浏览器、不连服务器）
// 用法：node tools/test-workbench-gaps.mjs
// jsdom 从 tools/tmp/domtest/node_modules 里取；找不到就 SKIP（退出码 2），先在那个目录 npm i jsdom。
//
// 验的是真页面 site/workbench.html 里的真脚本：页签存在、列表能渲染、四个按钮、状态切换会调接口、
// 「打开这段对话」能跳回接待台（找得到 / 找不到两种）、角标两个地方同一个数、轮询变多会重拉。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const PAGE = path.join(ROOT, 'web', 'workbench.html');
const html = fs.readFileSync(PAGE, 'utf8');

let JSDOM = null;
for (const base of [path.join(ROOT, 'tools/tmp/domtest/package.json'), path.join(ROOT, 'package.json')]) {
  if (!fs.existsSync(base)) continue;
  try { ({ JSDOM } = createRequire(base)('jsdom')); break; } catch (e) { /* 换下一个位置 */ }
}
if (!JSDOM) { console.log('SKIP 找不到 jsdom（先在 tools/tmp/domtest 里 npm i jsdom）'); process.exit(2); }

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name, extra); } else { fail++; console.log('FAIL', name, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const now = new Date().toISOString();
const THREADS = [
  { key: 'sid:gap-sid-1', sid: 'gap-sid-1', ip: '1.2.3.4', device: 'dev-1', firstT: now, lastT: now, firstQ: 'Mac 装完插件打不开面板', lastQ: 'Mac 装完插件打不开面板', turns: 1, uid: 'anon:abc', uidLabel: '匿名 abc', uidKind: 'anon', needReply: true, readAt: '', note: '', tags: [] },
  { key: 'sid:other-2', sid: 'other-2', ip: '5.6.7.8', device: 'dev-2', firstT: now, lastT: now, firstQ: '多少钱', lastQ: '多少钱', turns: 1, uid: 'anon:def', uidLabel: '匿名 def', uidKind: 'anon', needReply: false, readAt: '', note: '', tags: [] },
];
const state = {
  gaps: [
    { gkey: 'aaaa1111', q: 'Mac 装完插件打不开面板', answer: '这个本助手没把握。', count: 3, lastAt: now, score: 1, sid: 'gap-sid-1', state: 'open', note: '' },
    { gkey: 'bbbb2222', q: '能不能开发票', answer: '库里没写，不确定。', count: 1, lastAt: now, score: 0, sid: 'no-such-sid', state: 'resolved', note: '已补口径' },
    { gkey: 'cccc3333', q: '老用户回归怎么算', answer: '没把握。', count: 2, lastAt: now, score: 0, sid: '', state: 'ignored', note: '' },
  ],
  calls: [], lastState: null, copied: '', listCalls: 0,
};
const openCount = () => state.gaps.filter((g) => g.state === 'open').length;
const json = (obj, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => obj, text: async () => JSON.stringify(obj) });
const fetchStub = async (url, opt = {}) => {
  const u = String(url); const method = (opt.method || 'GET').toUpperCase();
  state.calls.push(method + ' ' + u.split('?')[0]);
  if (u.startsWith('/api/admin/session')) return json({ ok: true, admin: true });
  if (u.startsWith('/api/admin/threads')) return json({ ok: true, rev: 'r1', threads: THREADS, suspectCount: 0, contacts: [] });
  if (u.startsWith('/api/admin/thread')) return json({ ok: true, sid: 'gap-sid-1', msgs: [{ t: now, q: 'Mac 装完插件打不开面板', a: '这个本助手没把握。' }], takeover: null });
  if (u.startsWith('/api/admin/profile')) return json({ ok: true, key: 'sid:gap-sid-1', ip: '1.2.3.4', ipHistory: [], history: [] });
  if (u.startsWith('/api/admin/days')) return json({ days: [] });
  if (u.startsWith('/api/admin/audit')) return json({ items: [] });
  if (u.startsWith('/api/admin/state')) return json({ ok: true });
  if (u.startsWith('/api/admin/gaps/state') && method === 'POST') {
    const b = JSON.parse(opt.body || '{}');
    state.lastState = b;
    const it = state.gaps.find((g) => g.gkey === b.gkey); if (it) it.state = b.status;
    return json({ ok: true, gkey: b.gkey, status: b.status, open: openCount() });
  }
  if (u.startsWith('/api/admin/gaps')) {
    const st = new URL(u, 'http://x').searchParams.get('status') || 'open';
    if (st === 'all') state.listCalls++;
    const items = st === 'all' ? state.gaps : state.gaps.filter((g) => g.state === st);
    return json({ ok: true, days: 120, status: st, open: openCount(), count: items.length, items });
  }
  return json({ error: 'unexpected ' + u }, 404);
};

const dom = new JSDOM(html, {
  url: 'http://127.0.0.1:8785/workbench.html',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  beforeParse(window) {
    window.fetch = fetchStub;
    window.matchMedia = () => ({ matches: false });
  },
});
const w = dom.window, d = w.document;
const ev = (expr) => w.eval(expr);
const click = async (sel, ms = 250) => { const el = d.querySelector(sel); if (!el) throw new Error('找不到 ' + sel); el.click(); await sleep(ms); };
await sleep(900);

console.log('\n=== 1. 页签和入口 ===');
const tabs = [...d.querySelectorAll('#tabs .tab')].map((b) => b.dataset.tab);
ok('页签存在', tabs.includes('gaps'), tabs.join(','));
ok('放在「审计」旁边', tabs.indexOf('gaps') === tabs.indexOf('audit') + 1);
ok('有 #page-gaps', !!d.getElementById('page-gaps'));
ok('顶栏不再有重复的「知识库缺口」入口（2026-12-05 老板要求精简）', d.getElementById('btn-gaps') === null && d.getElementById('gap-n') === null);
ok('页签里有「独立网页 ↗」', !!d.querySelector('#page-gaps a[href="/gaps.html"][target="_blank"]'));
ok('页签里有「刷新」按钮', !!d.getElementById('gaps-refresh'));
ok('页签角标显示未处理数', d.getElementById('tab-gap-n').textContent === '1' && d.getElementById('tab-gap-n').hidden === false,
  'tab-gap-n=' + d.getElementById('tab-gap-n').textContent);

console.log('\n=== 2. 打开页签 → 列表渲染 ===');
const before = state.listCalls;
await click('.tab[data-tab="gaps"]', 400);
ok('切到缺口页', d.getElementById('page-gaps').classList.contains('on') && ev('S.tab') === 'gaps');
ok('打开时加载一次', state.listCalls === before + 1, 'listCalls=' + state.listCalls);
const cards = () => [...d.querySelectorAll('#gaps-list .gp-card')];
ok('默认只显示未处理', cards().length === 1);
const c0 = cards()[0];
ok('卡片显示问题', c0.querySelector('.gp-q').textContent === 'Mac 装完插件打不开面板');
ok('卡片显示状态 / 次数 / 时间 / 匹配 / 会话前 8 位', /待处理/.test(c0.querySelector('.gp-pill').textContent) && /问\s*3\s*次/.test(c0.textContent) && /最近/.test(c0.textContent) && /知识库最高匹配\s*1/.test(c0.textContent) && /会话\s*gap-sid-/.test(c0.textContent));
ok('能展开看 AI 当时的回答', !!c0.querySelector('details summary') && /这个本助手没把握/.test(c0.querySelector('.gp-answer').textContent));
ok('四个按钮：已处理 / 忽略 / 打开这段对话 / 复制问题', !!c0.querySelector('[data-gap-act="resolved"]') && !!c0.querySelector('[data-gap-act="ignored"]') && !!c0.querySelector('[data-gap-open]') && !!c0.querySelector('[data-copy]'));
ok('「打开这段对话」是按钮，不另开窗口', d.querySelector('#gaps-list [data-gap-open]').tagName === 'BUTTON' && !d.querySelector('#gaps-list a[target="_blank"]'));
ok('四个筛选带数量', d.getElementById('gaps-n-open').textContent.trim() === '1' && d.getElementById('gaps-n-resolved').textContent.trim() === '1' && d.getElementById('gaps-n-ignored').textContent.trim() === '1' && d.getElementById('gaps-n-all').textContent.trim() === '3');

console.log('\n=== 3. 复制问题 ===');
w.navigator.clipboard = { writeText: async (s) => { state.copied = s; } };
await click('#gaps-list [data-copy]');
ok('点「复制问题」把问题复制走', state.copied === 'Mac 装完插件打不开面板', state.copied);

console.log('\n=== 4. 状态切换会调接口 ===');
await click('#gaps-list [data-gap-act="resolved"]', 400);
ok('点「已处理」→ POST gaps/state resolved', state.lastState && state.lastState.gkey === 'aaaa1111' && state.lastState.status === 'resolved', JSON.stringify(state.lastState));
ok('处理完未处理列表空了，角标清零', cards().length === 0 && /这里没有待处理的知识库缺口/.test(d.getElementById('gaps-list').textContent) && d.getElementById('tab-gap-n').hidden === true);
await click('#gaps-filters [data-status="resolved"]');
ok('切「已处理」看到刚处理那条（连同本来就已处理的共 2 条），带「重新打开」', cards().length === 2 && cards()[0].querySelector('.gp-q').textContent === 'Mac 装完插件打不开面板' && !!cards()[0].querySelector('[data-gap-act="open"]'));
await click('#gaps-list [data-gap-act="open"]', 400);
ok('点「重新打开」→ POST gaps/state open', state.lastState && state.lastState.gkey === 'aaaa1111' && state.lastState.status === 'open', JSON.stringify(state.lastState));
ok('角标回到 1', d.getElementById('tab-gap-n').textContent === '1');
await click('#gaps-filters [data-status="all"]');
ok('切「全部」看到 3 条', cards().length === 3);
await click('#gaps-list .gp-card [data-gap-act="ignored"]', 400);
ok('点「忽略」→ POST gaps/state ignored', state.lastState && state.lastState.gkey === 'aaaa1111' && state.lastState.status === 'ignored', JSON.stringify(state.lastState));

console.log('\n=== 5. 搜索 ===');
const q = d.getElementById('gaps-q');
q.value = '发票'; q.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(120);
ok('搜「发票」只剩 1 条', cards().length === 1 && cards()[0].querySelector('.gp-q').textContent === '能不能开发票' && /筛选后/.test(d.getElementById('gaps-count').textContent));
q.value = ''; q.dispatchEvent(new w.Event('input', { bubbles: true })); await sleep(120);
ok('清空搜索恢复 3 条', cards().length === 3);

console.log('\n=== 6. 打开这段对话（找得到，按手机宽度 390） ===');
Object.defineProperty(w, 'innerWidth', { value: 390, configurable: true });
const cardA = cards().find((c) => c.querySelector('.gp-q').textContent === 'Mac 装完插件打不开面板');
cardA.querySelector('[data-gap-open]').click(); await sleep(500);
ok('跳回接待台', ev('S.tab') === 'reception' && d.getElementById('page-reception').classList.contains('on') && !d.getElementById('page-gaps').classList.contains('on'));
ok('选中了缺口对应的那段会话', ev('S.selected') === 'sid:gap-sid-1' && !!d.querySelector('#threads .thread-item.on[data-key="sid:gap-sid-1"]'), 'selected=' + ev('S.selected'));
ok('手机宽度下直接进会话详情（mobile-detail）', d.body.classList.contains('mobile-detail'));
ok('没把问题塞进搜索框（找得到就不塞）', d.getElementById('search').value === '' && ev('S.q') === '');

console.log('\n=== 7. 打开这段对话（找不到，按手机宽度 390） ===');
await click('.tab[data-tab="gaps"]', 300);
const cardB = cards().find((c) => c.querySelector('.gp-q').textContent === '能不能开发票');
cardB.querySelector('[data-gap-open]').click(); await sleep(600);
ok('还是跳回接待台，不另开窗口', ev('S.tab') === 'reception' && d.getElementById('page-reception').classList.contains('on'));
ok('手机宽度下停在会话列表（不留在详情）', !d.body.classList.contains('mobile-detail'));
ok('把问题填进搜索框', d.getElementById('search').value === '能不能开发票' && ev('S.q') === '能不能开发票');
Object.defineProperty(w, 'innerWidth', { value: 1024, configurable: true });

console.log('\n=== 8. 轮询发现未处理变多、且人就在这个页签 → 重拉 ===');
await click('.tab[data-tab="gaps"]', 300);
await click('#gaps-filters [data-status="open"]');
const n0 = cards().length, l0 = state.listCalls;
state.gaps.push({ gkey: 'dddd4444', q: '新冒出来的问题', answer: '没把握。', count: 1, lastAt: now, score: 0, sid: '', state: 'open', note: '' });
await ev('refreshGapCount(true)'); await sleep(500);
ok('列表自动多了一条', cards().length === n0 + 1 && state.listCalls === l0 + 1, cards().length + ' 条 / listCalls ' + l0 + '→' + state.listCalls);
ok('页签角标同步更新', d.getElementById('tab-gap-n').textContent === String(openCount()));
await click('#gaps-refresh', 400);
ok('「刷新」按钮手动重拉', state.listCalls === l0 + 2);

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
w.close();
process.exit(fail ? 1 : 0);

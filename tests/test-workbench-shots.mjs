// 工作台「客户截图」渲染自测（无浏览器）：
// 把 site/workbench.html 里的内联脚本抽出来，在最小 DOM 桩里真跑一遍 renderChat，
// 断言：截图先给占位按钮（不自动取图）、点一下才换成 <img>、占位文字「[用户发了一张截图]」被去掉、
//       AI 识图描述显示在截图旁边、过期的图给提示、大图能开能关。
// 2026-12-05 行为变了：原来滚到就自动请求 /api/admin/img（loading=lazy），现在点一下才加载。
// 用法：node tools/test-workbench-shots.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PAGE = path.join(ROOT, 'web', 'workbench.html');
const html = fs.readFileSync(PAGE, 'utf8');

const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.log('FAIL 找不到内联脚本'); process.exit(1); }
const code = m[1];

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name, extra); } else { fail++; console.log('FAIL', name, extra); } };

/* ---- 最小 DOM 桩 ---- */
function el(tag = 'div') {
  const e = {
    tagName: String(tag).toUpperCase(), innerHTML: '', textContent: '', value: '', src: '', href: '',
    style: {}, dataset: {}, hidden: false, disabled: false, scrollTop: 0, scrollHeight: 0,
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, f) { if (f === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else { f ? this._s.add(c) : this._s.delete(c); } },
      contains(c) { return this._s.has(c); },
    },
    addEventListener() {}, removeEventListener() {}, focus() {},
    setAttribute() {}, removeAttribute(k) { this[k] = ''; },
    querySelector() { return null; }, querySelectorAll() { return []; }, closest() { return null; },
    appendChild() {}, replaceWith() {},
  };
  return e;
}
const cache = new Map();
const shotImg = el('img'), shotOpen = el('a');
const shotbox = Object.assign(el('div'), {
  querySelector(sel) { return sel === 'img' ? shotImg : sel === '[data-shot-open]' ? shotOpen : null; },
});
const document = {
  hidden: false, body: el('body'), documentElement: el('html'),
  querySelector(sel) {
    if (sel === '#shotbox') return shotbox;
    if (!cache.has(sel)) cache.set(sel, el());
    return cache.get(sel);
  },
  querySelectorAll() { return []; },
  getElementById(id) { return this.querySelector('#' + id); },
  createElement(t) { return el(t); },
  addEventListener() {},
};
const window = { innerWidth: 1440 };
const location = { search: '' };
const navigator = {};
const fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });

/* ---- 跑真脚本 ---- */
let app;
try {
  app = new Function('window', 'document', 'location', 'navigator', 'fetch', 'Notification',
    code + '\n;return { S, renderChat, mapThread, threadCard, shotsHtml, loadShot, imgDescHtml, openShot, closeShot, copyConversation, SHOT_PLACEHOLDER };'
  )(window, document, location, navigator, fetch, undefined);
  ok('内联脚本语法/首次执行无异常', true);
} catch (e) {
  ok('内联脚本语法/首次执行无异常', false, e.message);
  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  process.exit(1);
}
const { S, renderChat, mapThread, threadCard, loadShot, openShot, closeShot } = app;

/* ---- 造一条带截图的会话，按真实接口回来的形状 ---- */
const t = mapThread({
  key: 'sid:42bba555', sid: '42bba555-060e-47f2-8b7e-8bae40a374a3', ip: '203.0.113.18', device: '6f80d669',
  firstT: '2026-12-02T01:32:48.183Z', lastT: '2026-12-02T03:06:52.940Z',
  firstQ: '这是什么意思 [用户发了一张截图]', lastQ: '[用户发了一张截图]',
  turns: 2, uid: 'anon:b96decc7', uidLabel: '匿名 b96dec', uidKind: 'anon', needReply: true,
});
t.msgs = [
  { role: 'user', text: '这是什么意思 [用户发了一张截图]', at: '2026-12-02T01:32:48.183Z', imgs: ['2026-12-02/42bba555-8-0.jpg'], imgkb: [212], imgdesc: '' },
  { role: 'ai', text: '嗯？先别急，本助手看明白了。', at: '2026-12-02T01:32:48.183Z' },
  { role: 'user', text: '[用户发了一张截图]', at: '2026-12-02T02:07:00.000Z', imgs: ['2026-12-02/42bba555-10-0.jpg', '2026-12-02/42bba555-12-0.jpg'], imgkb: [88, 0], imgdesc: 'Photoshop 的报错弹窗，提示「暂存盘已满」。' },
  { role: 'ai', text: '嗯，这次看清楚了。', at: '2026-12-02T03:06:52.940Z' },
];
S.threads = [t]; S.selected = t.key;
renderChat();
const out = document.querySelector('#msgs').innerHTML;

ok('截图默认是占位按钮，不自动取图', !out.includes('<img src="/api/admin/img') && out.includes('data-shot-load="2026-12-02/42bba555-8-0.jpg"') && out.includes('点开看图'));
ok('多图都给了占位按钮', out.includes('data-shot-load="2026-12-02/42bba555-10-0.jpg"') && out.includes('data-shot-load="2026-12-02/42bba555-12-0.jpg"'));
ok('占位按钮标出图片大小', out.includes('212 KB') && out.includes('88 KB'));
ok('带图的轮次不再显示占位文字', !out.includes('用户发了一张截图'));
ok('文字部分保留', out.includes('这是什么意思'));
ok('有 imgdesc 才显示 AI 描述，并标「仅供参考」', out.includes('AI 描述，仅供参考') && out.includes('Photoshop 的报错弹窗') && out.includes('点开原图核对'));
ok('AI 描述只出现一次（没描述的那轮不显示）', out.split('AI 描述，仅供参考').length === 2);

/* ---- 点一下才加载 ---- */
loadShot('2026-12-02/42bba555-8-0.jpg', null);
ok('点过的图记下来了', S.shotOpen.has('2026-12-02/42bba555-8-0.jpg'));
renderChat();
const out2 = document.querySelector('#msgs').innerHTML;
ok('点过的图渲染成 <img>', out2.includes('<img src="/api/admin/img?f=2026-12-02%2F42bba555-8-0.jpg"'));
ok('没点过的还是按钮', out2.includes('data-shot-load="2026-12-02/42bba555-10-0.jpg"') && !out2.includes('<img src="/api/admin/img?f=2026-12-02%2F42bba555-10-0.jpg"'));
ok('加载后的缩略图可点开大图（data-shot）', out2.includes('data-shot="/api/admin/img?f='));
ok('不再有 loading="lazy" 的自动加载', !out2.includes('loading="lazy"'));

/* ---- 过期的图（404）：给提示，重画后还是提示 ---- */
S.shotDead.add('2026-12-02/42bba555-12-0.jpg');
renderChat();
const out3 = document.querySelector('#msgs').innerHTML;
ok('过期的图给提示', out3.includes('这张截图已经过期') && !out3.includes('42bba555-12-0.jpg"'));

/* ---- 大图开关 ---- */
openShot('/api/admin/img?f=2026-12-02%2F42bba555-8-0.jpg');
ok('点缩略图 → 大图打开', shotbox.classList.contains('on') && shotImg.src.endsWith('42bba555-8-0.jpg'), shotImg.src);
ok('大图「原图」链接同步', String(shotOpen.href).includes('42bba555-8-0.jpg'));
closeShot();
ok('关闭大图', !shotbox.classList.contains('on') && !shotImg.src);

/* ---- 老记录（图没存下来 / 超过保留期）：占位文字要留着 ---- */
t.msgs = [{ role: 'user', text: '执行时报错 [用户发了一张截图]', at: '2026-11-01T02:00:00.000Z', imgs: [] }];
renderChat();
const out4 = document.querySelector('#msgs').innerHTML;
ok('没有图时保留占位文字（不误删）', out4.includes('执行时报错') && out4.includes('用户发了一张截图') && !out4.includes('<img'), '');
ok('列表预览标成 [截图]', threadCard(t).includes('[截图]'));
ok('列表预览不再出现原始占位', !threadCard(t).includes('用户发了一张截图'));

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);

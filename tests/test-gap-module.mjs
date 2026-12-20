// test-gap-module.mjs — kb-gap.mjs 的离线自测（不碰线上、不花 token）
//
// 跑法：node tools/test-gap-module.mjs
// 覆盖：归并键 / 判定 / 落盘归并 / 状态与重开 / 清洗 / 保留期裁剪 / 持久化。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGapTracker, gapKey } from '../kb-gap.mjs';

let passed = 0, failed = 0;
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-gap-test-'));
const dataFile = path.join(dir, 'kb-gaps.jsonl');
const stateFile = path.join(dir, 'kb-gap-state.json');
const fresh = (name) => ({
  dataFile: path.join(dir, name + '.jsonl'),
  stateFile: path.join(dir, name + '.state.json'),
});

try {
  console.log('[1] 归并键 gapKey');
  {
    ok(gapKey('多少钱？') === gapKey('多少钱'), '标点不影响归并');
    ok(gapKey('[用户发了一张截图] 多少钱') === gapKey('多少钱'), '截图标记不参与归并');
    ok(gapKey('多少钱 💰') === gapKey('多少钱'), '表情不参与归并');
    ok(gapKey('多少钱') !== gapKey('怎么安装'), '不同问题不归并');
    ok(/^[0-9a-f]{12}$/.test(gapKey('x')), '键是 12 位十六进制');
  }

  console.log('[2] 判定 gapOf / check');
  {
    const t = createGapTracker(fresh('check'));
    ok(t.check('怎么安装', '这个我没有把握，库里没写。').reason === 'model', '承认没把握 → 缺口');
    ok(t.check('怎么安装', '好的，没问题。') === null, '正常回答 → 不算缺口');
    ok(t.check('怎么安装', '好的。', true).reason === 'marker', '模型标了没写 → 缺口');
    ok(t.check('怎么安装', '   ') === null, '空回答 → 不算缺口');
    ok(t.check('怎么安装', '这个不确定。', true) !== null, '强判定时即使含不确定也记');
    const off = createGapTracker({ ...fresh('off'), offtopicRe: /只负责示例AI/ });
    ok(off.check('今天天气', '我只负责示例AI助手产品的问题。', true) === null, '跑偏题被挡 → 不算缺口');
    const withLookup = createGapTracker({ ...fresh('lookup'), lookup: () => ({ score: 0.42, topTitle: '安装' }) });
    const g = withLookup.check('怎么安装', '没把握');
    ok(g.score === 0.42 && g.topTitle === '安装', '带上知识库匹配分', JSON.stringify(g));
    const badLookup = createGapTracker({ ...fresh('badlookup'), lookup: () => { throw new Error('kb down'); } });
    const g2 = badLookup.check('怎么安装', '没把握');
    ok(g2 && g2.score === 0, '知识库读不到也照记（score=0）');
  }

  console.log('[3] 落盘与同题归并');
  {
    const notes = [];
    const t = createGapTracker({ dataFile, stateFile, notify: (ev) => notes.push(ev) });
    const g1 = t.check('怎么安装插件？', '我没把握。');
    const ev1 = t.record({ sid: 's1', turn: 1, q: '怎么安装插件？', a: '我没把握。', gap: g1 });
    ok(ev1.gkey === gapKey('怎么安装插件？') && ev1.reason === 'model', 'record 返回落盘事件');
    const g2 = t.check('怎么安装插件', '我没把握。');
    t.record({ sid: 's2', turn: 2, q: '怎么安装插件', a: '我没把握。', gap: g2 });
    const list = t.list({ status: 'all' });
    ok(list.length === 1 && list[0].count === 2, '同题（不同标点）归并，次数 +1', JSON.stringify(list));
    ok(list[0].sid === 's2' && list[0].turn === 2, '保留最新会话');
    t.record({ sid: 's3', turn: 1, q: '怎么退款', a: '我不确定。', gap: t.check('怎么退款', '我不确定。') });
    ok(t.list({ status: 'all' }).length === 2, '不同问题分条');
    ok(notes.length === 3, '每条都触发 notify');
    ok(t.openCount() === 2, 'openCount 与列表一致');
  }

  console.log('[4] 状态：已处理 / 忽略 / 重开');
  {
    const t = createGapTracker({ dataFile, stateFile });
    const key = gapKey('怎么安装插件？');
    t.setState(key, 'resolved', '补进知识库');
    let open = t.list({ status: 'open' });
    ok(!open.some((x) => x.gkey === key), '已处理 → 从 open 消失');
    let item = t.list({ status: 'all' }).find((x) => x.gkey === key);
    ok(item.state === 'resolved' && item.note === '补进知识库', '状态与备注保留');
    // 同一问题又出现 → 重新打开（隔 5ms，确保新记录晚于处理时间）
    await new Promise((r) => setTimeout(r, 5));
    t.record({ sid: 's9', turn: 3, q: '怎么安装插件', a: '我没把握。', gap: { reason: 'model', score: 0, topTitle: '' } });
    item = t.list({ status: 'all' }).find((x) => x.gkey === key);
    ok(item.state === 'open', '处理后又问 → 自动重新打开');
    t.setState(key, 'ignored');
    item = t.list({ status: 'all' }).find((x) => x.gkey === key);
    ok(item.state === 'ignored', '忽略生效');
    ok(t.list({ status: 'ignored' }).some((x) => x.gkey === key), '可按 ignored 过滤');
    t.setState(key, 'open');
    ok(t.list({ status: 'open' }).some((x) => x.gkey === key), '重新打开生效');
    ok(t.setState('../x', 'resolved') === null, '非法键 → null');
    ok(t.setState(key, 'bogus') === null, '非法状态 → null');
    // 持久化：新实例读得到状态
    t.setState(key, 'resolved', '持久化');
    const t2 = createGapTracker({ dataFile, stateFile });
    const persisted = t2.list({ status: 'all' }).find((x) => x.gkey === key);
    ok(persisted && persisted.state === 'resolved' && persisted.note === '持久化', '状态落盘，新实例可读');
  }

  console.log('[5] 清洗 / 截断');
  {
    const t = createGapTracker({ ...fresh('clean'), cleanAnswer: (a) => String(a).replace('SECRET', '').trim() });
    t.record({ q: 'x', a: 'SECRET 内容', gap: { reason: 'model', score: 0, topTitle: '' } });
    ok(t.list({ status: 'all' })[0].answer === '内容', 'cleanAnswer 生效');
    const t2 = createGapTracker(fresh('trunc'));
    const ev = t2.record({ q: 'q'.repeat(700), a: 'a'.repeat(2500), gap: { reason: 'model', score: 0, topTitle: '' } });
    ok(ev.q.length === 600, 'q 截断到 600');
    ok(ev.a.length === 2000, '回答截断到 2000');
  }

  console.log('[6] 保留期裁剪 prune');
  {
    const f = fresh('prune');
    const oldT = new Date(Date.now() - 10 * 864e5).toISOString();
    const newT = new Date().toISOString();
    const line = (t) => JSON.stringify({ t, gkey: gapKey('x'), q: 'x', a: '', reason: 'model' });
    fs.writeFileSync(f.dataFile, line(oldT) + '\n' + line(newT) + '\n', 'utf8');
    const old8 = new Date(Date.now() - 8 * 864e5);
    fs.utimesSync(f.dataFile, old8, old8);
    const t = createGapTracker({ ...f, keepDays: 7 });
    t.prune();
    const kept = fs.readFileSync(f.dataFile, 'utf8').split('\n').filter(Boolean);
    ok(kept.length === 1, '10 天前的记录被裁掉，新的留下', '剩下 ' + kept.length);
    const t2 = createGapTracker({ ...fresh('prune-none'), keepDays: 7 });
    t2.prune();
    ok(true, '没有缺口文件时 prune 不报错');
  }
} catch (e) {
  failed++;
  console.log('  ✗ 未捕获异常：' + e.message);
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 清理失败无所谓 */ }
}

console.log('\n' + (failed ? '✗ ' : '✓ ') + '通过 ' + passed + ' / ' + (passed + failed));
process.exit(failed ? 1 : 0);

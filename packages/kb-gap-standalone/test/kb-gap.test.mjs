// Offline tests for kb-gap.mjs. No network, no model calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGapTracker, gapKey } from '../kb-gap.mjs';

let passed = 0, failed = 0;
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-gap-kit-'));
const f = (n) => ({ dataFile: path.join(dir, n + '.jsonl'), stateFile: path.join(dir, n + '.state.json') });

try {
  console.log('[1] gapKey');
  ok(gapKey('多少钱？') === gapKey('多少钱'), 'punctuation does not split');
  ok(gapKey('[用户发了一张截图] 多少钱') === gapKey('多少钱'), 'screenshot marker ignored');
  ok(gapKey('多少钱') !== gapKey('怎么安装'), 'different questions stay apart');
  ok(/^[0-9a-f]{12}$/.test(gapKey('x')), 'key is 12 hex chars');

  console.log('[2] check');
  const t = createGapTracker(f('check'));
  ok(t.check('安装', '这个我没有把握，库里没写。').reason === 'model', 'uncertain answer is a gap');
  ok(t.check('安装', '好的，没问题。') === null, 'normal answer is not a gap');
  ok(t.check('安装', '好的。', true).reason === 'marker', 'forced marker is a gap');
  ok(t.check('安装', '   ') === null, 'empty answer is not a gap');
  const off = createGapTracker({ ...f('check-off'), offtopicRe: /只负责本产品/ });
  ok(off.check('天气', '我只负责本产品的问题。', true) === null, 'off-topic reply is not a gap');
  const look = createGapTracker({ ...f('check-look'), lookup: () => ({ score: 0.42, topTitle: '安装' }) });
  const g = look.check('安装', '没把握');
  ok(g.score === 0.42 && g.topTitle === '安装', 'lookup score is passed through');
  const broken = createGapTracker({ ...f('check-broken'), lookup: () => { throw new Error('kb down'); } });
  ok(broken.check('安装', '没把握').score === 0, 'broken lookup still records');

  console.log('[3] record + merge');
  const notes = [];
  const r = createGapTracker({ ...f('record'), notify: (ev) => notes.push(ev) });
  r.record({ sid: 's1', turn: 1, q: '怎么安装插件？', a: '没把握。', gap: r.check('怎么安装插件？', '没把握。'), source: 'web' });
  r.record({ sid: 's2', turn: 2, q: '怎么安装插件', a: '没把握。', gap: r.check('怎么安装插件', '没把握。') });
  let list = r.list({ status: 'all' });
  ok(list.length === 1 && list[0].count === 2, 'same question merges');
  ok(list[0].sid === 's2' && list[0].turn === 2, 'keeps latest session');
  ok(list[0].source === 'web', 'source survives');
  ok(notes.length === 2, 'notify fires on every record');
  r.record({ sid: 's3', turn: 1, q: '能开发票吗', a: '不确定。', gap: r.check('能开发票吗', '不确定。') });
  ok(r.list({ status: 'all' }).length === 2, 'different question is a new ticket');
  ok(r.openCount() === 2, 'openCount matches');

  const dNotes = [];
  const d = createGapTracker({ ...f('dedupe'), notify: (ev) => dNotes.push(ev), notifyDedupeMs: 60_000 });
  d.record({ sid: 'd1', turn: 1, q: '同一个问题', a: '没把握。', gap: { reason: 'model', score: 0, topTitle: '' } });
  d.record({ sid: 'd1', turn: 2, q: '同一个问题', a: '没把握。', gap: { reason: 'model', score: 0, topTitle: '' } });
  ok(dNotes.length === 1, 'notify dedupe suppresses repeats inside the window');
  ok(d.list({ status: 'all' })[0].count === 2, 'dedupe only affects notify, not the counter');

  console.log('[4] state + reopen');
  const st = createGapTracker(f('state'));
  const key = gapKey('怎么安装插件？');
  st.record({ sid: 's', turn: 1, q: '怎么安装插件？', a: '没把握。', gap: { reason: 'model', score: 0, topTitle: '' } });
  st.setState(key, 'resolved', '补进知识库');
  ok(!st.list({ status: 'open' }).some((x) => x.gkey === key), 'resolved leaves open list');
  let item = st.list({ status: 'all' }).find((x) => x.gkey === key);
  ok(item.state === 'resolved' && item.note === '补进知识库', 'state and note kept');
  await new Promise((res) => setTimeout(res, 5));
  st.record({ sid: 's', turn: 2, q: '怎么安装插件', a: '没把握。', gap: { reason: 'model', score: 0, topTitle: '' } });
  item = st.list({ status: 'all' }).find((x) => x.gkey === key);
  ok(item.state === 'open', 'a new occurrence reopens');
  st.setState(key, 'ignored');
  ok(st.list({ status: 'ignored' }).some((x) => x.gkey === key), 'ignored filter works');
  st.setState(key, 'open');
  ok(st.list({ status: 'open' }).some((x) => x.gkey === key), 'open again works');
  ok(st.setState('../x', 'resolved') === null, 'bad key rejected');
  ok(st.setState(key, 'nope') === null, 'bad status rejected');
  st.setState(key, 'resolved', 'persisted');
  const st2 = createGapTracker(f('state'));
  item = st2.list({ status: 'all' }).find((x) => x.gkey === key);
  ok(item && item.state === 'resolved' && item.note === 'persisted', 'state survives a new instance');

  console.log('[5] cleanup');
  const p = f('prune');
  const oldT = new Date(Date.now() - 10 * 864e5).toISOString();
  const newT = new Date().toISOString();
  const line = (t) => JSON.stringify({ t, gkey: gapKey('x'), q: 'x', a: '', reason: 'model' });
  fs.writeFileSync(p.dataFile, line(oldT) + '\n' + line(newT) + '\n', 'utf8');
  const old8 = new Date(Date.now() - 8 * 864e5);
  fs.utimesSync(p.dataFile, old8, old8);
  const pt = createGapTracker({ ...p, keepDays: 7 });
  pt.prune();
  const kept = fs.readFileSync(p.dataFile, 'utf8').split('\n').filter(Boolean);
  ok(kept.length === 1, 'old event pruned, new event kept');
  const empty = createGapTracker({ ...f('prune-empty'), keepDays: 7 });
  empty.prune();
  ok(true, 'prune on a missing file is safe');
} catch (e) {
  failed++;
  console.log('  ✗ uncaught: ' + e.message);
} finally {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}

console.log('\n' + (failed ? '✗ ' : '✓ ') + 'passed ' + passed + ' / ' + (passed + failed));
process.exit(failed ? 1 : 0);

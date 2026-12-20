// kb-gap.mjs — knowledge-base gap tracker: detect, merge, persist.
//
// Zero dependencies, Node 18+. It only does "judge + store + merge".
// Notifications, admin UI, auth and the HTTP service live elsewhere
// (see server.mjs and public/index.html in this package).
//
// Usage:
//   import { createGapTracker } from 'kb-gap-kit';
//   const gaps = createGapTracker({
//     dataFile: 'data/gaps.jsonl',
//     stateFile: 'data/state.json',
//     lookup: (q) => ({ score, topTitle }),   // optional: best KB match
//     notify: (ev) => { ... },                // optional: new-gap hook
//     offtopicRe: /.../,                      // optional: off-topic replies
//     keepDays: 120,
//   });
//   const g = gaps.check(question, answer, forced);
//   if (g) gaps.record({ sid, turn, q: question, a: answer, gap: g });
//
// Behaviour (kept stable on purpose):
//   · the same question is merged by a hash of text with spaces/punctuation/
//     symbols removed; repeated asks only increase the counter;
//   · resolved/ignored only suppress events that happened BEFORE the close
//     time; if the question shows up again it re-opens automatically;
//   · no extra model call, no extra token.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** Default phrases that mean "I am not sure / the KB does not cover it". */
export const DEFAULT_GAP_RE = /没把握|没有把握|没准信|拿不准|吃不准|不敢(?:乱猜|瞎猜|保证)|说不准|(?:知识库|库里|资料里|文档里)没(?:有)?(?:写|收录|提)|这个没有收录|不确定(?:有没有|能不能|是不是)|没法确认|无法确认/;

const MAX_ANSWER = 2000;
const MAX_Q = 600;
const MAX_TOP_TITLE = 80;
const MAX_EVENTS = 5000;

const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');

/** Stable merge key: lowercase, drop screenshot marker, spaces, punctuation and symbols. */
export function gapKey(q) {
  const raw = String(q || '');
  const norm = raw.toLowerCase()
    .replace(/\[用户发了一张截图\]/g, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .slice(0, 300);
  return sha1(norm || raw).slice(0, 12);
}

export function createGapTracker({
  dataFile,
  stateFile,
  keepDays = 120,
  gapRe = DEFAULT_GAP_RE,
  offtopicRe = null,
  lookup = null,
  notify = null,
  /** fire the notify hook at most once per gkey within this many ms; 0 = every record */
  notifyDedupeMs = 0,
  cleanAnswer = (a) => String(a || '').slice(0, MAX_ANSWER),
} = {}) {
  if (!dataFile || !stateFile) throw new Error('createGapTracker requires dataFile and stateFile');
  const keep = Math.max(7, Number(keepDays) || 120);

  const state = { resolved: {}, ignored: {} };
  try {
    const j = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    for (const k of ['resolved', 'ignored']) {
      if (j && j[k] && typeof j[k] === 'object') state[k] = j[k];
    }
  } catch { /* first run: no state file yet */ }

  function saveState() {
    try {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
    } catch (e) { console.error('[gap] state write failed:', e.message); }
  }

  // Cache by mtime/size so the admin poll does not re-read the whole file.
  // Dedupe window per gkey, so one popular unanswered question cannot flood a webhook.
  let lastNotify = new Map();

  let cache = { mtime: -1, size: -1, events: [] };
  function events() {
    let st;
    try { st = fs.statSync(dataFile); }
    catch { cache = { mtime: -1, size: -1, events: [] }; return []; }
    if (st.mtimeMs === cache.mtime && st.size === cache.size) return cache.events;
    let lines = [];
    try { lines = fs.readFileSync(dataFile, 'utf8').split('\n').filter(Boolean).slice(-MAX_EVENTS); }
    catch { return cache.events; }
    const out = [];
    for (const line of lines) {
      try {
        const j = JSON.parse(line);
        if (j && j.gkey) out.push(j);
      } catch { /* skip malformed lines */ }
    }
    cache = { mtime: st.mtimeMs, size: st.size, events: out };
    return out;
  }

  /** Judge one turn. Returns null when it is not a gap. forced = model marked "not in KB". */
  function check(question, answer, forced = false) {
    const a = String(answer || '');
    if (!a.trim()) return null;
    if (offtopicRe && offtopicRe.test(a)) return null;
    if (!forced && !gapRe.test(a)) return null;
    let score = 0, topTitle = '';
    try {
      const hit = lookup ? lookup(question) : null;
      if (hit) { score = Number(hit.score) || 0; topTitle = String(hit.topTitle || ''); }
    } catch { /* KB unavailable: still record, just without a match score */ }
    return { reason: forced ? 'marker' : 'model', score, topTitle };
  }

  /** Append one gap and fire the notify hook. Returns the stored event. */
  function record({ sid, turn, q, a, gap, source }) {
    const ev = {
      t: new Date().toISOString(),
      gkey: gapKey(q),
      sid: String(sid || '').slice(0, 64),
      turn: Number(turn) || 0,
      q: String(q || '').slice(0, MAX_Q),
      a: cleanAnswer(a),
      score: Math.round((Number(gap && gap.score) || 0) * 100) / 100,
      topTitle: String((gap && gap.topTitle) || '').slice(0, MAX_TOP_TITLE),
      reason: (gap && gap.reason) || 'model',
    };
    if (source) ev.source = String(source).slice(0, 60);
    try {
      fs.mkdirSync(path.dirname(dataFile), { recursive: true });
      fs.appendFileSync(dataFile, JSON.stringify(ev) + '\n', { encoding: 'utf8', mode: 0o600 });
    } catch (e) { console.error('[gap] append failed:', e.message); }
    try {
      if (notify) {
        const now = Date.now();
        if (!notifyDedupeMs || now - (lastNotify.get(ev.gkey) || 0) >= notifyDedupeMs) {
          if (notifyDedupeMs) {
            lastNotify.set(ev.gkey, now);
            if (lastNotify.size > 500) lastNotify = new Map([...lastNotify].slice(-200));
          }
          Promise.resolve(notify(ev)).catch((e) => console.error('[gap] notify failed:', e.message));
        }
      }
    } catch (e) { console.error('[gap] notify failed:', e.message); }
    return ev;
  }

  /** Merge events into tickets. status = open | resolved | ignored | all */
  function list({ days = 90, status = 'open' } = {}) {
    const span = Math.max(1, Math.min(365, Number(days) || 90));
    const cutoff = Date.now() - span * 864e5;
    const map = new Map();
    for (const ev of events()) {
      const at = Date.parse(ev.t);
      if (isNaN(at) || at < cutoff) continue;
      let it = map.get(ev.gkey);
      if (!it) {
        it = {
          gkey: ev.gkey, q: ev.q || '', count: 0, firstAt: ev.t, lastAt: ev.t,
          sid: ev.sid || '', turn: ev.turn || 0, reason: ev.reason || 'model',
          score: ev.score || 0, topTitle: ev.topTitle || '', answer: cleanAnswer(ev.a),
          source: ev.source || '',
        };
        map.set(ev.gkey, it);
      }
      it.count++;
      if (String(ev.t) < String(it.firstAt)) it.firstAt = ev.t;
      if (String(ev.t) >= String(it.lastAt)) {
        it.lastAt = ev.t; it.sid = ev.sid || it.sid; it.turn = ev.turn || it.turn;
        it.q = ev.q || it.q; it.answer = cleanAnswer(ev.a) || it.answer;
        it.score = ev.score || 0; it.topTitle = ev.topTitle || '';
        it.source = ev.source || it.source;
      }
    }
    const out = [];
    for (const it of map.values()) {
      const res = state.resolved[it.gkey];
      const ign = state.ignored[it.gkey];
      const closed = res || ign;
      const stillOpen = !closed || Date.parse(closed.at) < Date.parse(it.lastAt);
      it.state = stillOpen ? 'open' : (res ? 'resolved' : 'ignored');
      it.closedAt = stillOpen ? '' : closed.at;
      it.note = stillOpen ? '' : (closed.note || '');
      if (status === 'all' || status === it.state) out.push(it);
    }
    out.sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
    return out;
  }

  function openCount() {
    return list({ days: 365, status: 'open' }).length;
  }

  /** status = resolved | ignored | open. Invalid key/status returns null. */
  function setState(gkey, status, note, at = new Date().toISOString()) {
    if (!/^[0-9a-f]{6,20}$/.test(String(gkey || ''))) return null;
    if (status === 'open') {
      delete state.resolved[gkey];
      delete state.ignored[gkey];
    } else if (status === 'resolved' || status === 'ignored') {
      delete state.resolved[gkey];
      delete state.ignored[gkey];
      state[status][gkey] = { at, note: String(note || '').slice(0, 300) };
    } else {
      return null;
    }
    saveState();
    return state;
  }

  /** Drop events older than keepDays. Small files are skipped unless stale. */
  function prune() {
    try {
      const st = fs.statSync(dataFile);
      if (st.size < 2 * 1024 * 1024 && Date.now() - st.mtimeMs < 7 * 864e5) return;
      const cutoff = Date.now() - keep * 864e5;
      const kept = events().filter((e) => {
        const t = Date.parse(e.t);
        return !isNaN(t) && t >= cutoff;
      });
      fs.writeFileSync(dataFile, kept.map((e) => JSON.stringify(e)).join('\n') + (kept.length ? '\n' : ''), { encoding: 'utf8', mode: 0o600 });
      cache = { mtime: -1, size: -1, events: [] };
    } catch { /* no file yet: nothing to prune */ }
  }

  return { key: gapKey, check, record, list, setState, openCount, prune };
}

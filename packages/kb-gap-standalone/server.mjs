#!/usr/bin/env node
// server.mjs — standalone knowledge-gap service (zero dependencies, Node 18+).
//
//   ADMIN_TOKEN=... INGEST_TOKEN=... node server.mjs
//
// Defaults: 127.0.0.1:8790, data in ./data/gaps.jsonl + ./data/state.json.
// All ingested questions/answers are sanitized before they are stored.
// See .env.example and README.md for every option.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createGapTracker } from './kb-gap.mjs';
import { createSanitizer } from './sanitize.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const VERSION = '0.1.1';

// Minimal .env loader (never required; real env wins).
try {
  const txt = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }

const PORT = Number(process.env.PORT || 8790);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const DATA_FILE = path.resolve(ROOT, process.env.DATA_FILE || path.join(DATA_DIR, 'gaps.jsonl'));
const STATE_FILE = path.resolve(ROOT, process.env.STATE_FILE || path.join(DATA_DIR, 'state.json'));
const KEEP_DAYS = Math.max(7, Number(process.env.KEEP_DAYS || 120));
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const WEBHOOK_URL = process.env.WEBHOOK_URL || '';
// 同一 gkey 在这个窗口内只推一次（分钟；0 = 每次都推）。防止一个热门未答问题把对方 webhook 打爆。
const WEBHOOK_DEDUPE_MS = Math.max(0, Number(process.env.WEBHOOK_DEDUPE_MIN === undefined ? 30 : process.env.WEBHOOK_DEDUPE_MIN) || 0) * 60_000;
const NOTIFY_FAILED_FILE = path.join(DATA_DIR, 'notify-failed.jsonl');
const SESSION_TTL_MS = 12 * 3600e3;
const MAX_BODY = 128 * 1024;

let ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const generatedAdminToken = !ADMIN_TOKEN;
if (generatedAdminToken) ADMIN_TOKEN = crypto.randomBytes(16).toString('hex');
const INGEST_TOKEN = process.env.INGEST_TOKEN || '';

const sanitizer = createSanitizer({
  maskBareNumbers: process.env.SANITIZE_STRICT !== '0',
  names: String(process.env.SANITIZE_NAMES || '').split(',').map((s) => s.trim()).filter(Boolean),
});

const gaps = createGapTracker({
  dataFile: DATA_FILE,
  stateFile: STATE_FILE,
  keepDays: KEEP_DAYS,
  notifyDedupeMs: WEBHOOK_DEDUPE_MS,
  notify: notifyNewGap,
});

const sessions = new Map(); // session token -> expiresAt
const loginHits = new Map(); // ip -> timestamps
const reportHits = new Map(); // ip -> timestamps
const seenReports = new Map(); // idempotency key -> { at, gap, gkey }
const REPORT_TTL_MS = 10 * 60e3;

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest();

function safeEqual(a, b) {
  const A = sha256(a);
  const B = sha256(b);
  return crypto.timingSafeEqual(A, B);
}

/** True for loopback / private / link-local / metadata-style hosts. Literal IPs only. */
function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '::') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false; // a domain name: rebinding is out of scope without a DNS-pinned agent
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127);
}

/** Accept only a public https URL. Returns null when unsafe/invalid. */
function safeWebhookUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (isPrivateHost(u.hostname)) return null;
  return u;
}

/** Optional webhook; payload contains only the sanitized event. */
async function notifyNewGap(ev) {
  if (!WEBHOOK_URL) return;
  const url = safeWebhookUrl(WEBHOOK_URL);
  if (!url) {
    console.error('[webhook] skipped: WEBHOOK_URL must be a public https URL (loopback/private/IP-literal rejected)');
    return;
  }
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'gap.new', gap: ev }),
      redirect: 'manual', // never follow a redirect into an internal address
      signal: AbortSignal.timeout(5000),
    });
    if (r.status >= 300 && r.status < 400) throw new Error(`redirect ${r.status} (not followed)`);
    if (!r.ok) throw new Error(`http ${r.status}`);
  } catch (e) {
    console.error('[webhook] delivery failed:', e.message);
    // Keep a dead-letter line so a dropped notification is at least visible later.
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.appendFileSync(NOTIFY_FAILED_FILE, JSON.stringify({
        t: new Date().toISOString(),
        gkey: ev && ev.gkey,
        url: String(WEBHOOK_URL).slice(0, 200),
        error: e.message,
      }) + '\n', { encoding: 'utf8', mode: 0o600 });
    } catch { /* best effort */ }
  }
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xff) return xff;
  }
  return (req.socket && req.socket.remoteAddress) || '';
}

function rateLimit(map, ip, max, windowMs) {
  const now = Date.now();
  const hits = (map.get(ip) || []).filter((t) => now - t < windowMs);
  if (hits.length >= max) return false;
  hits.push(now);
  map.set(ip, hits);
  if (map.size > 5000) {
    for (const [k, v] of map) if (!v.length || now - v[v.length - 1] > windowMs) map.delete(k);
  }
  return true;
}

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

function isAdmin(req) {
  const token = getCookie(req, 'kg_session');
  if (!token) return false;
  const exp = sessions.get(token);
  if (!exp || exp < Date.now()) { sessions.delete(token); return false; }
  return true;
}

function isIngest(req) {
  if (isAdmin(req)) return true;
  if (!INGEST_TOKEN) return false;
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  return !!m && safeEqual(m[1].trim(), INGEST_TOKEN);
}

function hardenResponse(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');
}

function sendJson(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

function readJsonBody(req, limit = MAX_BODY) {
  return new Promise((resolve) => {
    let size = 0;
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.destroy(); done(null); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { done(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { done(null); }
    });
    req.on('error', () => done(null));
  });
}

function login(req, res) {
  const ip = clientIp(req) || 'unknown';
  if (!rateLimit(loginHits, ip, 5, 60_000)) return sendJson(res, 429, { error: 'too many attempts, try again in a minute' });
  return readJsonBody(req).then((body) => {
    if (!body || typeof body.token !== 'string' || !body.token) return sendJson(res, 400, { error: 'token required' });
    if (!safeEqual(body.token, ADMIN_TOKEN)) return sendJson(res, 401, { error: 'invalid token' });
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    if (sessions.size > 200) {
      const now = Date.now();
      for (const [k, v] of sessions) if (v < now) sessions.delete(k);
    }
    const secure = COOKIE_SECURE ? '; Secure' : '';
    return sendJson(res, 200, { ok: true }, {
      'Set-Cookie': `kg_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`,
    });
  });
}

function listGaps(req, res, url) {
  if (!isAdmin(req)) return sendJson(res, 401, { error: 'unauthorized' });
  const days = Math.max(1, Math.min(365, Number(url.searchParams.get('days') || 90) || 90));
  const asked = String(url.searchParams.get('status') || 'open');
  const status = ['open', 'resolved', 'ignored', 'all'].includes(asked) ? asked : 'open';
  const items = gaps.list({ days, status });
  return sendJson(res, 200, {
    ok: true, days, status,
    open: status === 'open' ? items.length : gaps.openCount(),
    count: items.length, items,
  });
}

function setGapState(req, res) {
  if (!isAdmin(req)) return sendJson(res, 401, { error: 'unauthorized' });
  return readJsonBody(req).then((body) => {
    if (!body) return sendJson(res, 400, { error: 'invalid JSON' });
    const gkey = String(body.gkey || '');
    const status = String(body.status || '');
    if (!/^[0-9a-f]{6,20}$/.test(gkey)) return sendJson(res, 400, { error: 'invalid gkey' });
    if (!['resolved', 'ignored', 'open'].includes(status)) return sendJson(res, 400, { error: 'invalid status' });
    const state = gaps.setState(gkey, status, body.note || '');
    if (!state) return sendJson(res, 400, { error: 'invalid state change' });
    return sendJson(res, 200, { ok: true, gkey, status, open: gaps.openCount() });
  });
}

/** Idempotency key for retries: caller-provided eventId wins, else sid+turn+question hash. */
function reportKey(body) {
  if (body && typeof body.eventId === 'string' && body.eventId.trim()) return 'e:' + body.eventId.trim().slice(0, 80);
  const sid = String((body && body.sid) || '').slice(0, 64);
  const turn = Number(body && body.turn) || 0;
  if (!sid || !turn) return '';
  const qh = crypto.createHash('sha256').update(String(body.q || '')).digest('hex').slice(0, 8);
  return `s:${sid}:${turn}:${qh}`;
}

function rememberReport(k, gap, gkey) {
  if (!k) return;
  const now = Date.now();
  seenReports.set(k, { at: now, gap, gkey });
  if (seenReports.size > 5000) {
    for (const [key, v] of seenReports) if (now - v.at > REPORT_TTL_MS) seenReports.delete(key);
  }
}

function reportGap(req, res) {
  if (!isIngest(req)) return sendJson(res, 403, { error: 'ingest token required' });
  const ip = clientIp(req) || 'unknown';
  if (!rateLimit(reportHits, ip, 120, 60_000)) return sendJson(res, 429, { error: 'too many reports' });
  return readJsonBody(req).then((body) => {
    if (!body || typeof body.q !== 'string' || !body.q.trim()) return sendJson(res, 400, { error: 'q required' });
    const k = reportKey(body);
    const hit = k ? seenReports.get(k) : null;
    if (hit && Date.now() - hit.at < REPORT_TTL_MS) {
      return sendJson(res, 200, { ok: true, duplicate: true, gap: hit.gap, gkey: hit.gkey });
    }
    const clean = sanitizer.event({
      q: String(body.q).slice(0, 2000),
      a: String(body.a || '').slice(0, 8000),
      sid: body.sid,
      turn: body.turn,
      source: body.source,
      reason: body.forced === true ? 'marker' : 'model',
    });
    const g = gaps.check(clean.q, clean.a, body.forced === true);
    let gkey = '';
    if (g) {
      const ev = gaps.record({ ...clean, gap: g });
      gkey = ev.gkey;
    }
    rememberReport(k, !!g, gkey);
    return sendJson(res, 200, { ok: true, gap: !!g, gkey, duplicate: false });
  });
}

function checkGap(req, res) {
  if (!isAdmin(req)) return sendJson(res, 401, { error: 'unauthorized' });
  return readJsonBody(req).then((body) => {
    if (!body || typeof body.q !== 'string' || !body.q.trim()) return sendJson(res, 400, { error: 'q required' });
    const g = gaps.check(body.q, String(body.a || ''), body.forced === true);
    return sendJson(res, 200, {
      ok: true, gap: !!g, gkey: gaps.key(body.q),
      reason: g ? g.reason : '', score: g ? g.score : 0, topTitle: g ? g.topTitle : '',
    });
  });
}

function servePage(req, res) {
  try {
    const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'));
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': html.length,
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'",
    });
    res.end(html);
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('public/index.html missing');
  }
}

const server = http.createServer((req, res) => {
  hardenResponse(res);
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) return servePage(req, res);
  if (req.method === 'GET' && pathname === '/favicon.ico') return res.writeHead(204).end();

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, service: 'kb-gap-kit', version: VERSION, open: gaps.openCount() });
  }

  if (pathname.startsWith('/api/')) {
    if (req.method === 'POST' && !String(req.headers['content-type'] || '').startsWith('application/json')) {
      return sendJson(res, 415, { error: 'content-type must be application/json' });
    }
    if (pathname === '/api/login' && req.method === 'POST') return login(req, res);
    if (pathname === '/api/logout' && req.method === 'POST') {
      const t = getCookie(req, 'kg_session');
      if (t) sessions.delete(t);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'kg_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }
    if (pathname === '/api/session' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, admin: isAdmin(req) });
    }
    if (pathname === '/api/gaps' && req.method === 'GET') return listGaps(req, res, url);
    if (pathname === '/api/gaps/state' && req.method === 'POST') return setGapState(req, res);
    if (pathname === '/api/gaps/report' && req.method === 'POST') return reportGap(req, res);
    if (pathname === '/api/gaps/check' && req.method === 'POST') return checkGap(req, res);
    return sendJson(res, 404, { error: 'not found' });
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
});

gaps.prune();

server.listen(PORT, HOST, () => {
  console.log(`\n  kb-gap-kit v${VERSION} listening on http://${HOST}:${PORT}`);
  console.log(`  data: ${DATA_FILE}`);
  console.log(`  report: POST /api/gaps/report (Authorization: Bearer <INGEST_TOKEN>)`);
  if (generatedAdminToken) {
    console.log(`\n  ADMIN_TOKEN was not set; generated for this process: ${ADMIN_TOKEN}`);
    console.log('  Put it in .env if you want it to survive a restart.\n');
  }
  if (!INGEST_TOKEN) console.log('  INGEST_TOKEN is empty: only an admin session may report gaps.\n');
  if (WEBHOOK_URL && !safeWebhookUrl(WEBHOOK_URL)) {
    console.log('  warning: WEBHOOK_URL must be a public https URL; webhook is disabled.\n');
  } else if (WEBHOOK_URL) {
    console.log(`  webhook: POST on new gap, dedupe ${WEBHOOK_DEDUPE_MS / 60_000} min\n`);
  }
  if (DATA_FILE.includes(path.sep + '.git' + path.sep)) console.log('  warning: data file is inside .git');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log('\n  shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

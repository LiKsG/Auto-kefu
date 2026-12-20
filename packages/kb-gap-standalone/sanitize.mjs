#!/usr/bin/env node
// sanitize.mjs — best-effort PII / secret scrubber for knowledge-gap records.
//
// Zero dependencies. Use it as a module before you store a gap, or as a CLI
// before you publish / export a data set:
//
//   import { createSanitizer } from 'kb-gap-kit/sanitize';
//   const scrub = createSanitizer({ names: ['张三'], maskBareNumbers: true });
//   scrub.text('QQ 12345678，邮箱 demo@example.com');
//   scrub.event({ q, a, sid, turn });
//
//   node sanitize.mjs --in raw.jsonl --out clean.jsonl
//
// It is deliberately conservative, but it is NOT a guarantee: masked text can
// still contain indirect identifiers. Review exports by hand before publishing.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { gapKey } from './kb-gap.mjs';

const PLACEHOLDER = {
  key: '[密钥]',
  token: '[令牌]',
  email: '[邮箱]',
  url: '[链接]',
  ip: '[IP]',
  phone: '[手机号]',
  idcard: '[证件号]',
  bank: '[卡号]',
  qq: '[QQ]',
  wechat: '[微信]',
  address: '[地址]',
  name: '[姓名]',
  number: '[号码]',
};

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Only mask things that really look like IPv4 (valid octets); version-like x.y.z.w also matches. */
function maskIpv4(match) {
  const parts = match.split('.');
  if (parts.length !== 4) return match;
  const ok = parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
  return ok ? PLACEHOLDER.ip : match;
}

// Order matters: secrets first, then direct identifiers, then context-based IDs,
// then the strict bare-number pass at the end.
const RULES = [
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g, to: PLACEHOLDER.key },
  { name: 'kb-key', re: /\bkb_[A-Za-z0-9_-]{16,}\b/g, to: PLACEHOLDER.key },
  { name: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g, to: PLACEHOLDER.key },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9_-]{20,}\b/g, to: PLACEHOLDER.key },
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, to: PLACEHOLDER.token },
  { name: 'email', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, to: PLACEHOLDER.email },
  { name: 'url', re: /\b(?:https?|ftp):\/\/[^\s<>"')\]}，。；、]+/gi, to: PLACEHOLDER.url },
  { name: 'ipv4', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, to: maskIpv4 },
  { name: 'ipv6', re: /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi, to: PLACEHOLDER.ip },
  { name: 'cn-mobile', re: /(?<!\d)1[3-9]\d{9}(?!\d)/g, to: PLACEHOLDER.phone },
  { name: 'cn-id', re: /(?<!\d)\d{17}[\dXx](?!\d)/g, to: PLACEHOLDER.idcard },
  { name: 'bank-card', re: /(?<!\d)\d{16,19}(?!\d)/g, to: PLACEHOLDER.bank },
  {
    name: 'qq',
    re: /((?:QQ|扣扣|企鹅)\s*[:：]?\s*)(\d{5,12})/gi,
    to: (_m, p1) => p1 + PLACEHOLDER.qq,
  },
  {
    name: 'wechat',
    re: /((?:微信|weixin|wx|vx)\s*[:：]?\s*)([A-Za-z][-_A-Za-z0-9]{5,19})/gi,
    to: (_m, p1) => p1 + PLACEHOLDER.wechat,
  },
  {
    name: 'address',
    re: /((?:地址|住址|收货地址|收件地址)\s*[:：]?\s*)([^\n，。;；]{2,80})/g,
    to: (_m, p1) => p1 + PLACEHOLDER.address,
  },
];

/** Scrub one string. Options: keepUrls, maskBareNumbers, names[], extraPatterns[] */
export function sanitizeText(input, options = {}) {
  let s = String(input == null ? '' : input);
  const names = Array.isArray(options.names) ? options.names : [];
  for (const name of names) {
    if (!name) continue;
    s = s.replace(new RegExp(escapeRe(name), 'g'), PLACEHOLDER.name);
  }
  for (const rule of Array.isArray(options.extraPatterns) ? options.extraPatterns : []) {
    if (!rule) continue;
    const re = rule.re instanceof RegExp ? rule.re : new RegExp(escapeRe(rule.re), 'g');
    s = s.replace(re, rule.to == null ? PLACEHOLDER.token : rule.to);
  }
  for (const rule of RULES) {
    if (rule.name === 'url' && options.keepUrls) continue;
    s = s.replace(rule.re, rule.to);
  }
  if (options.maskBareNumbers !== false) {
    // A standalone 5–12 digit run is usually a QQ / order / ticket number.
    s = s.replace(/(?<![\d.])\d{5,12}(?![\d.])/g, PLACEHOLDER.number);
  }
  return s;
}

function hashId(value, salt) {
  return crypto.createHash('sha256').update(String(salt || '') + String(value || '')).digest('hex').slice(0, 8);
}

function isoOrNow(value) {
  const d = new Date(value);
  return isNaN(d) ? new Date().toISOString() : d.toISOString();
}

/**
 * Scrub one gap event. Recomputes gkey from the scrubbed question so merged
 * tickets stay consistent after redaction.
 * Options: sidMode = 'drop' (default) | 'hash', salt, plus sanitizeText options.
 */
export function sanitizeEvent(ev, options = {}) {
  const e = ev && typeof ev === 'object' ? ev : {};
  const text = (v) => sanitizeText(v, options);
  const q = text(e.q);
  const a = text(e.a);
  const sidMode = options.sidMode || 'drop';
  const sid = sidMode === 'hash' && e.sid ? hashId(e.sid, options.salt) : '';
  const out = {
    t: isoOrNow(e.t),
    gkey: gapKey(q),
    sid,
    turn: Number(e.turn) || 0,
    q,
    a,
    score: Math.round((Number(e.score) || 0) * 100) / 100,
    topTitle: text(e.topTitle),
    reason: e.reason === 'marker' ? 'marker' : 'model',
  };
  if (e.source) out.source = text(String(e.source).slice(0, 60));
  return out;
}

export function createSanitizer(options = {}) {
  const opts = {
    keepUrls: false,
    maskBareNumbers: true,
    sidMode: 'drop',
    names: [],
    extraPatterns: [],
    ...options,
  };
  return {
    text: (s) => sanitizeText(s, opts),
    event: (ev) => sanitizeEvent(ev, opts),
    options: opts,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : '';
}
function has(name) {
  return process.argv.includes('--' + name);
}

function main() {
  const inFile = arg('in');
  const outFile = arg('out');
  if (!inFile || !outFile) {
    console.error('Usage: node sanitize.mjs --in raw.jsonl --out clean.jsonl [--hash-sid] [--keep-urls] [--no-mask-numbers] [--names 张三,李四]');
    process.exit(2);
  }
  let raw;
  try { raw = fs.readFileSync(inFile, 'utf8'); }
  catch (e) { console.error('Cannot read input:', e.message); process.exit(1); }

  let records = [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try { records = JSON.parse(trimmed); }
    catch (e) { console.error('Invalid JSON array:', e.message); process.exit(1); }
  } else {
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const j = JSON.parse(line);
        if (j && typeof j === 'object') records.push(j);
      } catch { /* skip malformed line */ }
    }
  }
  if (!Array.isArray(records)) records = [];

  const scrub = createSanitizer({
    maskBareNumbers: !has('no-mask-numbers'),
    keepUrls: has('keep-urls'),
    sidMode: has('hash-sid') ? 'hash' : 'drop',
    names: String(arg('names') || '').split(',').map((s) => s.trim()).filter(Boolean),
  });

  const out = [];
  for (const rec of records) out.push(JSON.stringify(scrub.event(rec)));

  try {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, out.join('\n') + (out.length ? '\n' : ''), { encoding: 'utf8', mode: 0o600 });
  } catch (e) {
    console.error('Cannot write output:', e.message);
    process.exit(1);
  }
  console.log(`read ${records.length} record(s), wrote ${out.length} sanitized record(s) -> ${outFile}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();

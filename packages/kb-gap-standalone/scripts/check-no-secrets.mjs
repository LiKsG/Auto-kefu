#!/usr/bin/env node
// check-no-secrets.mjs — scan this package before publishing.
//
//   node scripts/check-no-secrets.mjs
//   node scripts/check-no-secrets.mjs --blocklist /path/to/private-blocklist.txt
//
// Generic rules are built in (keys, PEM, literal token assignments, real emails,
// public IPs, and PII patterns outside synthetic fixtures). The optional
// blocklist adds exact strings/regexes for your own brand, domains, people or
// old passwords WITHOUT baking them into this public package. Keep that file
// outside the package and never commit it.
//
// Exit code 1 means: do not publish until every hit is reviewed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['node_modules', '.git', 'data', '.cache', 'dist']);
const TEXT_EXT = new Set(['.mjs', '.js', '.cjs', '.json', '.jsonl', '.md', '.html', '.css', '.txt', '.yml', '.yaml', '.example']);
const FIXTURE = /(^|[\\/])(examples|test)([\\/]|$)/;

function arg(name) {
  const pre = '--' + name + '=';
  const hit = process.argv.find((a) => a.startsWith(pre));
  if (hit) return hit.slice(pre.length);
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : '';
}

const ROOT = path.resolve(arg('root') || fileURLToPath(new URL('..', import.meta.url)));

const blocklistFile = arg('blocklist');
const extraRules = [];
if (blocklistFile) {
  try {
    for (const line of fs.readFileSync(blocklistFile, 'utf8').split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith('#')) continue;
      extraRules.push(new RegExp(s, 'g'));
    }
  } catch (e) {
    console.error('Cannot read blocklist:', e.message);
    process.exit(2);
  }
}

const RULES = [
  { name: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9]{20,}\b/g },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'literal-secret', re: /(?:ADMIN_TOKEN|INGEST_TOKEN|ADMIN_PASSWORD|TOTP_SECRET|PASSWORD)\s*=\s*(?!change-me|your-|process\.|crypto\.|\.\.\.|\$|\{)[^\s#]{6,}/g },
  { name: 'real-email', re: /[\w.+-]+@(?!example\.(?:com|org|net))[\w-]+(?:\.[\w-]+)+/g, skipFixtures: true },
  { name: 'public-ipv4', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, skipFixtures: true, filter: isPublicIp },
  { name: 'cn-mobile', re: /(?<!\d)1[3-9]\d{9}(?!\d)/g, skipFixtures: true },
  { name: 'cn-id-card', re: /(?<!\d)\d{17}[\dXx](?!\d)/g, skipFixtures: true },
  { name: 'bank-card', re: /(?<!\d)\d{16,19}(?!\d)/g, skipFixtures: true },
];

function isPublicIp(m) {
  const p = m.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n > 255)) return false;
  if (p[0] === 10 || p[0] === 127 || p[0] === 0) return false;
  if (p[0] === 192 && p[1] === 168) return false;
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
  if (p[0] === 169 && p[1] === 254) return false;
  return true;
}

const files = [];
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === '.cache' || ent.name === 'dist') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) { walk(full); continue; }
    if (!ent.isFile()) continue;
    if (ent.name === '.env' || ent.name.endsWith('.tgz') || ent.name.endsWith('.zip')) continue;
    if (ent.name === 'check-no-secrets.mjs') continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (!TEXT_EXT.has(ext) && ent.name !== '.gitignore' && ent.name !== '.env.example') continue;
    files.push(full);
  }
}
walk(ROOT);

let hits = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file);
  const isFixture = FIXTURE.test(file);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const rule of RULES) {
      if (rule.skipFixtures && isFixture) continue;
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line)) !== null) {
        if (rule.filter && !rule.filter(m[0])) continue;
        hits++;
        console.log(`${rel}:${i + 1}: ${rule.name}`);
        if (rule.re.lastIndex === m.index) rule.re.lastIndex++;
      }
    }
    for (let k = 0; k < extraRules.length; k++) {
      const re = extraRules[k];
      re.lastIndex = 0;
      if (re.test(line)) {
        hits++;
        console.log(`${rel}:${i + 1}: blocklist[${k + 1}]`);
      }
    }
  }
}

const forbidden = ['.env', 'data', 'admin-tokens.json', 'push-keys.json', 'kb-keys.json', 'logs'];
for (const name of forbidden) {
  if (fs.existsSync(path.join(ROOT, name))) {
    hits++;
    console.log(`[present] ${name} (must not ship)`);
  }
}

console.log(`\nscanned ${files.length} file(s), ${extraRules.length} blocklist rule(s), ${hits} hit(s)`);
process.exit(hits ? 1 : 0);

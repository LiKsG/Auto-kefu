// Offline tests for sanitize.mjs.
import { createSanitizer, sanitizeText, sanitizeEvent } from '../sanitize.mjs';
import { gapKey } from '../kb-gap.mjs';

let passed = 0, failed = 0;
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const s = (x, o) => sanitizeText(x, o);

console.log('[1] direct identifiers');
ok(s('QQ：12345678') === 'QQ：[QQ]', 'QQ context');
ok(s('微信：demo_user') === '微信：[微信]', 'WeChat context');
ok(s('电话 13800138000') === '电话 [手机号]', 'CN mobile');
ok(s('邮箱 test.user@example.com') === '邮箱 [邮箱]', 'email');
ok(s('地址：北京市朝阳区某路1号') === '地址：[地址]', 'address context');
ok(s('110101199001011234') === '[证件号]', 'CN ID card');
ok(s('6222021234567890123') === '[卡号]', 'bank card');
ok(s('192.168.1.10') === '[IP]', 'IPv4');
ok(s('27.2.0.1') === '[IP]', 'version-like x.y.z.w is masked too (safe default)');

console.log('[2] secrets and links');
ok(s('sk-demo-not-a-real-key') === '[密钥]', 'OpenAI-style key');
ok(s('ghp_demo-not-a-real-token') === '[密钥]', 'GitHub token');
ok(s('https://example.com/a?token=secret') === '[链接]', 'URL');
ok(s('https://example.com/a?token=secret', { keepUrls: true }) === 'https://example.com/a?token=secret', 'keepUrls option');
ok(s('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop') === '[令牌]', 'JWT');

console.log('[3] strict numbers');
ok(s('12345678') === '[号码]', 'bare 8-digit number');
ok(s('111') === '111', 'short price is kept');
ok(s('2026-12-04') === '2026-12-04', 'ISO date is kept');
ok(s('12345678', { maskBareNumbers: false }) === '12345678', 'strict mode can be disabled');
ok(s('版本 27.2，价格 111') === '版本 27.2，价格 111', 'versions and prices survive');

console.log('[4] custom rules');
ok(s('张三说可以', { names: ['张三'] }) === '[姓名]说可以', 'custom name');
ok(s('Foo bar', { extraPatterns: [{ re: /\bFoo\b/g, to: '[X]' }] }) === '[X] bar', 'extra pattern');
ok(s('重复 重复', { extraPatterns: [{ re: /重复/g, to: '[R]' }] }) === '[R] [R]', 'global extra pattern');

console.log('[5] idempotence');
for (const x of ['QQ：12345678', 'mail a@b.com', '电话 13800138000', 'https://x.test/a', '12345678']) {
  const once = s(x);
  ok(s(once) === once, 'idempotent: ' + x);
}

console.log('[6] event');
{
  const ev = sanitizeEvent({
    t: '2026-01-01T00:00:00.000Z',
    q: 'QQ 12345678，电话 13800138000',
    a: '邮箱 demo@example.com',
    sid: 'user-abc',
    turn: '3',
    score: 0.126,
    topTitle: '联系 demo@example.com',
    reason: 'marker',
    ip: '192.168.1.9',
    did: 'dev-1',
    source: 'web demo@example.com',
  });
  ok(ev.q === 'QQ [QQ]，电话 [手机号]', 'question sanitized');
  ok(ev.a === '邮箱 [邮箱]', 'answer sanitized');
  ok(ev.sid === '', 'sid dropped by default');
  ok(!('ip' in ev) && !('did' in ev), 'unknown fields dropped');
  ok(ev.gkey === gapKey(ev.q) && /^[0-9a-f]{12}$/.test(ev.gkey), 'gkey recomputed from sanitized question');
  ok(ev.score === 0.13, 'score rounded');
  ok(ev.reason === 'marker', 'reason kept');
  ok(ev.topTitle === '联系 [邮箱]', 'topTitle sanitized');
  ok(ev.source === 'web [邮箱]', 'source sanitized');
}
{
  const a = createSanitizer({ sidMode: 'hash', salt: 's1' }).event({ q: 'x', sid: 'user-a' });
  const b = createSanitizer({ sidMode: 'hash', salt: 's1' }).event({ q: 'x', sid: 'user-a' });
  const c = createSanitizer({ sidMode: 'hash', salt: 's2' }).event({ q: 'x', sid: 'user-a' });
  ok(a.sid === b.sid && /^[0-9a-f]{8}$/.test(a.sid), 'hash sid is stable');
  ok(a.sid !== c.sid, 'salt changes the hash');
}

console.log('\n' + (failed ? '✗ ' : '✓ ') + 'passed ' + passed + ' / ' + (passed + failed));
process.exit(failed ? 1 : 0);

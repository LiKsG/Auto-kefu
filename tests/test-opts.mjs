// 验证 parseOpts 摘标记 + 切分选项
function parseOpts(text) {
  const raw = String(text || '');
  const m = raw.match(/\[\[选\]\]([^\n]*)/);
  if (!m) return { clean: raw, opts: [] };
  const opts = m[1].split(/[|｜]/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const clean = raw.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trimEnd();
  return { clean, opts };
}

const cases = [
  ['标准三选', '想先了解哪块？\n\n[[选]]想先免费试|想了解价格|我电脑能不能用'],
  ['无标记', '打开 PS 点增效工具就行。'],
  ['中文竖线', '[[选]]要课表|不用了'],
  ['超4个截断', '[[选]]A|B|C|D|E'],
  ['标记在中间', '前面的话\n[[选]]甲|乙\n后面不该有'],
];

for (const [n, i] of cases) {
  const p = parseOpts(i);
  console.log(`[${n}]`);
  console.log('  选项:', JSON.stringify(p.opts));
  console.log('  正文:', JSON.stringify(p.clean));
}

// 复刻 md() 的链接规则，验证裸域名也被转成可点，且不套娃
function md(text) {
  let s = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  s = s.replace(/\]（/g, '](').replace(/(\]\([^)（）\s]+)）/g, '$1)');
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => {
    if (!/^\/shots\/(?!.*\.\.)[\w.\-\/]+$/.test(src) && !/^https:\/\//.test(src)) return '';
    return `<img src="${src}">`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, href) => {
    const h = href.replace(/&amp;/g, '&');
    if (!/^(https?:\/\/|\/)/.test(h)) return t;
    return `<a href="${h}" target="_blank">${t}</a>`;
  });
  s = s.replace(/(^|[\s（(：:，,、])(https?:\/\/[^\s<>"）)】]+)/g,
    (m, pre, u) => `${pre}<a href="${u.replace(/&amp;/g, '&')}" target="_blank">${u}</a>`);
  s = s.split(/(<[^>]*>)/).map((seg, i) => {
    if (i % 2 === 1) return seg;
    return seg.replace(
      /(?<![\w./@-])((?:[a-zA-Z0-9-]+\.)+(?:com|cn|top|net|org|io|cc|xyz|link|site|shop|club|vip))(\/[^\s<>"）)】]*)?/g,
      (m, host, path) => `<a href="https://${host}${path || ''}" target="_blank">${host}${path || ''}</a>`
    );
  }).join('');
  return s;
}

const cases = [
  ['裸域名', '网址：vip.example.com'],
  ['裸域名+路径', '去 vip.example.com/?collab=EXAMPLEVITE 注册'],
  ['完整https', '网址：https://vip.example.com/'],
  ['markdown链接', '[官网](https://vip.example.com/)'],
  ['站内短链', '[点这里打开网盘](/go/pan)'],
  ['不该误伤', 'PS 27.2 可以用，最高 27.10'],
  ['不该误伤2', '文件 exampleai-2.6.5.zip 放进 plugins 文件夹'],
  ['不该误伤3', '按次 28 到 90 点'],
];

for (const [n, i] of cases) {
  const out = md(i);
  const anchors = (out.match(/<a /g) || []).length;
  console.log(`[${n}] ${anchors} 个链接 → ${out}`);
  if (out.includes('</a>') && out.indexOf('</a>') < out.lastIndexOf('<a ')) console.log('  ⚠ 可能套娃');
}

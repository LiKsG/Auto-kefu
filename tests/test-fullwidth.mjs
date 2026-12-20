// 验证 md() 对全角括号的容错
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
    return `<a href="${h}">${t}</a>`;
  });
  return s;
}

const cases = [
  ['半角图片', '![](/shots/netdisk-folders.jpg)'],
  ['全角图片', '![]（/shots/netdisk-folders.jpg）'],
  ['半角站内链接', '[点这里](/go/pan)'],
  ['全角站内链接', '[点这里]（/go/pan）'],
  ['全角外链', '[官网]（https://vip.example.com/）'],
];

for (const [n, i] of cases) console.log(`[${n}] → ${md(i)}`);

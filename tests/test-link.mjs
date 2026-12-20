// 测 md() 的链接处理（复刻 index.html 里的逻辑）
function md(text) {
  let s = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => {
    if (!/^\/shots\/(?!.*\.\.)[\w.\-\/]+$/.test(src) && !/^https:\/\//.test(src)) return '';
    return `<img src="${src}" alt="${alt.replace(/"/g, '')}" loading="lazy">`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text2, href) => {
    const h = href.replace(/&amp;/g, '&');
    if (!/^(https?:\/\/|\/)/.test(h)) return text2;
    return `<a href="${h}" target="_blank" rel="noopener noreferrer">${text2}</a>`;
  });
  s = s.replace(/(^|[\s（(：:，,、])(https?:\/\/[^\s<>"）)】]+)/g,
    (m, pre, u) => `${pre}<a href="${u.replace(/&amp;/g, '&')}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  return s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
}

const cases = [
  ['站内短链', '活动链接：[点这里打开活动说说](/go/promo)'],
  ['外链按钮', '下载：[点这里拿安装包](/go/pan)'],
  ['裸链接', '地址是 https://example.com/share 记得保存'],
  ['图片不被误伤', '![](/shots/tutorial-entry.jpg)'],
  ['注入链接', '[点我](javascript:alert(1))'],
  ['普通文字+粗体', '先做**这一步**'],
];

for (const [name, input] of cases) {
  console.log(`\n[${name}]`);
  console.log('  输出:', md(input));
}

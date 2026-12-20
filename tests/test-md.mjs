// 验证前端 md() 的图片渲染与防注入
function md(text) {
  let s = String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => {
    if (!/^\/shots\/(?!.*\.\.)[\w.\-\/]+$/.test(src) && !/^https:\/\//.test(src)) return '';
    return `<img src="${src}" alt="${alt.replace(/"/g, '')}" loading="lazy">`;
  });
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

const cases = [
  ['正常发图', '看这里\n![](/shots/cloud-comfyui.jpg)'],
  ['带 alt', '![云平台甲 ComfyUI 按钮](/shots/cloud-comfyui.jpg)'],
  ['注入 javascript', '![](javascript:alert(1))'],
  ['注入 引号闭合', '![](/shots/a.jpg" onerror="alert(1))'],
  ['站外链接', '![](https://example.com/a.png)'],
  ['路径穿越', '![](/shots/../../.env)'],
  ['普通文字', '打开 PS → 帮助 → 关于'],
];
for (const [name, input] of cases) {
  console.log(`\n[${name}]\n  输入：${input.replace(/\n/g, '\\n')}\n  输出：${md(input).replace(/\n/g, '\\n')}`);
}

// 复刻 md() 的联系方式识别，检查是否误伤普通数字
function md(text) {
  let s = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, () => '');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, href) => {
    const h = href.replace(/&amp;/g, '&');
    if (!/^(https?:\/\/|\/)/.test(h)) return t;
    return `<a href="${h}" target="_blank">${t}</a>`;
  });
  s = s.replace(/(^|[\s（(：:，,、])(https?:\/\/[^\s<>"）)】]+)/g, (m, pre, u) => `${pre}<a href="${u}">${u}</a>`);
  s = s.replace(/\b(1000000001|1000000002|1000000003)\b/g,
    (m) => `<button class="chip-copy" data-copy="${m}">${m}</button>`);
  s = s.replace(/\b(demo_contact)\b/g,
    (m) => `<button class="chip-copy" data-copy="${m}">微信 ${m}</button>`);
  return s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

const cases = [
  ['客服甲', '找客服甲 1000000001 要体验卡'],
  ['客服乙', '安装问题找客服乙 1000000002'],
  ['客服丙', '订单问题找客服丙 1000000003'],
  ['微信', '或者加微信 demo_contact'],
  ['不误伤价格', '官网 111，找客服 222'],
  ['不误伤版本', 'PS 27.2 可以用，最高 27.10'],
  ['不误伤点数', '按次 28 到 90 点，示例 pro 28 点一张'],
  ['不误伤手机号', '绑定手机 10000005 不可改'],
];

for (const [name, input] of cases) {
  const out = md(input);
  const chips = (out.match(/chip-copy/g) || []).length;
  console.log(`[${name}] 识别 ${chips} 个 → ${out}`);
}

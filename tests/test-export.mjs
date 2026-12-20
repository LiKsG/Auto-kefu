// 用无头方式检查导出图片的逻辑（不依赖浏览器 DOM）
// 目的：确认排版算法不会死循环/越界，输出的高度合理
import zlib from 'node:zlib';

// —— 复刻 index.html 里的 wrap / 高度计算 ——
const W = 760, PAD = 24, FONT = 15, LH = 24, MAXW = 470;

// 用等宽估算（中文字宽≈字号）替代 canvas measureText
function measure(s) { return s.length * FONT; }

function wrap(text, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    if (!para) { lines.push(''); continue; }
    let line = '';
    for (const ch of para) {
      if (measure(line + ch) > maxW) { lines.push(line); line = ch; }
      else line += ch;
    }
    if (line) lines.push(line);
  }
  return lines;
}

const demo = [
  '我是示例AI 智能客服，有什么可以帮你的？',
  '我买了，装完打开是黑的',
  '面板黑最常见是 PS 版本太高。先看「帮助」→「关于 Photoshop」，把版本号告诉我。\n如果是 27.7 以上，建议降到 27.2。',
  '27.9 的',
  '正好踩在上限。降到 **27.2** 就行，安装包我发你：https://example.com/share 提取码 0000',
];

let y = 46 + 26;
for (const t of demo) {
  const lines = wrap(t.replace(/\*\*/g, ''), MAXW);
  y += 18 + lines.length * LH + 14 + 10;
  console.log(`块：${lines.length} 行 → 累计高度 ${y}`);
}
y += 34;

console.log('\n最终画布高度（CSS px）:', y, '| 设备像素 x2:', y * 2);
console.log('宽度:', W, '→ 输出', W * 2, 'px');
if (!Number.isFinite(y) || y <= 0 || y > 20000) { console.log('❌ 高度异常'); process.exit(1); }
console.log('✅ 排版算出的高度合理');

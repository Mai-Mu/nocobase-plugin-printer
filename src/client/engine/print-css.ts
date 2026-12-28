// 设计测量、浏览器打印、静默打印和文件导出使用同一套纸面样式。
const printCss = `
.print-paper { position: relative; box-sizing: border-box; color: #000; background: #fff;
  font: 9pt/9.75pt Arial, sans-serif; text-align: left; letter-spacing: normal;
  direction: ltr; white-space: normal; text-transform: none; word-spacing: normal; }
.print-element { position: absolute; box-sizing: border-box; margin: 0; padding: 0; }
.print-paper table, .print-element table { border-collapse: collapse; table-layout: fixed; border-spacing: 0; width: 100%; }
.print-paper td,.print-paper th,.print-element td,.print-element th { box-sizing: border-box; }
.print-paper img,.print-element img { display: block; }
.print-matrix > svg { display:block; overflow:visible; }
.print-caption { flex-shrink:0; }
.print-text-content { display: block; width: 100%; flex-shrink: 0; }
`;
export default printCss;

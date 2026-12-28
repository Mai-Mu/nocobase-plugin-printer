#!/usr/bin/env node
// 把同一次构建的实际排版入口和演示数据封入一个本地 HTML。接收目录为已解压的插件。
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
function generate() {
  const load = (name) => JSON.parse(read('docs/examples/' + name + '.json'));
  const titles = {
    DELIVERY_LABEL: '交货标签',
    BOX_PRINT: '装箱标签',
    MICRO_5X5: '微型标签 · 五列',
    DELIVERY_NOTE: 'A4 送货单',
  };
  const payload = Object.entries(titles).map(([key, name]) => ({
    name,
    key,
    category: key === 'DELIVERY_NOTE' ? 'DOCUMENT' : 'LABEL',
    template: load(key),
    data: load(key + '.data'),
    layout: key === 'MICRO_5X5' ? load(key + '.layout') : null,
  }));
  const engine = Buffer.from(read('dist/server/renderer/page.js'), 'utf8').toString('base64');
  return read('tools/template/preview.html')
    .replace('@@VERSION@@', () => JSON.parse(read('package.json')).version)
    .replace('@@ENGINE@@', () => engine)
    .replace('@@PAYLOAD@@', () => JSON.stringify(payload).replace(/</g, '\\u003c'))
    .replace('@@APP@@', () => read('tools/template/preview.js').replace(/<\/script/gi, '<\\/script'));
}
module.exports = { generate };
if (require.main === module) {
  const output = path.resolve(process.argv[2] || path.join(root, '.cache/template/preview.html'));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, generate(), { flag: 'wx' });
  console.log(output);
}

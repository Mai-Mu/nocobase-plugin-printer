// DOM 尺寸正确时，Chrome 仍可能裁掉末行。直接比较浏览器截图和 HiPrint 的 SVG 码点。
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('@playwright/test');
const { build } = require('esbuild');

async function openRenderer(t) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src/client'),
      contents: `
        import { labelRenderer, drawSheets } from './print/sheets';
        import { defaults, planSheet, printJob } from './print/layout-derive';
        import { miniTemplate } from './samples/label-5x5';
        const panel = miniTemplate.panels[0];
        Object.assign(panel.printElements[0].options, { left: 0.83, top: 0.93, width: 12.04, height: 11.94 });
        const t = key => key;
        const plan = planSheet(panel, defaults(panel), t);
        const job = printJob(plan, 'trial', [{ qr: '12345678901234567890' }], 1, t);
        const colors = { border: 'silver', shadow: 'none' };
        const frame = document.querySelector('iframe');
        const render = labelRenderer(panel, t);
        let controller;
        window.draw = (rows, page) => {
          controller?.abort();
          controller = new AbortController();
          const batch = rows && printJob(planSheet(panel, {...defaults(panel), enabled:true}, t), 'batch', rows, 1, t);
          return drawSheets(frame, batch || job, panel, batch ? labelRenderer(panel, t, {business:true}) : render, {
            t, colors, page, signal: controller.signal,
          });
        };
        window.original = row => render(row, 0);
      `,
    },
    bundle: true,
    write: false,
  });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--force-device-scale-factor=1.25'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1047, height: 520 }, deviceScaleFactor: 1.25 });
  // HiPrint 初始化会读取 localStorage，需要有来源的页面。全部请求在本地拦截。
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><body style="margin:0"><iframe width="1047" height="520" frameborder="0"></iframe>',
    }),
  );
  await page.goto('http://printer.test/');
  await page.addScriptTag({ content: outputFiles[0].text });
  return page;
}

test('5 mm 试打印在 125% 显示缩放下完整显示二维码', async (t) => {
  const page = await openRenderer(t);
  const result = await page.evaluate(() => window.draw(null, 0));
  assert.ok(!result.error, result.error);
  const png = await page.screenshot();
  const mismatches = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const svg = document.querySelector('iframe').contentDocument.querySelector('.hiqrcode_imgcode svg');
    const box = svg.getBoundingClientRect();
    const size = svg.viewBox.baseVal.width;
    const dots = new Set(
      Array.from(svg.querySelectorAll('use'), (el) => el.getAttribute('x') + ',' + el.getAttribute('y')),
    );
    if (!size || !dots.size || !box.width) throw new Error('缺少二维码图元');
    const errors = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const px = (box.left + ((x + 0.5) * box.width) / size) * devicePixelRatio;
        const py = (box.top + ((y + 0.5) * box.height) / size) * devicePixelRatio;
        const black = ctx.getImageData(px, py, 1, 1).data[0] < 128;
        if (black !== dots.has(x + ',' + y)) errors.push([x, y]);
      }
    }
    return errors;
  }, png.toString('base64'));
  assert.deepEqual(mismatches, []);
});

test('五列业务拼版只绘制当前页，末页空位不补码，整批输出逐点匹配原始二维码', async (t) => {
  const page = await openRenderer(t);
  const result = await page.evaluate(async () => {
    const doc = document.querySelector('iframe').contentDocument;
    const data = Array.from({ length: 10003 }, (_, i) => ({ qr: 'SKU-' + (10000 + i) }));
    const reads = [];
    const rows = new Proxy(data, {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads.push(Number(key));
        return target[key];
      },
    });
    const render = async (records, index) => {
      const notice = await window.draw(records, index);
      if (notice.error) throw new Error(notice.error);
      return Array.from(doc.querySelectorAll('.sheet'), (sheet) => [
        sheet.style.width,
        sheet.style.height,
        sheet.querySelectorAll('svg').length,
      ]);
    };
    const first = await render(rows, 0);
    const last = await render(rows, 2000);
    const sample = data.slice(0, 8);
    const sheets = await render(sample);
    const codes = Array.from(doc.querySelectorAll('.hiqrcode_imgcode > svg'));
    let checked = 0;
    for (const [i, svg] of codes.entries()) {
      const source = (await window.original(sample[i])).querySelector('svg');
      const dots = new Set(Array.from(source.querySelectorAll('use'), (el) => el.getAttribute('x') + ',' + el.getAttribute('y')));
      const size = source.viewBox.baseVal.width;
      const path = svg.querySelector('path');
      if (!dots.size || !size || !path || svg.viewBox.baseVal.width !== size) throw new Error('二维码图元异常');
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (path.isPointInFill(new DOMPoint(x + 0.5, y + 0.5)) !== dots.has(x + ',' + y)) {
            throw new Error('二维码 ' + i + ' 码点不一致 ' + x + ',' + y);
          }
          checked++;
        }
      }
    }
    return { first, last, sheets, reads, checked };
  });
  const full = ['35mm', '5mm', 5];
  const partial = ['35mm', '5mm', 3];
  assert.deepEqual(result.first, [full]);
  assert.deepEqual(result.last, [partial]);
  assert.deepEqual(result.sheets, [full, partial]);
  assert.deepEqual(result.reads, [0, 1, 2, 3, 4, 10000, 10001, 10002]);
  assert.ok(result.checked >= 8 * 21 * 21);
});

// DOM 尺寸正确时，Chrome 仍可能裁掉末行。直接比较浏览器截图和 HiPrint 的 SVG 码点。
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('@playwright/test');
const { build } = require('esbuild');

test('5 mm 试打印在 125% 显示缩放下完整显示二维码', async (t) => {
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
        window.ready = drawSheets(document.querySelector('iframe'), job, panel, labelRenderer(panel, t), {
          t, colors, page: 0, signal: new AbortController().signal,
        });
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
  const result = await page.evaluate(() => window.ready);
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

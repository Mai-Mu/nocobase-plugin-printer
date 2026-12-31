// DOM 尺寸正确时，Chrome 仍可能裁掉末行。直接比较浏览器截图和 编码矩阵中的黑色码元。
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('@playwright/test');
const { build } = require('esbuild');

async function openRenderer(t, left = 0.83, qrcodeType) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src/client'),
      contents: `
        import { labelRenderer, drawSheets } from './print/sheets';
        import { defaults, planSheet, printJob } from './print/layout-derive';
        import { miniTemplate } from './samples/label-5x5';
        import QR from 'qrcode';
        import {openDesign} from '../common/design-model';
        const panel = openDesign(miniTemplate).boards[0];
        window.expected=(value)=>{ const m=QR.create(value,{errorCorrectionLevel:'M'}).modules;const dots=new Set();for(let y=0;y<m.size;y++)for(let x=0;x<m.size;x++) if(m.get(y,x)) dots.add((x+1)+','+(y+1));return {dots,size:m.size+2};};
        panel.items[0].options.qrcodeType = ${JSON.stringify(qrcodeType)};
        Object.assign(panel.items[0].options, { left: ${left}, top: 0.93, width: 12.04, height: 11.94 });
        const t = key => key;
        const plan = planSheet(panel, defaults(panel), t);
        const job = printJob(plan, 'trial', [{ qr: '12345678901234567890' }], 1, t);
        const colors = { border: 'silver', shadow: 'none' };
        const frame = document.querySelector('iframe');
        const render = labelRenderer(panel, t);
        let controller;
        window.draw = (rows, page, copies) => {
          controller?.abort();
          controller = new AbortController();
          const batch = rows && printJob(planSheet(panel, {...defaults(panel), enabled:true}, t),
            copies ? 'trial' : 'batch', rows, copies || 1, t);
          return drawSheets(frame, batch || job, panel, batch && !copies ? labelRenderer(panel, t, {business:true}) : render, {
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
  // 全部请求在本地拦截。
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

test('5 毫米 Data Matrix 标签在试印、业务预览与两页拼版使用相同矢量码，不回退成 QR Code', async (t) => {
  const page = await openRenderer(t, 0.95, 'datamatrix');
  const rows = Array.from({ length: 7 }, (_, i) => ({ qr: '批次<&' + (i + 1) }));
  const draw = (preview, copies) =>
    page.evaluate(
      async ({ rows, preview, copies }) => {
        const notice = await window.draw(rows, preview ? 0 : undefined, copies);
        if (notice.error || notice.warning) throw new Error(notice.error || notice.warning);
        const doc = document.querySelector('iframe').contentDocument;
        return Array.from(doc.querySelectorAll('.sheet'), (sheet) =>
          Array.from(sheet.querySelectorAll('.print-matrix svg[data-code="datamatrix"]'), (svg) => {
            if (!svg.getBoundingClientRect().width || !svg.viewBox.baseVal.height) throw new Error('空码图');
            return svg.querySelector('path').getAttribute('d');
          }),
        );
      },
      { rows, preview, copies },
    );
  const [preview] = await draw(true);
  const [trial] = await draw(true, 1);
  await page.emulateMedia({ media: 'print' });
  const printed = await draw(false);
  assert.deepEqual(
    printed.map((s) => s.length),
    [5, 2],
  );
  assert.equal(new Set(printed.flat()).size, 7);
  assert.deepEqual(printed[0], preview);
  assert.deepEqual(trial, preview);
  assert.deepEqual(await draw(false, 1), printed);
  await assert.rejects(
    page.evaluate(() => window.original({ qr: 'A'.repeat(6000) })),
    /Print.InvalidDataMatrix/,
  );
});

test('五列微型标签在打印介质下只按整页裁切，第二列业务码和试印码均保留完整视口', async (t) => {
  // 码框的 X 坐标为 0.95 pt 时，第二列在 Chrome 打印中从约 31.55 px 开始，15.9 px 宽的视口会被取整到 15 px。
  const page = await openRenderer(t, 0.95);
  await page.emulateMedia({ media: 'print' });
  // 试印份数作用于整组七条数据。单份与业务输出同为两页，七份共 49 张。
  for (const copies of [undefined, 1, 7]) {
    const result = await page.evaluate(async (copies) => {
      const rows = Array.from({ length: 7 }, (_, i) => ({ qr: 'SKU-' + i }));
      const notice = await window.draw(rows, undefined, copies);
      if (notice.error) throw new Error(notice.error);
      const doc = document.querySelector('iframe').contentDocument;
      return Array.from(doc.querySelectorAll('.sheet'), (sheet) => {
        const codes = sheet.querySelectorAll('.print-matrix > svg');
        return {
          count: codes.length,
          clippedSheet: getComputedStyle(sheet).overflow === 'hidden',
          complete: Array.from(codes).every(
            (svg) => svg.querySelector('path') && getComputedStyle(svg).overflow === 'visible',
          ),
        };
      });
    }, copies);
    const counts = copies === 7 ? [...Array(9).fill(5), 4] : [5, 2];
    assert.deepEqual(
      result,
      counts.map((count) => ({ count, clippedSheet: true, complete: true })),
    );
  }
});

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
    const svg = document.querySelector('iframe').contentDocument.querySelector('.print-matrix svg');
    const box = svg.getBoundingClientRect();
    const size = svg.viewBox.baseVal.width;
    const { dots } = window.expected('12345678901234567890');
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
    const codes = Array.from(doc.querySelectorAll('.print-matrix > svg'));
    let checked = 0;
    for (const [i, svg] of codes.entries()) {
      const { dots, size } = window.expected(sample[i].qr);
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

// 从交付目录运行真实的渲染队列。只用模拟数据，不连接 NocoBase、业务库或打印机。
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');
const { unzipSync } = require('fflate');

const root = path.resolve(process.env.PRINTER_RENDER_ROOT || path.join(__dirname, '..'));
const server = path.join(root, 'dist/server');
const { RenderQueue } = require(path.join(server, 'render-queue.js'));

function label(count, matrix = false) {
  const panel = {
    width: 5,
    height: 5,
    index: 0,
    name: 1,
    paperNumberDisabled: true,
    printElements: [
      {
        printElementType: { type: 'text' },
        options: {
          left: 0.95,
          top: 0.93,
          width: 12.04,
          height: 11.94,
          field: 'code',
          textType: 'qrcode',
          hideTitle: true,
          ...(matrix ? { qrcodeType: 'datamatrix' } : {}),
        },
      },
    ],
  };
  return {
    name: '导出回归',
    code: 'EXPORT',
    category: 'LABEL',
    template: { panels: [panel] },
    data: Array.from({ length: count }, (_, i) => ({ code: 'T' + String(i + 1).padStart(5, '0') })),
    layout: {
      layoutVersion: 2,
      enabled: true,
      x: 5,
      y: 1,
      width: 35,
      height: 5,
      leftMargin: 1,
      horizontalGap: 2,
      offsetX: 0,
      offsetY: 0,
    },
  };
}

const job = (group, format, dpi = 300) => ({
  groups: [group],
  output: { format, encoding: 'binary', scope: 'sheet', ...(format === 'png' ? { dpi } : {}) },
  locale: 'zh',
  timeZone: 'Asia/Shanghai',
});

function verifyPng(content, dpi) {
  const image = Buffer.from(content);
  assert.equal(image.subarray(1, 4).toString(), 'PNG');
  assert.equal(image.readUInt32BE(16), Math.round((35 * dpi) / 25.4));
  assert.equal(image.readUInt32BE(20), Math.round((5 * dpi) / 25.4));
  const offset = image.indexOf('pHYs');
  assert.ok(offset > 0);
  assert.equal(image.readUInt32BE(offset + 4), Math.round(dpi / 0.0254));
  assert.equal(image.readUInt32BE(offset + 8), Math.round(dpi / 0.0254));
  assert.equal(image[offset + 12], 1);
}

test('安装包独立携带驱动，五列拼版 PDF 和 PNG 都保留末页与实际尺寸', async (t) => {
  const driver = require.resolve('playwright-core/package.json', { paths: [server] });
  assert.equal(path.relative(root, driver).split(path.sep).join('/'), 'dist/node_modules/playwright-core/package.json');
  assert.equal(require(driver).version, require(path.join(root, 'package.json')).dependencies['playwright-core']);
  const queue = new RenderQueue();
  t.after(() => queue.close());
  const run = (job) => queue.enqueue(job, new AbortController().signal);
  const count = process.env.PRINTER_TEST_BATCH === '1' ? 1000 : 7;
  for (const matrix of [false, true]) {
    const group = label(count, matrix);
    const expected = Math.ceil(count / 5);
    const [pdf, png] = await Promise.all([run(job(group, 'pdf')), run(job(group, 'png'))]);
    assert.equal(pdf.pages.length, expected);
    assert.equal(png.pages.length, expected);
    const document = await PDFDocument.load(pdf.files[0]);
    assert.equal(document.getPageCount(), expected);
    for (const page of document.getPages()) {
      assert.ok(Math.abs((page.getWidth() * 25.4) / 72 - 35) < 0.001);
      assert.ok(Math.abs((page.getHeight() * 25.4) / 72 - 5) < 0.001);
    }
    const files = unzipSync(png.files[0]);
    assert.equal(Object.keys(files).length, expected);
    for (let i = 1; i <= expected; i++) verifyPng(files['page-' + String(i).padStart(4, '0') + '.png'], 300);
  }
  const single = label(1);
  for (const dpi of [203, 600]) {
    const one = await run(job(single, 'png', dpi));
    assert.equal(one.files.length, 1);
    verifyPng(one.files[0], dpi);
  }
  const excessive = label(1);
  excessive.layout = null;
  excessive.template.panels[0].width = 1200;
  await assert.rejects(run(job(excessive, 'png', 600)), { status: 422 });
  const next = await run(job(single, 'pdf'));
  assert.equal(next.files[0].subarray(0, 5).toString(), '%PDF-');
});

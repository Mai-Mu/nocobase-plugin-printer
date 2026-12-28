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
    elements: [
      {
        id: 'code',
        type: matrix ? 'dataMatrix' : 'qr',
        x: 0.33,
        y: 0.33,
        width: 4.247,
        height: 4.212,
        value: { field: 'code' },
        quietZone: 1,
      },
    ],
  };
  return {
    name: '导出回归',
    code: 'EXPORT',
    category: 'LABEL',
    template: { schemaVersion: 1, pages: [panel] },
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
  excessive.template.pages[0].width = 1200;
  await assert.rejects(run(job(excessive, 'png', 600)), { status: 422 });
  const next = await run(job(single, 'pdf'));
  assert.equal(next.files[0].subarray(0, 5).toString(), '%PDF-');
});

test('整批 HTML 可离线重开，保留拼版、图片、纯文本、单据分页和不同纸型', async (t) => {
  const { chromium } = require('playwright-core');
  const { PNG } = require('pngjs');
  const queue = new RenderQueue();
  t.after(() => queue.close());
  const input = job(label(7), 'html');
  const logo =
    'data:image/png;base64,' +
    PNG.sync
      .write({
        width: 1,
        height: 1,
        data: Buffer.from([0, 94, 99, 255]),
      })
      .toString('base64');
  const caption = '收件人 <中文> & "示例"';
  const items = Array.from({ length: 95 }, (_, i) => ({ sku: { code: 'M-' + i, name: '备用零件' }, quantity: 1 }));
  input.groups.push(
    {
      name: '图片',
      code: 'STAMP',
      category: 'LABEL',
      template: {
        schemaVersion: 1,
        pages: [
          {
            width: 70,
            height: 30,
            elements: [
              { type: 'image', id: 'logo', width: 9, height: 9, value: { field: 'logo' } },
              { type: 'text', id: 'caption', y: 12, width: 66, height: 10, value: { field: 'caption' } },
            ],
          },
        ],
      },
      data: [{ logo, caption, unused: 'NOT_PART_OF_THE_PRINT' }],
    },
    {
      name: '送货单',
      code: 'NOTE',
      category: 'DOCUMENT',
      template: require(path.join(root, 'docs/examples/DELIVERY_NOTE.json')),
      data: [{ number: 'TEST-001', items }],
    },
  );
  const { files, pages } = await queue.enqueue(input, new AbortController().signal);
  assert.equal(files.length, 1);
  const html = files[0].toString('utf8');
  assert.match(html, /^<!DOCTYPE html>/i);
  assert.doesNotMatch(html, /NOT_PART_OF_THE_PRINT|<script|<iframe|render\.invalid/i);
  assert.deepEqual(
    pages.map(({ width, height }) => [width, height]),
    [
      [35, 5],
      [35, 5],
      [70, 30],
      [210, 297],
      [210, 297],
      [210, 297],
    ],
  );
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.setContent(html);
  assert.equal(await page.locator('.sheet').count(), pages.length);
  assert.deepEqual(
    await page.locator('.sheet').evaluateAll((rows) => rows.map((s) => s.querySelectorAll('.print-paper').length)),
    [5, 2, 1, 1, 1, 1],
  );
  assert.equal(await page.locator('.print-matrix svg').count(), 7);
  assert.equal(await page.locator('[data-element-id="caption"]').textContent(), caption);
  assert.equal(await page.locator('img').evaluate((img) => img.naturalWidth), 1);
  assert.deepEqual(await page.locator('[data-element-id="page"]').allTextContents(), ['1 / 3', '2 / 3', '3 / 3']);
  assert.deepEqual(
    await page.locator('table tbody tr td:first-child').allTextContents(),
    items.map((row) => row.sku.code),
  );
  const paper = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  assert.equal(paper.getPageCount(), pages.length);
  for (const [i, sheet] of paper.getPages().entries()) {
    assert.ok(Math.abs((sheet.getWidth() * 25.4) / 72 - pages[i].width) < 1);
    assert.ok(Math.abs((sheet.getHeight() * 25.4) / 72 - pages[i].height) < 1);
  }
});

test('中数混排在业务预览、打印文档和安装包 PDF / PNG 页面中的断行一致', async (t) => {
  const { chromium } = require('@playwright/test');
  const { build } = require('esbuild');
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src/client'),
      contents: `
        import {printRuns, printBusiness} from './print/business';
        import {drawSheets} from './print/sheets';
        window.preview = async (group, measure) => {
          const t = key => key;
          const run = printRuns(group, t)[0];
          const frame = document.querySelector('iframe');
          await drawSheets(frame,run.job,run.label,run.render,{
            t, colors:{}, page:0, signal:new AbortController().signal
          });
          const preview = measure(frame.contentDocument);
          let printed;
          await printBusiness([group], t, async () => {
            const win = document.querySelector('iframe[title="Print.Document"]').contentWindow;
            win.print = () => {
              printed = measure(win.document);
              win.dispatchEvent(new Event('afterprint'));
            };
          });
          return [preview,printed];
        };
      `,
    },
    bundle: true,
    write: false,
  });
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'zh-CN', deviceScaleFactor: 1.25 });
  await page.route('**/*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><iframe width="900" height="400"></iframe>' }),
  );
  await page.goto('http://printer.test/');
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.addScriptTag({ path: path.join(server, 'renderer/page.js') });
  const group = {
    name: '测试',
    code: 'TEXT',
    category: 'LABEL',
    data: [{ code: '10000001' }],
    template: {
      schemaVersion: 1,
      pages: [
        {
          width: 50,
          height: 50,
          elements: [86, 50].map((width, i) => ({
            id: 'text' + i,
            type: 'text',
            value: { field: 'code' },
            title: '物料编码',
            x: (11 * 25.4) / 72,
            y: ((23 + i * 26) * 25.4) / 72,
            width: (width * 25.4) / 72,
            height: ((i ? 42 : 14) * 25.4) / 72,
            style: { fontSize: 9, verticalAlign: 'middle' },
          })),
        },
      ],
    },
  };
  const layouts = await page.evaluate(
    async (jobs) => {
      function measure(doc) {
        return Array.from(doc.querySelectorAll('.sheet .print-text-content'), (el) => {
          const range = doc.createRange();
          range.selectNodeContents(el);
          const lines = Array.from(range.getClientRects());
          const box = el.getBoundingClientRect();
          return {
            text: el.textContent,
            font: getComputedStyle(el).fontFamily,
            lines: new Set(lines.map((rect) => Math.round(rect.top))).size,
            inside: lines.every((rect) => rect.left >= box.left - 0.1 && rect.right <= box.right + 0.1),
          };
        });
      }
      const results = await window.preview(jobs[0].groups[0], measure);
      for (const job of jobs) {
        const layout = await window.layout(job);
        if (layout.error) throw Error(layout.error);
        results.push(measure(document));
      }
      return results;
    },
    [job(group, 'pdf'), job(group, 'png', 600)],
  );
  const [preview, ...others] = layouts;
  assert.equal(preview[0].text, '物料编码：10000001');
  assert.match(preview[0].font, /Noto Sans/);
  assert.equal(preview[0].lines, 1);
  assert.equal(preview[0].inside, true);
  assert.ok(preview[1].lines > 1, '允许正常换行的窄文本框应保留多行');
  for (const other of others) assert.deepEqual(other, preview);
});

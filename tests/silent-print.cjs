// 设置 PRINTER_TEST_HELPER 为 server-print 3.0 源码目录。只读助手源码，使用随机回环端口和模拟设备。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');
const { PDFDocument } = require('pdf-lib');
const { PNG } = require('pngjs');
const zxing = require('html5-qrcode/third_party/zxing-js.umd');
const { startHelper } = require('./support/helper-server.cjs');

const root = process.env.PRINTER_TEST_HELPER;
const outputs = path.resolve(__dirname, '../.cache/silent-output');

function readLabel(image, col, matrix) {
  const width = Math.round(image.width / 5);
  const height = image.height;
  const offset = Math.floor((image.width * col) / 5);
  const pixels = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels[y * width + x] = image.data[4 * (image.width * y + offset + x)];
  }
  const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(new zxing.RGBLuminanceSource(pixels, width, height)));
  const reader = matrix ? new zxing.DataMatrixReader() : new zxing.QRCodeReader();
  return reader.decode(bitmap).getText();
}

async function run(t) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src/client'),
      contents: `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {PrintDialog} from './print';
        import {printBusiness} from './print/business';
        import {defaults} from './print/layout-derive';
        import {openDesign,singlePage} from '../common/design-model';
        import {miniTemplate} from './samples/label-5x5';
        import {registerPrintHelper} from './silent/print-service';
        const t = k=>k;
        registerPrintHelper(t);
        window.issued = 0;
        window.trial=()=>{
          const panel=openDesign(miniTemplate).boards[0];
          createRoot(document.querySelector('main')).render(React.createElement(PrintDialog,{
            mode:'trial',panel,data:[{qr:'Q1000'}],onClose:()=>{}
          }));
        };
        const send = groups => printBusiness(groups,t,async()=>{window.issued++;},true);
        function labels(count,matrix) {
          const panel = structuredClone(openDesign(miniTemplate).boards[0]);
          if (matrix) panel.items[0].options.qrcodeType = 'datamatrix';
          return { name:'5mm', code:'MINI', category:'LABEL', template:singlePage(panel),
            data:Array.from({length:count},(_,i)=>({ qr:'Q'+(1000+i) })),
            layout:{...defaults(panel),enabled:true}
          };
        }
        function order() {
          const text=(title,top)=>({id:'t'+top,type:'text',options:{title,top,left:16,width:240,height:24,fontSize:16}});
          const table={id:'table',type:'table',options:{left:16,top:120,width:760,height:76,fontSize:14,lineHeight:16,
            field:'lines',tableHeaderRepeat:'page',columns:[[{field:'code',title:'物料编码',width:170},{field:'name',title:'物料名称',width:590}]]}};
          const panel={width:297,height:210,paperHeader:100,paperFooter:520,items:[text('页眉',27),table,text('页脚',545)]};
          const lines=Array.from({length:40},(_,i)=>({code:'NO'+(1000+i),name:'物料'.repeat(10+i%22)}));
          return { name:'A4',code:'DOC',category:'DOCUMENT',template:singlePage(panel),data:[{lines}],ids:[12] };
        }
        window.sendMini=(count,matrix)=>send([labels(count,matrix)]);
        window.sendMixed=()=>send([labels(7,false),order()]);
        window.sendInvalid=()=>send([labels(7,false),{...labels(1,false),data:[{qr:''}]}]);
      `,
    },
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: {
      '@nocobase/client': path.join(__dirname, 'support/client-adapter.ts'),
      '@formily/react': path.join(__dirname, 'support/client-adapter.ts'),
      '@orchisky/client-kit/client': path.join(
        path.dirname(require.resolve('@orchisky/client-kit/package.json')),
        'src/client/index.ts',
      ),
    },
    target: 'es2020',
    bundle: true,
    write: false,
  });
  const helper = await startHelper(root);
  t.after(() => helper.close());
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await helper.isolate(page);
  await page.goto('http://' + helper.host + '/');
  await page.addScriptTag({ content: outputFiles[0].text });
  fs.mkdirSync(outputs, { recursive: true });
  const paper = await browser.newPage({ deviceScaleFactor: 600 / 96 });
  const load = async (job) => {
    assert.equal(job.silent, true);
    assert.equal(job.copies, 1);
    assert.ok(job.urlBytes < 2000000);
    assert.doesNotMatch(job.html, /<script|<canvas|class="guide|body class="preview"/);
    await paper.goto('data:text/html;charset=utf-8,' + encodeURIComponent(job.html));
    await paper.evaluate(() => document.fonts.ready);
    return paper.locator('.sheet');
  };
  const checkPdf = async (name, n, width, height) => {
    const pdf = await paper.pdf({
      printBackground: true,
      preferCSSPageSize: true,
      path: path.join(outputs, name + '.pdf'),
    });
    const doc = await PDFDocument.load(pdf);
    assert.equal(doc.getPageCount(), n);
    for (const item of doc.getPages()) {
      assert.ok(Math.abs((item.getWidth() * 25.4) / 72 - width) < 0.4);
      assert.ok(Math.abs((item.getHeight() * 25.4) / 72 - height) < 0.4);
    }
  };
  await assert.rejects(
    page.evaluate(() => window.sendInvalid()),
    /Print.MissingCode/,
  );
  assert.equal(await page.evaluate(() => window.issued), 0);
  assert.equal(helper.prints.length, 0);

  const jobs = await page.evaluate(() => window.sendMixed());
  assert.equal(await page.evaluate(() => window.issued), 1);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].firstPage, 1);
  assert.equal(jobs[0].lastPage, 2);
  assert.equal(jobs[1].firstPage, 3);
  assert.equal(helper.prints[0].pageSize.width, 35000);
  assert.equal(helper.prints[0].pageSize.height, 5000);
  assert.equal(helper.prints[0].landscape, true);
  const detail = helper.prints[1];
  assert.equal(detail.pageSize.width, 297000);
  assert.equal(detail.pageSize.height, 210000);
  assert.equal(detail.landscape, true);
  const sheets = await load(detail);
  const pages = await sheets.allTextContents();
  assert.ok(pages.length >= 2);
  for (const text of pages) {
    assert.ok(text.includes('页眉') && text.includes('页脚') && text.includes('物料编码'));
  }
  assert.deepEqual(
    pages.join('').match(/NO\d{4}/g),
    Array.from({ length: 40 }, (_, i) => 'NO' + (1000 + i)),
  );
  await checkPdf('a4', pages.length, 297, 210);
  t.diagnostic('A4 横版 ' + pages.length + ' 页，40 行明细完整');
  for (const matrix of [false, true]) {
    if (matrix) await page.evaluate(() => window.sendMini(7, true));
    const name = matrix ? 'data-matrix' : 'qr';
    const print = matrix ? helper.prints[2] : helper.prints[0];
    const slots = await load(print);
    await checkPdf(name, 2, 35, 5);
    assert.equal(await slots.count(), 2);
    for (let row = 0; row < 2; row++) {
      const expected = row === 0 ? 5 : 2;
      const current = slots.nth(row);
      assert.equal(await current.locator('.print-paper').count(), expected);
      const image = PNG.sync.read(
        await current.screenshot({ path: path.join(outputs, name + '-' + (row + 1) + '.png') }),
      );
      for (let col = 0; col < expected; col++) {
        assert.equal(readLabel(image, col, matrix), 'Q' + (1000 + row * 5 + col));
      }
    }
    t.diagnostic(name + ' 逐张识别 7/7');
  }
  if (process.env.PRINTER_TEST_BATCH === '1') {
    const previous = helper.prints.length;
    const batch = await page.evaluate(() => window.sendMini(1000, false));
    assert.equal(batch[0].firstPage, 1);
    assert.equal(batch.at(-1).lastPage, 200);
    assert.ok(batch.length > 1);
    let labels = 0;
    for (const [i, result] of batch.entries()) {
      if (i) assert.equal(result.firstPage, batch[i - 1].lastPage + 1);
      const packet = await load(helper.prints[previous + i]);
      assert.equal(await packet.count(), result.lastPage - result.firstPage + 1);
      labels += await packet.locator('.print-paper').count();
    }
    assert.equal(labels, 1000);
    t.diagnostic('1000 张标签，200 页，' + batch.length + ' 个顺序任务');
  }

  // 实际操作设计器的试打印窗口，无须登录、业务表或打印记录。
  const trial = helper.prints.length;
  const issued = await page.evaluate(() => window.issued);
  await page.evaluate(() => window.trial());
  const dialog = page.getByRole('dialog');
  assert.equal(await dialog.getByRole('radio', { name: '浏览器打印' }).isChecked(), true);
  await dialog.getByRole('radio', { name: '静默打印' }).check();
  await dialog.getByRole('button', { name: '检查连接' }).click();
  await page.getByText(/已连接 PrintHelper.*隔离打印机/).waitFor();
  assert.equal(helper.prints.length, trial);
  await page.screenshot({ path: path.join(outputs, 'trial.png'), animations: 'disabled' });
  const submit = dialog.locator('.ant-modal-footer button.ant-btn-primary');
  await submit.click();
  await dialog.locator('.ant-modal-footer button.ant-btn-primary:not(.ant-btn-loading):enabled').waitFor();
  assert.equal(helper.prints.length, trial + 1);
  assert.equal(await page.evaluate(() => window.issued), issued);
  assert.equal(helper.prints[trial].pageSize.width, 5000);
  assert.equal(helper.prints[trial].pageSize.height, 5000);
  assert.equal(await (await load(helper.prints[trial])).count(), 1);
  t.diagnostic('试印窗口检查连接不出纸，确认后仅提交一张，不计次');

  const start = helper.prints.length;
  helper.state.reject = true;
  await assert.rejects(
    page.evaluate(() => window.sendMixed()),
    /模拟缺纸/,
  );
  assert.equal(helper.prints.length, start + 1);
  helper.state.reject = false;
  helper.state.disconnect = true;
  await assert.rejects(
    page.evaluate(() => window.sendMini(1)),
    /Helper.Unknown/,
  );
  helper.state.disconnect = false;
  await page.evaluate(() => window.printService.ensureConnected());
  assert.equal(helper.prints.length, start + 2);
  const ids = new Set(helper.requests.map((r) => r.id));
  assert.equal(ids.size, helper.requests.length);
  assert.ok(helper.requests.every((r) => r.size < 1000000 && r.id));
  assert.equal(await page.locator('iframe[title="Print.Document"]').count(), 0);
}

test('3.0 助手原始处理器 · 静默纸张、码图、分包、断线与错误', { skip: !root, timeout: 180000 }, run);

test('与 MOM 3.0 同源 SDK 按两种顺序加载，共用同一个 Socket.IO 连接', { skip: !root, timeout: 60000 }, async (t) => {
  // server-print 的 client-sdk 与 plugin-mom-print release/3.0.0 的 SDK 相同。
  const scripts = {};
  for (const [name, file] of Object.entries({
    mom: path.join(root, 'client-sdk/print-service.ts'),
    printer: path.join(__dirname, '../src/client/silent/print-service.ts'),
  })) {
    const result = await build({
      stdin: { contents: fs.readFileSync(file, 'utf8'), loader: 'ts', resolveDir: __dirname },
      define: { 'process.env.NODE_ENV': '"production"' },
      bundle: true,
      write: false,
      globalName: name,
      format: 'iife',
      target: 'es2020',
    });
    scripts[name] = result.outputFiles[0].text;
  }
  const helper = await startHelper(root);
  t.after(() => helper.close());
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  for (const first of ['mom', 'printer']) {
    const page = await browser.newPage();
    await helper.isolate(page);
    await page.goto('http://' + helper.host + '/');
    const before = helper.state.connections;
    const second = first === 'mom' ? 'printer' : 'mom';
    await page.addScriptTag({ content: scripts[first] });
    await page.evaluate(() => window.printService.init().ensureConnected());
    await page.addScriptTag({ content: scripts[second] });
    const check = await page.evaluate(async () => {
      const a = window.mom.default;
      const b = window.printer.default;
      const [status, list] = await Promise.all([a.getStatus(), b.getPrinters()]);
      return { shared: a === b && b === window.printService, name: status?.defaultPrinter, count: list.length };
    });
    assert.deepEqual(check, { shared: true, name: helper.state.printer, count: 1 });
    assert.equal(helper.state.connections, before + 1);
    await page.close();
  }
  assert.equal(helper.prints.length, 0);
});

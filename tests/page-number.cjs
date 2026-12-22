// 检查画板之间的实际分页编号和纸张边界。测试用浏览器替身接管打印，不连接业务服务。
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('@playwright/test');
const { build } = require('esbuild');

test('多画板接续页码、按记录重置，0 坐标及旋转后的长格式在预览和打印中都留在纸内', async () => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, '../src/client'),
      contents: `
        import {printBusiness,printRuns} from './print/business';
        import {paginate,drawSheets} from './print/sheets';
        window.printer={printBusiness,printRuns,paginate,drawSheets};
      `,
    },
    bundle: true,
    write: false,
  });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<!doctype html><iframe width="1000" height="700"></iframe>' }),
    );
    await page.goto('http://printer.test/');
    await page.addScriptTag({ content: outputFiles[0].text });
    for (const media of ['screen', 'print']) {
      await page.emulateMedia({ media });
      const result = await page.evaluate(async () => {
        const { printBusiness, printRuns, paginate, drawSheets } = window.printer;
        const t = (k) => k;
        const signal = new AbortController().signal;
        const panel = {
          width: 297,
          height: 210,
          paperHeader: 100,
          paperFooter: 520,
          printElements: [
            {
              printElementType: { type: 'text' },
              options: { left: 18, top: 130, width: 200, height: 30, title: '单据' },
            },
          ],
        };
        const panels = [
          { ...panel, paperNumberLeft: 0, paperNumberTop: 0 },
          {
            ...panel,
            paperNumberTop: 800,
            paperNumberLeft: 821,
            paperNumberContinue: true,
            paperNumberFormat: '第 ${paperNo} 页，共 ${paperCount} 页',
            printElements: [
              {
                printElementType: { type: 'table' },
                options: {
                  left: 16,
                  top: 110,
                  width: 240,
                  height: 40,
                  field: 'lines',
                  columns: [[{ field: 'name', title: '名称' }]],
                },
              },
            ],
          },
          { ...panel, paperNumberContinue: false },
          { ...panel, paperNumberDisabled: true },
        ];
        const data = [40, 1].map((count) => ({
          lines: Array.from({ length: count }, (_, i) => ({ name: '明细' + i })),
        }));
        const group = { name: '测试', category: 'DOCUMENT', template: { panels }, data };
        function read(paper) {
          const number = paper.querySelector('.hiprint-paperNumber');
          if (!number || !number.getClientRects().length) return null;
          const rect = number.getBoundingClientRect();
          const bounds = paper.getBoundingClientRect();
          if (
            rect.bottom > bounds.bottom + 0.1 ||
            rect.right > bounds.right + 0.1 ||
            rect.top < bounds.top - 0.1 ||
            rect.left < bounds.left - 0.1
          )
            throw Error('页码越界');
          if (
            number.textContent.startsWith('1-') &&
            number.textContent !== '1-1' &&
            (rect.top !== bounds.top || rect.left !== bounds.left)
          )
            throw Error('页码 0 坐标失效');
          return number.textContent;
        }
        const frame = document.querySelector('iframe');
        const preview = [];
        for (const run of printRuns(group, t)) {
          const job = await paginate(run.job, run.render, signal);
          for (let i = 0; i < job.pages; i++) {
            const control = new AbortController();
            await drawSheets(frame, job, run.label, run.render, {
              t,
              page: i,
              signal: control.signal,
              colors: { border: 'silver', shadow: 'none' },
            });
            preview.push(read(frame.contentDocument.querySelector('.hiprint-printPaper')));
            control.abort();
          }
        }
        let printed;
        await printBusiness([group], t, async () => {
          const win = document.querySelector('iframe[title="Print.Document"]').contentWindow;
          printed = Array.from(win.document.querySelectorAll('.hiprint-printPaper'), read);
          win.print = () => win.dispatchEvent(new Event('afterprint'));
        });
        return { preview, printed };
      });
      const { preview, printed } = result;
      assert.deepEqual(printed, preview);
      const n = Number(printed[0].split('-')[1]);
      assert.ok(n > 2);
      assert.deepEqual(printed, [
        '1-' + n,
        ...Array.from({ length: n - 1 }, (_, i) => '第 ' + (i + 2) + ' 页，共 ' + n + ' 页'),
        '1-1',
        null,
        '1-2',
        '第 2 页，共 2 页',
        '1-1',
        null,
      ]);
    }
  } finally {
    await browser.close();
  }
});

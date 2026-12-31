// 在离线 Chrome 操作真实的设计器、JSON 对话框与预览。以浏览器会话存储替代服务端。
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');
const locale = require('../../src/locale/zh-CN.json');
const adapter = path.join(__dirname, '../support/client-adapter.ts');
const results = path.resolve(__dirname, '../../.cache/v1-proofs');
let browser, content;
before(async () => {
  fs.mkdirSync(results, { recursive: true });
  const result = await build({
    entryPoints: [path.join(__dirname, '../support/designer-playground.tsx')],
    define: { 'process.env.NODE_ENV': '"production"' },
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    logLevel: 'silent',
    alias: {
      '@nocobase/client': adapter,
      '@formily/react': adapter,
      '@orchisky/client-kit/client': path.join(
        path.dirname(require.resolve('@orchisky/client-kit/package.json')),
        'src/client/index.ts',
      ),
    },
  });
  content = result.outputFiles[0].text;
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => browser?.close());
async function setup(t, name, width = 1440, height = 900) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(7200);
  await page.route('**/*', (r) =>
    r.request().url().startsWith('http://printer.test/')
      ? r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html lang="zh"><body style="margin:0"><div id="app"></div></body></html>',
        })
      : r.abort(),
  );
  t.after(async () => {
    if (t.error || errors.length) await page.screenshot({ path: path.join(results, name + '-error.png') });
    await page.close();
    assert.deepEqual(errors, []);
  });
  async function mount() {
    await page.goto('http://printer.test/' + name);
    await page.addScriptTag({ content });
    await page.getByLabel(locale['设计画布']).waitFor();
    await page.evaluate(() => document.fonts.ready);
  }
  await mount();
  return {
    page,
    mount,
    button: (key) => page.getByRole('button', { name: key === 'Apply' ? /应\s*用/ : locale[key] || key }),
    read: () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), name),
    save: async () => {
      const before = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) || '{}').version || 0, name);
      await page.getByRole('button', { name: locale['Version.SaveDraft'] }).click();
      await page.waitForFunction(
        ([key, v]) => JSON.parse(sessionStorage.getItem(key) || '{}').version > v,
        [name, before],
      );
    },
  };
}
test('新建二维码铺满正方形，锁定、解锁、拖动与保存重开后试印一致', async (t) => {
  const { page, button, mount, save, read } = await setup(t, 'qr-fit');
  await button('Template JSON').first().click();
  const input = page.getByRole('textbox', { name: locale['Template JSON'] });
  await input.fill(
    JSON.stringify({
      schemaVersion: 1,
      pages: [
        {
          width: 100,
          height: 70,
          elements: [{ id: 'name', type: 'text', x: 5, y: 5, width: 30, height: 5, value: '物料标签' }],
        },
      ],
    }),
  );
  await button('Apply').click();
  await input.waitFor({ state: 'hidden' });
  await button('二维码').click();
  const qr = page.locator('svg[data-code="qr"]');
  const lock = page.getByTitle(locale['同步调整'], { exact: true }).last();
  const w = page.getByLabel(locale['宽度'], { exact: true });
  const h = page.getByLabel(locale['高度'], { exact: true });
  assert.equal(await lock.getAttribute('aria-pressed'), 'true');
  assert.equal(await qr.getAttribute('viewBox'), '0 0 21 21');
  await w.fill('84.30');
  await w.blur();
  assert.equal(Number(await h.inputValue()), 84.3);
  await lock.click();
  await h.fill('82.85');
  await h.blur();
  assert.equal(Number(await w.inputValue()), 84.3);
  await lock.click();
  assert.equal(Number(await w.inputValue()), 82.85);
  const handle = await page.locator('[data-printer-handle="s"]').boundingBox();
  await page.mouse.move(handle.x + 4, handle.y + 4);
  await page.mouse.down();
  await page.mouse.move(handle.x + 4, handle.y + 24, { steps: 4 });
  await page.mouse.up();
  assert.ok(Number(await h.inputValue()) > 82.85);
  assert.equal(await h.inputValue(), await w.inputValue());
  await h.fill('82.85');
  await h.blur();
  assert.equal(Number(await w.inputValue()), 82.85);
  if (process.env.PRINTER_TEST_SAMPLES === '1') await page.screenshot({ path: path.join(results, '09-qr-fit.png') });
  await save();
  const saved = (await read()).template.pages[0].elements.find((e) => e.type === 'qr');
  assert.equal(saved.lockRatio, true);
  assert.ok(saved.size > 0);
  await mount();
  const pathData = await qr.locator('path').getAttribute('d');
  assert.match(pathData, /^M0 0h7/);
  await button('Export.Trial').click();
  const preview = page.frameLocator('iframe[title="' + locale['Print.Preview'] + '"]').locator('svg[data-code="qr"]');
  assert.equal(await preview.getAttribute('viewBox'), '0 0 21 21');
  assert.equal(await preview.locator('path').getAttribute('d'), pathData);
});

test('试打印应用七条样例后逐页换码，整批输出和仅第一条均与预览一致', async (t) => {
  const { page, button } = await setup(t, 'samples');
  const records = Array.from({ length: 7 }, (_, i) => ({ code: 'SKU-0' + (i + 1) }));
  await button('Template JSON').first().click();
  const template = page.getByRole('textbox', { name: locale['Template JSON'] });
  await template.fill(
    JSON.stringify({
      schemaVersion: 1,
      pages: [
        {
          width: 100,
          height: 70,
          elements: [
            { id: 'code', type: 'text', x: 5, y: 5, width: 50, height: 10, value: { field: 'code' } },
            { id: 'qr', type: 'qr', x: 55, y: 20, size: 30, value: { field: 'code' } },
          ],
        },
      ],
    }),
  );
  await button('Apply').click();
  await template.waitFor({ state: 'hidden' });
  await button('Export.Trial').click();
  await button('Load sample data').click();
  const input = page.getByRole('textbox', { name: locale['Sample data'] });
  await input.fill(JSON.stringify(records));
  await button('Apply').click();
  await input.waitFor({ state: 'hidden' });
  const dialog = page.getByRole('dialog', { name: new RegExp(locale['Print.Trial']) });
  const preview = page.frameLocator('iframe[title="' + locale['Print.Preview'] + '"]');
  await preview.getByText(records[0].code, { exact: true }).waitFor();
  assert.ok((await dialog.innerText()).includes('1 / 7'), '载入 7 条样例应自动得到 7 页');
  const codes = new Set();
  for (const [i, row] of records.entries()) {
    if (i) await button('Print.Next').click();
    await preview.getByText(row.code, { exact: true }).waitFor();
    await dialog.getByText(i + 1 + ' / 7', { exact: true }).waitFor();
    codes.add(await preview.locator('svg[data-code="qr"]').innerHTML());
  }
  assert.equal(codes.size, 7);
  if (process.env.PRINTER_TEST_SAMPLES === '1')
    await page.screenshot({ path: path.join(results, '08-trial-samples.png') });
  await page.evaluate(require('../support/capture-print.cjs'));
  await button('Print.All').click();
  await page.waitForFunction(() => window.testSheets.length === 1);
  assert.deepEqual(
    await page.evaluate(() => window.testSheets[0]),
    records.map((row) => row.code),
  );
  await dialog.getByText(locale['Print.FirstOnly'], { exact: true }).click();
  const quantity = dialog.getByLabel(locale['Print.Quantity']);
  await quantity.fill('2');
  await quantity.blur();
  await dialog.getByText('1 / 2', { exact: true }).waitFor();
  await button('Print.Next').click();
  await preview.getByText(records[0].code, { exact: true }).waitFor();
  await dialog.locator('.ant-modal-footer .ant-btn-primary').click();
  await page.waitForFunction(() => window.testSheets.length === 2);
  assert.deepEqual(await page.evaluate(() => window.testSheets[1]), ['SKU-01', 'SKU-01']);
  await dialog.locator('.ant-modal-close').click();
  await dialog.waitFor({ state: 'hidden' });
  await button('Export.Trial').click();
  await dialog.getByText('1 / 7', { exact: true }).waitFor();
  const copies = dialog.getByLabel(locale['Print.Copies']);
  assert.equal(await copies.inputValue(), '1');
  await copies.fill('2');
  await copies.blur();
  await dialog.getByText('1 / 14', { exact: true }).waitFor();
  await button('Print.All').click();
  await page.waitForFunction(() => window.testSheets.length === 3);
  assert.deepEqual(
    await page.evaluate(() => window.testSheets[2]),
    [...records, ...records].map((row) => row.code),
  );
});

test('编辑拼接单行等高、可缩放，拖拽调整顺序并按原路径保存', async (t) => {
  const { page, button, save, read, mount } = await setup(t, 'parts', 1378, 740);
  const value = ['qzz', { field: 'code' }, '|', { field: 'minBoxNumber', decimals: 0 }];
  await button('Template JSON').first().click();
  const input = page.getByRole('textbox', { name: locale['Template JSON'] });
  await input.fill(
    JSON.stringify({
      schemaVersion: 1,
      pages: [{ width: 100, height: 70, elements: [{ id: 'qr', type: 'qr', x: 55, y: 20, size: 25, value }] }],
    }),
  );
  await button('Apply').click();
  await input.waitFor({ state: 'hidden' });
  const dialog = page.getByRole('dialog').last();
  const rows = dialog.getByRole('listitem');
  const handles = dialog.getByRole('button', { name: locale['Template.DragPart'] });
  async function open() {
    await page.locator('[data-printer-field="0"]').click();
    await button('编辑拼接').click();
    await rows.nth(3).waitFor();
  }
  async function drag(handle, dx, dy) {
    const { x, y, width, height } = await handle.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps: 12 });
    await page.mouse.up();
  }
  async function clickAfterDrag(target) {
    // 模拟从拖动位置移至按钮，避开传感器松手后 50ms 的防误点窗口。
    const { x, y, width, height } = await target.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2, { steps: 8 });
    await target.click();
  }
  await open();
  await rows.nth(1).getByText('物料编码 · code', { exact: true }).waitFor();
  await rows.nth(3).getByText('最小包装数 · minBoxNumber', { exact: true }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: /手动输入|上移|下移/ }).count(), 0);
  assert.equal(await handles.count(), 4);
  if (process.env.PRINTER_TEST_SAMPLES === '1')
    await page.screenshot({ path: path.join(results, '10-expression.png') });
  const heights = await rows.evaluateAll((items) => items.map((row) => row.offsetHeight));
  assert.equal(new Set(heights).size, 1, JSON.stringify(heights));
  assert.ok(await rows.evaluateAll((items) => items.every((row) => row.scrollWidth === row.clientWidth)));
  const before = await dialog.boundingBox();
  await drag(dialog.getByTitle(locale['Template.ResizeExpression']).filter({ has: page.locator('svg') }), 55, 48);
  const after = await dialog.boundingBox();
  assert.ok(after.width > before.width + 90 && after.height > before.height + 80);
  const dy = (await handles.last().boundingBox()).y - (await handles.first().boundingBox()).y;
  await drag(handles.last(), 0, -dy);
  await rows.first().getByText('最小包装数 · minBoxNumber').waitFor();
  await clickAfterDrag(dialog.locator('.ant-modal-footer button.ant-btn-primary'));
  await save();
  assert.deepEqual((await read()).template.pages[0].elements[0].value, [value[3], ...value.slice(0, 3)]);
  await mount();
  await button('Export.Trial').click();
  const trial = page.frameLocator('iframe[title="' + locale['Print.Preview'] + '"]').locator('svg[data-code="qr"]');
  const dots = await trial.evaluate((svg) => {
    const side = svg.viewBox.baseVal.width;
    const path = svg.querySelector('path');
    return Array.from({ length: side * side }, (_, i) =>
      Number(path.isPointInFill(new DOMPoint((i % side) + 0.5, Math.floor(i / side) + 0.5))),
    );
  });
  assert.deepEqual(dots, Array.from(require('qrcode').create('24qzzSKU-01|').modules.data));
  await dialog.locator('.ant-modal-close').click();
  await open();
  await rows.first().getByText('最小包装数 · minBoxNumber').waitFor();
  await drag(handles.first(), 0, dy);
  await rows.last().getByText('最小包装数 · minBoxNumber').waitFor();
  await clickAfterDrag(dialog.locator('.ant-modal-close'));
  await button('编辑拼接').click();
  await rows.first().getByText('最小包装数 · minBoxNumber').waitFor();
  async function moveDown(index, finish) {
    await handles.nth(index).press('Space', { delay: 60 });
    await rows.nth(index).locator('[aria-pressed="true"]').waitFor();
    await page.keyboard.press('ArrowDown', { delay: 90 });
    await page.keyboard.press(finish);
  }
  await moveDown(0, 'Space');
  await rows.nth(1).getByText('最小包装数 · minBoxNumber').waitFor();
  await moveDown(1, 'Escape');
  await rows.nth(1).getByText('最小包装数 · minBoxNumber').waitFor();
  await dialog.getByRole('button', { name: locale['添加字段'] }).click();
  await rows.last().getByRole('combobox', { name: locale['字段名'] }).click();
  await page.getByText('创建时间 · createdAt', { exact: true }).click();
  await rows.last().getByRole('combobox', { name: locale['数据类型'] }).click();
  await page.locator('.ant-select-item-option-content').filter({ hasText: locale['日期时间'] }).click();
  await rows.last().getByRole('button', { name: /JS/ }).waitFor();
  assert.equal(await rows.last().evaluate((row) => row.offsetHeight), heights[0]);
  await page.setViewportSize({ width: 820, height: 520 });
  for (let i = 0; i < 6; i++) await dialog.getByRole('button', { name: locale['添加固定文本'] }).click();
  assert.ok(
    await dialog.evaluate(
      (el) => el.getBoundingClientRect().bottom <= innerHeight && el.scrollWidth === el.clientWidth,
    ),
  );
  assert.ok(
    await rows
      .last()
      .evaluate(
        (row) =>
          row.getBoundingClientRect().bottom <=
          row.closest('[role="list"]').parentElement.getBoundingClientRect().bottom,
      ),
  );
  assert.ok(await rows.evaluateAll((items) => items.every((row) => row.scrollWidth === row.clientWidth)));
  if (process.env.PRINTER_TEST_SAMPLES === '1')
    await page.screenshot({ path: path.join(results, '11-expression-narrow.png') });
});

test('设计器新建变量、保存、重开、验证旧格式、撤销与试打印使用实际交货示例', async (t) => {
  const { page, mount, button, save, read } = await setup(t, 'delivery');
  const fields = page.locator('[data-printer-field]');
  const count = await fields.count();
  assert.ok(count >= 25);
  await page.locator('svg[data-code="qr"]').waitFor();
  await page.getByText('BDEMO0012026121100042CN', { exact: true }).waitFor();
  await page.screenshot({ path: path.join(results, '01-designer.png') });
  await button('Template.SampleView').click();
  await page.getByText('{boxId}', { exact: true }).waitFor();
  await button('Template.SampleView').click();
  await button('Template.Variables').click();
  const variables = page.locator('.ant-modal').first();
  await variables.getByLabel(locale['Template.VariableName']).first().waitFor();
  await variables.getByRole('button', { name: locale['Template.AddVariable'] }).click();
  await variables.getByLabel(locale['Template.VariableName']).last().fill('lineTag');
  await variables.getByRole('button', { name: locale['编辑拼接'] }).last().click();
  const parts = page.getByRole('dialog').last();
  await parts.getByRole('button', { name: locale['添加固定文本'] }).click();
  await parts.locator('textarea,input:not([role="combobox"])').last().fill('Q-');
  await parts.getByRole('combobox', { name: locale['字段名'] }).click();
  await page.getByText('序列号 · serialCode', { exact: true }).click();
  await parts.locator('.ant-modal-footer button.ant-btn-primary').click();
  await page.screenshot({ path: path.join(results, '02-variables.png') });
  await variables.locator('.ant-modal-footer button.ant-btn-primary').click();
  await variables.waitFor({ state: 'hidden' });
  await save();
  const saved = await read();
  assert.equal(saved.template.schemaVersion, 1);
  assert.deepEqual(saved.template.variables.lineTag, [{ field: 'serialCode' }, 'Q-']);
  assert.equal(saved.template.pages[0].elements.length, count);
  await mount();
  await button('Template JSON').first().click();
  const input = page.getByRole('textbox', { name: locale['Template JSON'] });
  assert.deepEqual(JSON.parse(await input.inputValue()), saved.template);
  await input.fill('{"panels":[]}');
  await button('Apply').click();
  await page.getByText(locale['Template.Version'], { exact: false }).first().waitFor();
  await page.keyboard.press('Escape');
  await input.waitFor({ state: 'hidden' });
  await fields.first().click();
  await page.keyboard.press('Control+d');
  await page.waitForFunction((n) => document.querySelectorAll('[data-printer-field]').length === n + 1, count);
  await button('撤销').click();
  assert.equal(await fields.count(), count);
  await button('Export.Trial').click();
  const preview = page.frameLocator('iframe[title="' + locale['Print.Preview'] + '"]');
  await preview.locator('svg[data-code="qr"]').waitFor();
  assert.equal(await preview.locator('.print-paper').count(), 1);
  assert.ok((await preview.locator('.print-paper').textContent()).includes('BDEMO0012026121100042CN'));
  await page.screenshot({ path: path.join(results, '03-trial.png') });
});

test('A4 设计器在浏览器中设置分栏和最大行数，保存重开后试印多页', async (t) => {
  const { page, button, mount, save, read } = await setup(t, 'document', 1366, 844);
  await page.locator('[data-printer-field="2"]').click();
  await page.getByRole('tab', { name: locale['高级'] }).click();
  await page.getByLabel(locale['Template.Lanes']).fill('2');
  await page.getByLabel(locale['Template.MaxRows']).fill('12');
  await page.getByLabel(locale['Template.LaneGap']).fill('4');
  await page.getByLabel(locale['Template.LaneGap']).blur();
  await page.screenshot({ path: path.join(results, '04-table.png') });
  await save();
  const record = await read();
  assert.equal(record.category, 'DOCUMENT');
  const table = record.template.pages[0].body[0];
  assert.equal(table.lanes, 2);
  assert.equal(table.maxRows, 12);
  assert.ok(Math.abs(table.laneGap - (4 * 25.4) / 72) < 0.0001);
  await mount();
  await button('Export.Trial').click();
  const preview = page.frameLocator('iframe[title="' + locale['Print.Preview'] + '"]');
  await preview.locator('table.print-table').first().waitFor();
  assert.equal(await preview.locator('.print-paper').first().locator('table.print-table').count(), 2);
  assert.ok((await preview.locator('.print-paper').first().textContent()).includes('1 / 3'));
  await page.screenshot({ path: path.join(results, '05-document.png') });
});

test('新增跨列的分层表头，越界时阻止确认，重开后每一页保留正确列顺序', async (t) => {
  const { page, button, mount, save, read } = await setup(t, 'document', 1440, 900);
  await page.locator('[data-printer-field="2"]').click();
  await button('编辑表格列').click();
  const dialog = page.getByRole('dialog').last();
  await dialog.getByRole('button', { name: locale['Template.HeaderAdd'] }).click();
  await dialog.getByLabel(locale['标题'], { exact: true }).first().fill('送货明细');
  await dialog.getByRole('button', { name: locale['Column.Settings'] }).first().click();
  const span = dialog.getByLabel(locale['Template.ColSpan'], { exact: true });
  await span.fill('4');
  await span.blur();
  await dialog.getByText(locale['Template.HeaderGap']).waitFor();
  assert.ok(await dialog.locator('.ant-modal-footer .ant-btn-primary').isDisabled());
  await span.fill('3');
  await span.blur();
  await dialog.getByText(locale['Template.HeaderGap']).waitFor({ state: 'hidden' });
  await page.screenshot({ path: path.join(results, '07-headers.png') });
  await dialog.locator('.ant-modal-footer .ant-btn-primary').click();
  await save();
  const saved = await read();
  const columns = saved.template.pages[0].body[0].columns;
  assert.equal(columns.length, 2);
  assert.equal(columns[0][0].colspan, 3);
  assert.equal(columns[0][0].label, '送货明细');
  await mount();
  await button('Export.Trial').click();
  const preview = page.frameLocator('iframe[title="' + locale['Print.Preview'] + '"]');
  await preview.locator('table.print-table').first().waitFor();
  assert.equal(await preview.locator('thead tr').first().locator('th').getAttribute('colspan'), '3');
  assert.deepEqual(await preview.locator('thead tr').nth(1).locator('th').allTextContents(), [
    '物料编号',
    '名称',
    '数量',
  ]);
  assert.equal(await preview.locator('tbody tr').first().locator('td').first().textContent(), 'M-0001');
});

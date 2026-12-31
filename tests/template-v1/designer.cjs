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
  await parts.getByRole('button', { name: locale['手动输入'] }).first().click();
  await parts.getByPlaceholder(locale['输入字段路径']).fill('serialCode');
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

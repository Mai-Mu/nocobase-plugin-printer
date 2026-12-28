// 只绑定测试的内存实例。页面使用插件真实组件和现有排版，宿主钩子由最小测试入口提供。
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');
const assert = require('node:assert/strict');

module.exports = async function testBrowser(request) {
  const root = path.resolve(__dirname, '../..');
  const target = path.join(root, '.cache', 'screens');
  fs.mkdirSync(target, { recursive: true });
  const built = await esbuild.build({
    entryPoints: [path.join(__dirname, 'playground.tsx')],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: {
      '@nocobase/client': path.join(__dirname, 'client-adapter.ts'),
      '@formily/react': path.join(__dirname, 'client-adapter.ts'),
      '@orchisky/client-kit/client': path.join(
        path.dirname(require.resolve('@orchisky/client-kit/package.json')),
        'src/client/index.ts',
      ),
    },
    logLevel: 'silent',
  });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1380, height: 855 }, locale: 'zh-CN' });
  let helper;
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 240));
  });
  const capture = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: path.join(target, name + '.png'),
      animations: 'disabled',
      fullPage: !['error', '06-preview', '08-serial-preview'].includes(name),
    });
  };
  try {
    if (process.env.PRINTER_TEST_HELPER) {
      helper = await require('./helper-server.cjs').startHelper(process.env.PRINTER_TEST_HELPER);
      await helper.isolate(page);
    } else {
      await page.routeWebSocket('**', (socket) => socket.close());
    }
    await page.route('**/*', (route) =>
      route.request().url().startsWith('http://127.0.0.1/')
        ? route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><html lang="zh"><body style="margin:0"><main></main></body></html>',
          })
        : route.abort(),
    );
    await page.exposeFunction('printerTestRequest', request);
    if (helper) await page.route('http://' + helper.host + '/', (route) => route.continue());
    await page.goto(helper ? 'http://' + helper.host + '/' : 'http://127.0.0.1/');
    await page.addScriptTag({ content: built.outputFiles[0].text });
    const row = page.getByRole('row').filter({ hasText: 'BOX_PRINT' });
    await row.waitFor();
    await capture('01-scenes');
    await page.getByRole('button', { name: '新建场景' }).click();
    const form = page.getByRole('dialog');
    await form.getByPlaceholder('装箱标签打印').fill('仓库复核打印');
    await form.getByPlaceholder('BOX_PRINT').fill('WEB_CHECK');
    assert.equal(await form.locator('#enabled').getAttribute('aria-checked'), 'true');
    assert.equal(await form.getByText(/调用渠道|允许角色|第三方只能/).count(), 0);
    await form.getByText('可用模板范围', { exact: true }).waitFor();
    await form.getByText('不选择则使用该打印类型下的全部有效模板').waitFor();
    await form.getByText('跟随模板排版', { exact: true }).waitFor();
    await form.getByText('每页一张标签', { exact: true }).waitFor();
    assert.equal(await form.getByText(/跟随模板排版时保留拼版设置/).count(), 0);
    await form.locator('label[for="scope"] .ant-form-item-tooltip').hover();
    await page.getByRole('tooltip').filter({ hasText: '跟随模板排版时保留拼版设置' }).waitFor();
    await page.mouse.move(0, 0);
    await form
      .locator('.ant-form-item')
      .filter({ has: page.locator('label[for="typeCode"]') })
      .locator('.ant-select-selector')
      .click();
    await page.locator('.ant-select-item-option-content').filter({ hasText: '装箱 · BOX' }).click();
    assert.ok(await form.getByRole('radio', { name: '浏览器打印' }).isChecked());
    if (helper) {
      await form.getByRole('radio', { name: '静默打印' }).click();
      await form.locator('#preview').click();
      await form.getByRole('button', { name: '检查连接' }).click();
      await page.getByText(/已连接 PrintHelper，默认打印机为 隔离打印机-01/).waitFor();
      assert.equal(helper.prints.length, 0);
      await page.setViewportSize({ width: 1380, height: 1080 });
      await capture('09-silent-setup');
      await page.setViewportSize({ width: 1380, height: 855 });
    }
    await form.getByRole('button', { name: /保\s*存/ }).click();
    await page.getByText('WEB_CHECK', { exact: true }).waitFor();
    await row.getByRole('button', { name: /编\s*辑/ }).click();
    await page.getByRole('dialog').getByText('打印与输出').waitFor();
    await page.setViewportSize({ width: 1380, height: 1250 });
    await capture('02-settings');
    await page.setViewportSize({ width: 1380, height: 855 });
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /取\s*消/ })
      .click();
    const snRow = page.getByRole('row').filter({ hasText: 'WORK_SERIAL' });
    await snRow.getByRole('button', { name: /编\s*辑/ }).click();
    await form.locator('#serial_labelTitle').waitFor();
    assert.equal(await form.locator('#serial_labelTitle').inputValue(), '产品序列号');
    await page.setViewportSize({ width: 1380, height: 1250 });
    // 在收起的关联树中重新选中目标 ID，确认编辑和保存不会丢失工单配置。
    await form
      .locator('.ant-select-selector')
      .filter({ has: page.locator('#serial_fieldName') })
      .click();
    const serialTree = page.locator('.ant-select-dropdown:visible');
    assert.equal(await serialTree.getByText('ID', { exact: true }).count(), 0);
    await serialTree.getByText(/关联序列号/).click();
    await serialTree.getByText('ID', { exact: true }).click();
    await serialTree.waitFor({ state: 'hidden' });
    await form.locator('#serial_labelTitle').blur();
    await page.mouse.move(0, 0);
    await capture('07-serial-settings');
    await form.getByRole('button', { name: /保\s*存/ }).click();
    await form.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1380, height: 855 });
    await row.getByRole('button', { name: /调\s*试/ }).click();
    await page.getByLabel('记录 ID', { exact: true }).fill('1');
    await page.getByRole('button', { name: '匹配模板' }).click();
    await page.getByText(/整批通用模板/).waitFor();
    await page.getByRole('button', { name: '试渲染' }).click();
    await page.locator('img[alt="试渲染"]').waitFor({ timeout: 40000 });
    assert.equal(await page.getByRole('tab', { name: /Kotlin|React|TypeScript/ }).count(), 0);
    await page.getByText('HTML', { exact: true }).click();
    await page.getByRole('button', { name: '试渲染' }).click();
    const html = page.locator('iframe[title="HTML"]');
    await html.waitFor({ timeout: 40000 });
    assert.equal(await html.getAttribute('sandbox'), '');
    const preview = page.frameLocator('iframe[title="HTML"]');
    await preview.locator('.sheet').first().waitFor();
    assert.equal(await preview.locator('.sheet').count(), 2);
    await page.getByRole('tab', { name: 'cURL' }).click();
    await page.getByRole('button', { name: '复制 cURL' }).waitFor();
    await page.locator('pre:visible').filter({ hasText: 'curl --request POST' }).waitFor();
    await page.getByText('正式提交示例', { exact: true }).click();
    await page.locator('pre:visible').filter({ hasText: 'printerApi:submit' }).waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.ant-message-notice').first().waitFor({ state: 'hidden' });
    // 切换请求示例、滚动回页首后，等隔离预览绘制完成再核对纸页。
    const frameWidth = await html.evaluate(async (frame) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return frame.clientWidth;
    });
    const sheetBounds = await preview
      .locator('.sheet')
      .first()
      .evaluate((sheet) => {
        const { left, right } = sheet.getBoundingClientRect();
        return { left, right, width: window.innerWidth };
      });
    assert.equal(sheetBounds.width, frameWidth);
    assert.ok(sheetBounds.left >= 0 && sheetBounds.right <= frameWidth, '50 mm 标签在调试区内应完整显示');
    await capture('03-debugger');
    assert.equal(await page.getByRole('tab', { name: '第三方应用' }).count(), 0);
    await page.getByRole('tab', { name: 'HTTP' }).click();
    await page.locator('pre:visible').filter({ hasText: 'Authorization: Bearer' }).waitFor();
    await capture('04-http');
    await page.getByRole('tab', { name: '调用记录' }).click();
    await page.getByRole('row').filter({ hasText: 'BOX_PRINT' }).first().waitFor();
    await capture('05-jobs');
    await page.getByRole('button', { name: '装箱场景按钮' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /打印全部/ })
      .waitFor();
    assert.equal(await page.locator('[data-global-loading]').count(), 0, '已出现预览时不能保留全局遮罩');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /关\s*闭/ })
      .click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: '打印装箱标签' }).click();
    const dialog = page.getByRole('dialog');
    const print = dialog.getByRole('button', { name: /打印全部/ });
    await print.waitFor();
    await page.waitForFunction(() => !!document.querySelector('.ant-modal-footer .ant-btn-primary:not(:disabled)'));
    await dialog.locator('.ant-select-selector').click();
    await page.locator('.ant-select-item-option-content').filter({ hasText: 'TWO' }).click();
    await dialog.locator('.ant-tag').filter({ hasText: 'TWO' }).waitFor();
    await page.waitForFunction(() => !!document.querySelector('.ant-modal-footer .ant-btn-primary:not(:disabled)'));
    await capture('06-preview');
    assert.equal(await print.isEnabled(), true);
    await dialog.getByRole('button', { name: /关\s*闭/ }).click();
    await page.getByText('cancelled', { exact: true }).waitFor();
    // 核对真实排版和 issue，最后一步用测试替身接收文档，绝不访问设备或弹出系统对话框。
    await page.evaluate(() => {
      window.testSheets = [];
      const getter = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow').get;
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        get() {
          const child = getter.call(this);
          if (child)
            child.print = () => {
              window.testSheets.push(Array.from(child.document.querySelectorAll('.sheet'), (s) => s.textContent));
              child.dispatchEvent(new child.Event('afterprint'));
            };
          return child;
        },
      });
    });
    await page.getByRole('button', { name: '打印装箱标签' }).click();
    await dialog.locator('.ant-select-selector').click();
    await page.locator('.ant-select-item-option-content').filter({ hasText: 'TWO' }).click();
    await dialog.locator('.ant-tag').filter({ hasText: 'TWO' }).waitFor();
    await print.click();
    await page.getByText('submitted', { exact: true }).waitFor({ timeout: 18000 });
    const output = await page.evaluate(() => window.testSheets);
    assert.equal(output.length, 1);
    assert.equal(output[0].length, 2);
    output[0].forEach((sheet, i) => {
      assert.match(sheet, /ABC/);
      assert.ok(sheet.includes(String(i + 1)));
    });
    await page.getByRole('button', { name: '工单标签' }).click();
    await dialog.getByText('SN-3', { exact: true }).waitFor();
    await dialog
      .locator('.ant-select-selector')
      .filter({ has: page.getByRole('combobox', { name: '工单', exact: true }) })
      .click();
    await page.locator('.ant-select-item-option-content').filter({ hasText: 'A-001' }).click();
    await dialog.getByText('SN-1', { exact: true }).waitFor();
    const next = dialog.getByRole('button', { name: '下一张标签' });
    await next.click();
    await next.click();
    await dialog.getByText('SN-2 · 2/2', { exact: true }).waitFor();
    await dialog.locator('.ant-select-selector').filter({ hasText: 'ONE' }).click();
    await page.locator('.ant-select-item-option-content').filter({ hasText: 'TWO' }).click();
    await dialog.locator('.ant-tag').filter({ hasText: 'TWO' }).waitFor();
    await dialog.getByText('SN-2 · 2/2', { exact: true }).waitFor();
    await print.filter({ hasText: '4' }).waitFor();
    const one = dialog.getByRole('button', { name: /打印当前张/ });
    await page.waitForFunction(() => !!document.querySelector('.ant-modal-footer .ant-btn-primary:not(:disabled)'));
    await capture('08-serial-preview');
    await one.click();
    await page.getByText('sn-submitted', { exact: true }).waitFor({ timeout: 18000 });
    const current = await page.evaluate(() => window.testSheets[1]);
    assert.equal(current.length, 1);
    assert.match(current[0], /SN-2/);
    assert.doesNotMatch(current[0], /SN-1|SN-3/);
    await page.getByRole('button', { name: '工单标签' }).click();
    await print.click();
    await page.waitForFunction(() => window.testSheets.length === 3);
    const all = await page.evaluate(() => window.testSheets[2]);
    assert.deepEqual(
      all.map((s) => s.match(/SN-\d/)?.[0]),
      ['SN-3', 'SN-1', 'SN-2', 'SN-2'],
    );
    await dialog.waitFor({ state: 'hidden' });
    if (helper) {
      const direct = () =>
        page.evaluate(async () => {
          try {
            return await window.testPrint({
              sceneCode: 'WEB_CHECK',
              recordIds: [2],
              requestId: 'silent-web-01',
            });
          } catch (e) {
            return { error: e.message, receipt: e.receipt };
          }
        });
      helper.state.printer = '';
      assert.match((await direct()).error, /没有找到可用的打印机/);
      assert.equal(helper.prints.length, 0);
      helper.state.printer = '隔离打印机-01';
      const first = await direct();
      assert.equal(first.status, 'submitted', JSON.stringify(first));
      assert.equal(first.localJobs[0].printer, helper.state.printer);
      assert.equal(first.localJobs[0].firstPage, 1);
      assert.ok(first.localJobs[0].jobId);
      assert.equal(helper.prints.length, 1);
      assert.match(helper.prints[0].html, /OTHER/);
      assert.match((await direct()).error, /HTTP 409/);
      assert.equal(helper.prints.length, 1, '相同的平台请求号不可再次下发');
      // 已保存的工单场景改为静默，预览中的当前张和全部，仍使用同一份快照规则。
      await page.getByRole('button', { name: '打印场景', exact: true }).click();
      await snRow.getByRole('button', { name: /编\s*辑/ }).click();
      await form.getByRole('radio', { name: '静默打印' }).click();
      await form.getByRole('button', { name: /保\s*存/ }).click();
      await form.waitFor({ state: 'hidden' });
      await snRow.getByText(/静默打印/).waitFor();
      await page.getByRole('button', { name: '工单标签' }).click();
      await dialog.getByText('静默打印', { exact: true }).waitFor();
      await dialog.getByText('SN-3', { exact: true }).waitFor();
      await page.waitForFunction(() => !!document.querySelector('.ant-modal-footer .ant-btn-primary:not(:disabled)'));
      await capture('10-silent-preview');
      await one.click();
      await dialog.waitFor({ state: 'hidden', timeout: 18000 });
      assert.equal(helper.prints.length, 2);
      assert.match(helper.prints[1].html, /SN-3/);
      assert.doesNotMatch(helper.prints[1].html, /SN-1|SN-2/);
      await page.getByRole('button', { name: '工单标签' }).click();
      await print.click();
      await dialog.waitFor({ state: 'hidden', timeout: 18000 });
      assert.equal(helper.prints.length, 3);
      const silentSheets = await page.evaluate((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return Array.from(doc.querySelectorAll('.sheet'), (s) => s.textContent);
      }, helper.prints[2].html);
      assert.deepEqual(silentSheets, all, '同一批工单的浏览器与助手纸页逐页一致');
      assert.equal(await page.evaluate(() => window.testSheets.length), 3, '静默打印不能唤起浏览器打印框');
      assert.equal(helper.state.connections, 1);
      for (const job of helper.prints) {
        assert.ok(job.silent && job.printBackground);
        assert.equal(job.deviceName, helper.state.printer);
        assert.equal(job.copies, 1);
        assert.equal(job.margins.marginType, 'none');
        assert.equal(job.pageSize.width, 50000);
        assert.equal(job.pageSize.height, 50000);
        assert.doesNotMatch(job.html, /<script|不应返回/i);
      }
    }
    await page.setViewportSize({ width: 720, height: 880 });
    await page.getByRole('button', { name: '开发者接入' }).click();
    await page.getByRole('tab', { name: '在线调试' }).click();
    await page.getByLabel('记录 ID', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '窄屏不应横向溢出');
    assert.deepEqual(errors, []);
  } catch (e) {
    await capture('error');
    throw new Error(e.message + ' ' + JSON.stringify(errors));
  } finally {
    await browser.close();
    await helper?.close();
  }
};

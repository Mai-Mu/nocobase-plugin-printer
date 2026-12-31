// 真实压缩包的客户端与服务端通过隔离宿主的 resource 接口通信。禁止联网和真实打印。
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { build } = require('esbuild');
const { chromium } = require('playwright-core');
const zh = require('../../src/locale/zh-CN.json');

module.exports = async function installedBrowser(root, call) {
  const client = path.join(root, 'dist/client');
  const files = new Set(fs.readdirSync(client).filter((name) => name.endsWith('.js')));
  const loaded = new Set(),
    errors = [],
    calls = [];
  const host = (
    await build({
      entryPoints: [path.join(__dirname, 'installed-host.tsx')],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'iife',
      target: 'es2020',
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
    })
  ).outputFiles[0].text;
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
  const proof = path.join(__dirname, '../../.cache/v1-proofs');
  fs.mkdirSync(proof, { recursive: true });
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  await page.exposeFunction('actionBridge', async (action, params) => {
    assert.ok(['settings', 'list', 'get', 'create', 'update'].includes(action));
    assert.equal(params.pageUid, 'prPage');
    assert.equal(params.blockUid, 'prBlock');
    const result = await call(action, params);
    calls.push(action);
    return result;
  });
  const origin = 'https://printer.test';
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html lang="zh"><meta charset="utf-8"><body style="margin:0"><div id="app"></div></body></html>',
      });
    const filename = path.basename(url.pathname);
    if (!files.has(filename)) return route.abort();
    loaded.add(filename);
    return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(client, filename)) });
  });
  const button = (key) => page.getByRole('button', { name: zh[key] || key }).first();
  const boot = async () => {
    await page.goto(origin);
    await page.addScriptTag({ content: host });
    await page.addScriptTag({ url: origin + '/dist/client/index.js' });
    await page.evaluate(() => window.startPrinter());
    await button('Examples').waitFor();
  };
  try {
    await boot();
    await button('Examples').click();
    await page.getByText(zh['Delivery sample'], { exact: true }).first().click();
    await page.getByLabel(zh['设计画布']).waitFor();
    await page.locator('svg[data-code="barcode"]').first().waitFor();
    await button('Template JSON').click();
    const input = page.getByRole('textbox', { name: zh['Template JSON'] });
    const spec = JSON.parse(await input.inputValue());
    assert.equal(spec.schemaVersion, 1);
    // 同时触发静态资源、按需编码器与脚本虚拟机，检测生产构建的依赖与转义。
    spec.pages[0].elements = [
      {
        id: 'message',
        type: 'text',
        x: 4,
        y: 3,
        width: 90,
        height: 9,
        value: 'V1',
        formatter: '(title,value)=>value+" / 24680"',
        style: { fontSize: 14, weight: 700 },
      },
      { id: 'qr', type: 'qr', value: 'Q-24680', x: 4, y: 15, size: 30 },
      { id: 'dm', type: 'dataMatrix', value: 'D-24680', x: 39, y: 15, size: 30 },
      { id: 'bar', type: 'barcode', value: '24680', x: 4, y: 50, width: 82, height: 14 },
    ];
    await input.fill(JSON.stringify(spec));
    await page.getByRole('button', { name: /应\s*用/ }).click();
    await input.waitFor({ state: 'hidden' });
    // 在安装包内实际挂载排序组件，检查宿主提供的拖拽模块能否正常加载。
    await page.locator('[data-printer-field="1"]').click();
    await button('编辑拼接').click();
    const parts = page.getByRole('dialog').last();
    await parts.getByRole('button', { name: zh['添加固定文本'] }).click();
    assert.equal(await parts.getByRole('button', { name: zh['Template.DragPart'] }).count(), 2);
    await parts.locator('.ant-modal-close').click();
    await button('Version.SaveDraft').click();
    await page.getByText(zh['Version.DraftSaved'], { exact: true }).first().waitFor();
    assert.ok(calls.includes('create'));
    await boot();
    await page.getByText(zh['Delivery sample'], { exact: true }).first().click();
    await page.getByLabel(zh['设计画布']).waitFor();
    await button('Export.Trial').click();
    const preview = page.frameLocator('iframe[title="' + zh['Print.Preview'] + '"]');
    await preview.getByText('V1 / 24680', { exact: true }).waitFor();
    for (const type of ['barcode', 'qr', 'datamatrix'])
      assert.equal(await preview.locator('svg[data-code="' + type + '"]').count(), 1, type);
    assert.ok(calls.includes('get'));
    assert.ok(loaded.has('index.js') && loaded.size > 4);
    assert.deepEqual(errors, []);
    if (process.env.PRINTER_TEST_SAMPLES === '1') await page.screenshot({ path: path.join(proof, '06-installed.png') });
    return { chunks: loaded.size, calls };
  } catch (error) {
    await page.screenshot({ path: path.join(proof, '06-installed-error.png') });
    throw Error(
      JSON.stringify({
        message: error.message.slice(0, 350),
        screen: (await page.locator('body').innerText()).slice(-310),
        errors: errors.map((e) => e.slice(0, 500)),
        calls,
        loaded: [...loaded],
      }),
    );
  } finally {
    await browser.close();
  }
};

// 从解压包生成单文件试排页，用离线浏览器验证可交付的独立文档。
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { chromium } = require('playwright-core');
const root = path.resolve(process.env.PRINTER_RENDER_ROOT || path.join(__dirname, '../..'));
const { generate } = require(path.join(root, 'tools/template/preview.cjs'));

test('断网打开试排页，切换四个示例、拼版、查末页、载入修改和下载，不发送请求', async (t) => {
  const out = path.resolve(__dirname, '../../.cache/v1-proofs');
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, 'preview.html');
  fs.writeFileSync(file, generate());
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1400, height: 900 }, offline: true });
  page.setDefaultTimeout(7500);
  const requests = [],
    errors = [];
  page.on('request', (r) => {
    if (/^https?:/i.test(r.url())) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 250));
  });
  const ready = async () => {
    await page.waitForFunction(() => !document.querySelector('#render').disabled);
    assert.notEqual(
      await page.locator('#status').getAttribute('data-mode'),
      'error',
      await page.locator('#status').textContent(),
    );
    assert.ok(await page.locator('#print').isEnabled());
  };
  const preview = () => page.frameLocator('#paper iframe');
  await page.goto(pathToFileURL(file).href);
  await ready();
  assert.ok((await preview().locator('body').textContent()).includes('BDEMO0012026121100042CN'));
  if (process.env.PRINTER_TEST_SAMPLES === '1') await page.screenshot({ path: path.join(out, '08-preview.png') });
  await page.selectOption('#preset', '2');
  await ready();
  assert.equal(await preview().locator('svg[data-code="qr"]').count(), 5);
  assert.equal(await page.locator('#dimensions').textContent(), '35 × 5 mm');
  await page.selectOption('#preset', '3');
  await ready();
  const count = await preview().locator('.sheet').count();
  assert.ok(count >= 2);
  for (let i = 1; i < count; i++) await page.click('#next');
  assert.equal(await page.locator('#total').textContent(), count + ' / ' + count);
  assert.equal(await preview().locator('.sheet:visible').count(), 1);
  assert.ok((await preview().locator('.sheet:visible').textContent()).includes('M-0052'));
  await page.emulateMedia({ media: 'print' });
  assert.equal(await preview().locator('.sheet:visible').count(), count);
  await page.emulateMedia({ media: 'screen' });
  await page.click('#prev');
  await page.selectOption('#preset', '1');
  await ready();
  await page.click('[data-key="data"]');
  await page.fill('#editor', '{"code":"PACK-075","printPage":5}');
  assert.ok(await page.locator('#print').isDisabled());
  await page.click('#format');
  await page.click('#render');
  await ready();
  assert.ok((await preview().locator('body').textContent()).includes('PACK-075'));
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  assert.equal(download.suggestedFilename(), 'BOX_PRINT.data.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(await download.path(), 'utf8')), { code: 'PACK-075', printPage: 5 });
  await page.click('[data-key="template"]');
  await page.fill('#editor', '{"panels":[]}');
  await page.click('#render');
  await page.locator('#status[data-mode="error"]').waitFor();
  assert.match(await page.locator('#status').textContent(), /仅支持 V1/);
  assert.ok(await page.locator('#print').isDisabled());
  const demo = JSON.parse(fs.readFileSync(path.join(root, 'docs/examples/BOX_PRINT.json'), 'utf8'));
  demo.pages[0].elements[0].formatter = '(title,value)=>"QJS-"+value';
  await page.setInputFiles('#file', {
    name: 'new.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(demo)),
  });
  await page.waitForFunction(() => document.querySelector('#editor').value.includes('QJS-'));
  await page.click('#render');
  await ready();
  assert.ok((await preview().locator('body').textContent()).includes('QJS-装箱标签'));
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});

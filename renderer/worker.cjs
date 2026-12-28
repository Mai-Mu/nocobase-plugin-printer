'use strict';
// 仅由插件的独立子进程载入。Chromium 和编解码器不参与应用启动。
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { PDFDocument } = require('pdf-lib');
const { PNG } = require('pngjs');
const { crc32 } = require('pngjs/lib/crc');
const { zipSync } = require('fflate');
const { htmlPolicy, renderLimits } = require('../src/common/render');

const script = fs.readFileSync(path.join(__dirname, 'page.js'));
let browser;
let stopping = false;

class RenderError extends Error {
  constructor(key, detail) {
    super(key);
    this.detail = detail;
  }
}

function executable() {
  const env = process.env;
  const custom = env.PRINTER_CHROME_PATH?.trim();
  let paths;
  if (process.platform === 'linux') {
    // 镜像预装的 headless shell 随驱动修订号定位，禁止运行时联网下载浏览器。
    const cache = env.PLAYWRIGHT_BROWSERS_PATH || '/opt/ms-playwright';
    const base = path.dirname(require.resolve('playwright-core/package.json'));
    const { browsers } = JSON.parse(fs.readFileSync(path.join(base, 'browsers.json'), 'utf8'));
    const { revision } = browsers.find((item) => item.name === 'chromium-headless-shell');
    paths = [
      path.join(cache, 'chromium_headless_shell-' + revision, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
    ];
  } else if (process.platform === 'win32') {
    paths = [env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
      .filter(Boolean)
      .map((root) => path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else {
    paths = [];
  }
  for (const exe of custom ? [custom] : paths) {
    if (!path.isAbsolute(exe) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(exe))) continue;
    try {
      fs.accessSync(exe, fs.constants.X_OK);
      if (fs.statSync(exe).isFile()) return exe;
    } catch {
      // 继续检查下一个本机安装目录。
    }
  }
  throw new RenderError('Export.NoBrowser');
}

async function openBrowser() {
  if (browser?.isConnected()) return browser;
  const executablePath = executable();
  try {
    browser = await chromium.launch({
      executablePath,
      chromiumSandbox: process.platform === 'win32',
      headless: true,
      timeout: 20000,
      args: [
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        '--disable-extensions',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-breakpad',
        '--disable-crash-reporter',
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
    });
    return browser;
  } catch {
    throw new RenderError('Export.LaunchFailed');
  }
}

// 只输出已完成排版的纸页和打印样式。逐页检查 UTF-8 字节数，超限时不把整批内容传回进程。
async function printHtml(page) {
  const html = await page.evaluate(
    ({ policy, limit }) => {
      const styles = Array.from(document.head.querySelectorAll('style'), (style) => style.outerHTML).join('');
      const start =
        '<!DOCTYPE html><html><head><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="' +
        policy +
        '">' +
        styles +
        '</head><body>';
      const end = '</body></html>';
      const encoder = new TextEncoder();
      let size = encoder.encode(start + end).length;
      const parts = [start];
      for (const sheet of document.body.children) {
        const content = sheet.outerHTML;
        size += encoder.encode(content).length;
        if (size > limit) return null;
        parts.push(content);
      }
      parts.push(end);
      return parts.join('');
    },
    { policy: htmlPolicy, limit: renderLimits.outputBytes },
  );
  if (!html) throw new RenderError('Export.OutputLimit');
  return [Buffer.from(html, 'utf8')];
}

async function printPdf(page, pages) {
  const bytes = await page.pdf({
    printBackground: true,
    preferCSSPageSize: true,
    tagged: false,
    scale: 1,
    margin: { top: 0, bottom: 0, left: 0, right: 0 },
  });
  if (bytes.length > renderLimits.outputBytes) throw new RenderError('Export.OutputLimit');
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  if (pdf.getPageCount() !== pages.length) throw new RenderError('Export.PageMismatch');
  for (const [index, sheet] of pdf.getPages().entries()) {
    const width = (pages[index].width * 72) / 25.4;
    const height = (pages[index].height * 72) / 25.4;
    if (Math.abs(sheet.getWidth() - width) > 3 || Math.abs(sheet.getHeight() - height) > 3) {
      throw new RenderError('Export.PageMismatch');
    }
    // Chromium 取整会改变微型标签的纸张尺寸。按左上角对齐，不缩放矢量内容。
    sheet.translateContent(0, height - sheet.getHeight());
    sheet.setSize(width, height);
  }
  return [Buffer.from(await pdf.save({ useObjectStreams: true }))];
}

// 写入物理分辨率，让识别 pHYs 的软件按真实毫米数放置图片。Chromium 截图与 pngjs 均不带此块。
function resolution(png, dpi) {
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9, 0);
  chunk.write('pHYs', 4);
  chunk.writeUInt32BE(Math.round(dpi / 0.0254), 8);
  chunk.writeUInt32BE(Math.round(dpi / 0.0254), 12);
  chunk[16] = 1;
  chunk.writeInt32BE(crc32(chunk.subarray(4, 17)), 17);
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}

async function printPng(page, pages, output) {
  const cdp = await page.context().newCDPSession(page);
  const images = [];
  let top = 0;
  let bytes = 0;
  for (let i = 0; i < pages.length; ) {
    const { widthPx: w, heightPx: h } = pages[i];
    // 相邻同纸型小标签合并截图再逐页无损切分，避免大量微型底纸反复往返 Chromium。
    const limit = Math.min(80, Math.floor(7500 / h), Math.floor(11000000 / (w * h)));
    let count = 1;
    while (count < limit && pages[i + count]?.widthPx === w && pages[i + count].heightPx === h) count++;
    const cap = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: 0, y: top, width: w, height: h * count, scale: 1 },
    });
    const strip = Buffer.from(cap.data, 'base64');
    if (strip.readUInt32BE(16) !== w || strip.readUInt32BE(20) !== h * count)
      throw new RenderError('Export.PageMismatch');
    const raw = count > 1 && PNG.sync.read(strip).data;
    const size = w * h * 4;
    for (let j = 0; j < count; j++) {
      const png =
        count === 1
          ? strip
          : PNG.sync.write(
              {
                width: w,
                height: h,
                data: raw.subarray(j * size, (j + 1) * size),
              },
              { deflateLevel: 4, colorType: 2 },
            );
      const image = resolution(png, output.dpi);
      bytes += image.length;
      if (bytes > renderLimits.outputBytes) throw new RenderError('Export.OutputLimit');
      images.push(image);
    }
    i += count;
    top += h * count;
  }
  if (images.length === 1 || output.encoding === 'base64') return images;
  const entries = Object.fromEntries(
    images.map((file, i) => ['page-' + String(i + 1).padStart(4, '0') + '.png', file]),
  );
  return [Buffer.from(zipSync(entries, { level: 0 }))];
}

async function render(job) {
  const chrome = await openBrowser();
  // 浏览器进程可复用，上下文、页面、存储及脚本缓存仅属于本次请求。
  const context = await chrome.newContext({
    viewport: { width: 1260, height: 930 },
    deviceScaleFactor: 1,
    offline: true,
    locale: job.locale === 'en' ? 'en-US' : 'zh-CN',
    timezoneId: job.timeZone,
    serviceWorkers: 'block',
    acceptDownloads: false,
  });
  const guard = setTimeout(() => context.close().catch(() => {}), renderLimits.timeoutMs);
  try {
    const origin = 'http://render.invalid/';
    let denied = false;
    let scriptError = false;
    const csp =
      "default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-src 'self'; base-uri 'none'; form-action 'none'";
    await context.routeWebSocket('**/*', (socket) => {
      denied = true;
      return socket.close();
    });
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url === origin)
        return route.fulfill({
          headers: { 'content-security-policy': csp },
          contentType: 'text/html',
          body: '<!doctype html><meta charset="utf-8"><body style="margin:0"><script src="/layout.js"></script></body>',
        });
      if (url === origin + 'layout.js')
        return route.fulfill({ body: script, contentType: 'application/javascript; charset=utf-8' });
      denied = true;
      return route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    page.on('pageerror', () => {
      scriptError = true;
    });
    await page.goto(origin);
    await page.emulateMedia({ media: 'print' });
    const { pages, error, warning, issues } = await page.evaluate((input) => window.layout(input), job);
    if (error) throw new RenderError('Export.LayoutFailed', error);
    const format = job.output.format;
    let files;
    if (format === 'html') files = await printHtml(page);
    else if (format === 'pdf') files = await printPdf(page, pages);
    else files = await printPng(page, pages, job.output);
    if (denied || scriptError) throw new RenderError('Export.RenderFailed');
    if (files.some((file) => file.length > renderLimits.outputBytes)) throw new RenderError('Export.OutputLimit');
    return { pages, files, warning, ...(issues && { issues }) };
  } finally {
    clearTimeout(guard);
    await context.close().catch(() => {});
  }
}

async function stop() {
  if (stopping) return;
  stopping = true;
  const forced = setTimeout(() => process.exit(1), 3000);
  await browser?.close().catch(() => {});
  clearTimeout(forced);
  process.exit(0);
}

process.once('disconnect', stop);
process.once('SIGTERM', stop);
process.on('message', async ({ id, job }) => {
  if (!job) return stop();
  let response;
  try {
    response = { id, result: await render(job) };
  } catch (error) {
    response = {
      id,
      error: error instanceof RenderError ? error.message : 'Export.RenderFailed',
      detail: error.detail,
    };
  }
  if (process.connected && !stopping) process.send(response);
});

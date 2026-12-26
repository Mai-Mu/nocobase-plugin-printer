/**
 * Node.js 18+ 服务端接入示例。无需 npm 安装，不应打包进网页或手机应用。
 * 可单独复制此文件。命令行默认仅试渲染，正式提交必须指定 submit 和稳定的 requestId。
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

class PrinterError extends Error {
  constructor(status, message, response) {
    super(message);
    this.name = 'PrinterError';
    this.status = status;
    this.code = response.headers.get('X-Printer-Error');
    this.requestId = response.headers.get('X-Printer-Request');
    this.retryAfter = response.headers.get('Retry-After');
  }
}

function createPrinter({ base, token, appName, timeout = 110000 }) {
  const origin = new URL(base);
  if (
    origin.username ||
    origin.password ||
    origin.hash ||
    origin.search ||
    !(
      origin.protocol === 'https:' ||
      (origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
    )
  ) {
    throw new Error('请提供带 /api 的 HTTPS 地址，本机回环调试可以使用 HTTP');
  }
  if (!token) throw new Error('需要平台登录令牌 PLATFORM_TOKEN');
  if (!origin.pathname.endsWith('/')) origin.pathname += '/';

  async function call(action, input, options = {}) {
    if ((action === 'submit' || action === 'status') && !input.requestId) throw new Error('需要传入 requestId');
    const url = new URL(origin);
    url.pathname += 'printerApi:' + action;
    if (appName && appName !== 'main') url.searchParams.set('__appName', appName);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Printer-API-Version': '1',
        Authorization: 'Bearer ' + token,
      },
      redirect: 'error',
      body: JSON.stringify(input),
      signal: options.signal || AbortSignal.timeout(timeout),
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      throw new PrinterError(response.status, problem?.errors?.[0]?.message || 'HTTP ' + response.status, response);
    }
    const mimeType = response.headers.get('content-type')?.split(';')[0];
    const fileAction = action === 'submit' || action === 'render';
    if (fileAction && input.output?.encoding === 'binary') {
      const extension = { 'application/pdf': 'pdf', 'application/zip': 'zip', 'image/png': 'png' }[mimeType];
      if (!extension) throw new Error('服务未返回预期文件');
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length) throw new Error('文件为空');
      const header = (name) => response.headers.get('X-Printer-' + name);
      return {
        jobId: header('Job'),
        requestId: header('Request'),
        batchId: header('Batch'),
        pageCount: Number(header('Pages')),
        replayed: header('Replayed') === 'true',
        mimeType,
        warning: header('Warning') ? decodeURIComponent(header('Warning')) : undefined,
        files: [{ name: 'print.' + extension, buffer }],
      };
    }
    const { data } = await response.json();
    if (!data) throw new Error('未收到平台 data 对象');
    if (!fileAction) return data;
    if (!data.pageCount || data.files?.length !== (data.format === 'png' ? data.pageCount : 1))
      throw new Error('文件数量不符');
    return { ...data, files: data.files.map(({ name, base64 }) => ({ name, buffer: Buffer.from(base64, 'base64') })) };
  }
  return {
    match: (input, opts) => call('match', input, opts),
    render: (input, opts) => call('render', input, opts),
    submit: (input, opts) => call('submit', input, opts),
    status: (requestId, opts) => call('status', { requestId }, opts),
  };
}

async function main() {
  const [action = 'render', file = path.join(__dirname, 'example.json'), outputDir = 'printer-output'] =
    process.argv.slice(2);
  if (!['match', 'render', 'submit', 'status'].includes(action))
    throw new Error('请选择 match、render、submit 或 status');
  const printer = createPrinter({
    base: process.env.PRINTER_API_BASE,
    token: process.env.PLATFORM_TOKEN,
    appName: process.env.PRINTER_APP,
  });
  const input = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  if (action === 'match') {
    const { output, requestId, selection, ...query } = input;
    console.log(JSON.stringify(await printer.match(query), null, 2));
    return;
  }
  if (action === 'status') {
    console.log(JSON.stringify(await printer.status(input.requestId), null, 2));
    return;
  }
  const { files, ...meta } = await printer[action](input);
  // 只使用本地生成的文件名。重复请求也不会覆盖以前的成品。
  const dir = path.resolve(outputDir, randomUUID());
  await fs.mkdir(dir, { recursive: true });
  for (const [i, file] of files.entries()) {
    const ext = { 'application/pdf': 'pdf', 'application/zip': 'zip', 'image/png': 'png' }[meta.mimeType];
    if (!ext) throw new Error('未知的文件类型');
    await fs.writeFile(path.join(dir, String(i + 1).padStart(4, '0') + '.' + ext), file.buffer, { flag: 'wx' });
  }
  console.log(JSON.stringify({ ...meta, outputDir: dir }, null, 2));
}
module.exports = { createPrinter, PrinterError };
if (require.main === module) {
  main().catch((error) => {
    console.error(
      JSON.stringify({
        status: error.status,
        code: error.code,
        message: error.message,
        requestId: error.requestId,
        retryAfter: error.retryAfter,
      }),
    );
    process.exitCode = 1;
  });
}

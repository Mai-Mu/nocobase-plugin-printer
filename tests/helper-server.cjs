// 使用 server-print release/3.0 原始的消息处理和打印参数转换。隔离 Electron、进程、配置和日志，绝不访问真实设备。
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const socketIO = require('socket.io');

function load(root, file, deps) {
  const source = fs.readFileSync(path.join(root, 'src', file + '.js'), 'utf8');
  const module = { exports: {} };
  vm.runInNewContext(
    source,
    {
      module,
      setTimeout,
      clearTimeout,
      require(key) {
        if (!Object.hasOwn(deps, key)) throw new Error('未模拟的助手依赖 ' + key);
        return deps[key];
      },
    },
    { filename: 'PrintHelper/' + file + '.js' },
  );
  return module.exports;
}

async function startHelper(root) {
  const prints = [];
  const requests = [];
  const state = { printer: '隔离打印机-01', reject: false, disconnect: false, connections: 0 };
  class BrowserWindow {
    webContents = new EventEmitter();
    constructor() {
      this.webContents.print = (options, done) => {
        prints.push({ ...options, html: this.html, urlBytes: this.urlBytes });
        if (state.disconnect) io.disconnectSockets(true);
        done(!state.reject, 'error', state.reject ? '模拟缺纸' : undefined);
      };
    }
    loadURL(url) {
      this.urlBytes = Buffer.byteLength(url);
      if (!url.startsWith('data:text/html;charset=utf-8,')) throw new Error('助手加载了非内嵌文档');
      this.html = decodeURIComponent(url.slice(url.indexOf(',') + 1));
      this.webContents.emit('did-finish-load');
    }
    close() {}
    isDestroyed() {
      return false;
    }
  }
  const deps = {
    electron: {
      BrowserWindow,
      Notification: class {
        show() {}
      },
    },
    child_process: {
      exec: (_cmd, _opts, done) =>
        done(null, JSON.stringify(state.printer ? [{ Name: state.printer, Default: true }] : [])),
    },
    './logger': { scope: () => ({ info() {}, error() {}, warn() {}, write() {} }) },
    './update/device-reporter': { reportEvent() {} },
    './operation-gate': load(root, 'operation-gate', {}),
  };
  const printer = load(root, 'printer', deps);
  const helper = load(root, 'server', {
    ...deps,
    './printer': printer,
    './config': { PORT: 0 },
    '../package.json': { version: '3.0-test' },
    'socket.io': socketIO,
  });
  // 使用真实回环来源，route.fulfill 的虚拟页面在新版 Chrome 中会被归为公网。
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html lang="zh"><body style="margin:0"><main></main></body></html>');
  });
  const io = helper.initServer(server);
  io.on('connection', (socket) => {
    state.connections++;
    socket.onAny((event, input) =>
      requests.push({ event, id: input.requestId, size: Buffer.byteLength(JSON.stringify(input)) }),
    );
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const host = '127.0.0.1:' + server.address().port;
  return {
    prints,
    requests,
    state,
    host,
    // 即使测试环境里装了 PrintHelper，页面也只允许访问上面的随机回环端口。
    async isolate(page) {
      await page.addInitScript((target) => {
        const Native = window.WebSocket;
        window.WebSocket = class extends Native {
          constructor(raw, protocols) {
            const url = new URL(raw);
            if (url.origin !== 'ws://localhost:18765' || url.pathname !== '/socket.io/') throw new Error('非测试连接');
            url.host = target;
            super(url.href, protocols);
          }
        };
      }, host);
    },
    close: () => new Promise((resolve) => io.close(resolve)),
  };
}

module.exports = { startHelper };

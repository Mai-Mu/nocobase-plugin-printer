import { fork, type ChildProcess, type ForkOptions, type SpawnOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { renderLimits, type RenderJob, type RenderResult } from '../common/render';

export class RenderFailure extends Error {
  constructor(
    key: string,
    readonly status = 503,
    readonly detail?: string,
  ) {
    super(key);
  }
}

function startWorker() {
  const entry =
    path.basename(path.dirname(__dirname)) === 'src'
      ? path.resolve(__dirname, '../../.cache/renderer/worker.cjs')
      : path.resolve(__dirname, 'renderer/worker.cjs');
  // 框架按服务端引用复制驱动。这里仅读版本，不在主进程导入 Playwright 本体。
  if (
    !existsSync(entry) ||
    require('playwright-core/package.json').version !== require('../../package.json').dependencies['playwright-core']
  ) {
    throw new RenderFailure('Export.NotBuilt');
  }
  const env: NodeJS.ProcessEnv = {};
  // 不继承数据库、应用密钥、HTTP 代理、Node 预加载器和调试端口。
  for (const key of [
    'HOME',
    'USERPROFILE',
    'TEMP',
    'TMP',
    'TMPDIR',
    'ProgramW6432',
    'ProgramFiles',
    'ProgramFiles(x86)',
    'LOCALAPPDATA',
    'APPDATA',
    'SystemRoot',
    'WINDIR',
    'PATH',
    'ComSpec',
    'PATHEXT',
    'SystemDrive',
    'LANG',
    'TZ',
    'PRINTER_CHROME_PATH',
    'PLAYWRIGHT_BROWSERS_PATH',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const options: ForkOptions & Pick<SpawnOptions, 'windowsHide'> = {
    cwd: path.dirname(entry),
    env,
    serialization: 'advanced',
    execArgv: ['--max-old-space-size=384'],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  };
  return fork(entry, [], options);
}

interface Pending {
  id: number;
  job: RenderJob;
  resolve: (value: RenderResult) => void;
  reject: (error: RenderFailure) => void;
  cleanup: () => void;
}

interface Reply {
  id: number;
  result?: RenderResult;
  error?: string;
  detail?: string;
}

// 每个应用一次只排一批，限制队列长度和从入队开始的总等待时间。只在首次请求时启动子进程。
export class RenderQueue {
  private worker?: ChildProcess;
  private idle?: NodeJS.Timeout;
  private running?: Pending;
  private waiting: Pending[] = [];
  private sequence = 0;

  constructor(
    private spawn = startWorker,
    private limits = renderLimits,
  ) {}

  enqueue(job: RenderJob, signal: AbortSignal): Promise<RenderResult> {
    if (this.waiting.length >= this.limits.queue) throw new RenderFailure('Export.Busy', 429);
    if (signal.aborted) throw new RenderFailure('Export.Cancelled', 408);
    return new Promise((resolve, reject) => {
      const abort = () => cancel(new RenderFailure('Export.Cancelled', 408));
      const cancel = (error: RenderFailure) => {
        if (this.running === entry) {
          this.release();
          this.complete(entry, undefined, error);
        } else {
          this.waiting = this.waiting.filter((q) => q !== entry);
          entry.cleanup();
          reject(error);
        }
      };
      const timer = setTimeout(() => cancel(new RenderFailure('Export.Timeout', 504)), this.limits.timeoutMs);
      const entry: Pending = {
        job,
        id: ++this.sequence,
        resolve,
        reject,
        cleanup: () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
        },
      };
      signal.addEventListener('abort', abort, { once: true });
      this.waiting.push(entry);
      this.pump();
    });
  }

  private connect() {
    const child = this.spawn();
    this.worker = child;
    const lost = () => {
      if (child !== this.worker) return;
      this.release();
      if (this.running) this.complete(this.running, undefined, new RenderFailure('Export.WorkerFailed'));
    };
    child.once('error', lost);
    // Windows 下手动断开 IPC 后仅收到 exit，不能依赖 stdio 的 close 事件。
    child.once('exit', lost);
    child.once('disconnect', lost);
    child.on('message', (reply: Reply) => {
      const entry = this.running;
      if (this.worker !== child || !entry || entry.id !== reply.id) return;
      if (reply.result) return this.complete(entry, reply.result);
      const invalid = ['Export.LayoutFailed', 'Export.PageMismatch', 'Export.OutputLimit'].includes(reply.error);
      this.complete(
        entry,
        undefined,
        new RenderFailure(reply.error || 'Export.RenderFailed', invalid ? 422 : 503, reply.detail),
      );
    });
    return child;
  }

  private complete(entry: Pending, result?: RenderResult, error?: RenderFailure) {
    if (this.running !== entry) return;
    entry.cleanup();
    this.running = undefined;
    if (error) entry.reject(error);
    else entry.resolve(result);
    this.pump();
  }

  private pump() {
    if (this.running) return;
    clearTimeout(this.idle);
    const entry = this.waiting.shift();
    if (!entry) {
      if (this.worker) this.idle = setTimeout(() => this.release(), this.limits.idleMs);
      return;
    }
    this.running = entry;
    try {
      const child = this.worker ?? this.connect();
      child.send({ id: entry.id, job: entry.job }, (err) => {
        if (err && this.running === entry) {
          this.release();
          this.complete(entry, undefined, new RenderFailure('Export.WorkerFailed'));
        }
      });
    } catch (error) {
      this.release();
      this.complete(
        entry,
        undefined,
        error instanceof RenderFailure ? error : new RenderFailure('Export.WorkerFailed'),
      );
    }
  }

  private release() {
    clearTimeout(this.idle);
    const child = this.worker;
    this.worker = undefined;
    if (!child || child.exitCode != null || child.signalCode) return;
    const timer = setTimeout(() => child.kill('SIGKILL'), 4500);
    timer.unref();
    child.once('exit', () => clearTimeout(timer));
    if (child.connected) child.disconnect();
  }

  close() {
    const jobs = this.running ? [this.running, ...this.waiting] : this.waiting;
    this.waiting = [];
    this.running = undefined;
    for (const entry of jobs) {
      entry.cleanup();
      entry.reject(new RenderFailure('Export.Cancelled'));
    }
    this.release();
  }
}

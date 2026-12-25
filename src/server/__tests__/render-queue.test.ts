/** 必须在 import 前隔离测试数据库。 */
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
delete process.env.DB_DATABASE;
delete process.env.DB_HOST;
delete process.env.DB_PORT;
delete process.env.DB_USER;
delete process.env.DB_PASSWORD;
delete process.env.DB_TABLE_PREFIX;
delete process.env.DB_SCHEMA;
delete process.env.DB_TEST_PREFIX;

import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { renderLimits, type RenderJob } from '../../common/render';
import { RenderQueue } from '../render-queue';

const job: RenderJob = { groups: [], locale: 'zh', output: { format: 'pdf', encoding: 'binary', scope: 'sheet' } };
const signal = new AbortController().signal;
const result = { files: [Buffer.from('test')], pages: [{ width: 5, height: 5 }] };

function setup() {
  vi.useFakeTimers();
  const workers: any[] = [];
  const spawn = vi.fn(() => {
    const worker = Object.assign(new EventEmitter(), {
      send: vi.fn(),
      connected: true,
      disconnect: vi.fn(() => {
        worker.connected = false;
        worker.emit('disconnect');
        worker.emit('exit', 0);
      }),
      kill: vi.fn(),
      done: () => worker.emit('message', { id: worker.send.mock.calls.at(-1)[0].id, result }),
    });
    workers.push(worker);
    return worker as unknown as ChildProcess;
  });
  const queue = new RenderQueue(spawn, { ...renderLimits, timeoutMs: 500, idleMs: 20, queue: 1 });
  return { queue, spawn, workers };
}

afterEach(() => {
  vi.useRealTimers();
});

it('首次按需启动，排队复用，满队拒绝，空闲后回收', async () => {
  const { queue, spawn, workers } = setup();
  expect(spawn).not.toHaveBeenCalled();
  const one = queue.enqueue(job, signal);
  const two = queue.enqueue(job, signal);
  expect(() => queue.enqueue(job, signal)).toThrow('Export.Busy');
  expect(workers[0].send).toHaveBeenCalledTimes(1);
  workers[0].done();
  await expect(one).resolves.toEqual(result);
  workers[0].done();
  await expect(two).resolves.toEqual(result);
  expect(spawn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(21);
  expect(workers[0].disconnect).toHaveBeenCalledTimes(1);
  queue.close();
});

it('等待中取消不影响其他请求；运行中超时后使用新进程，丢弃旧回包', async () => {
  const { queue, workers } = setup();
  const one = queue.enqueue(job, signal);
  const abort = new AbortController();
  const waiting = queue.enqueue(job, abort.signal);
  abort.abort();
  await expect(waiting).rejects.toMatchObject({ status: 408 });
  vi.advanceTimersByTime(450);
  const next = queue.enqueue(job, signal);
  vi.advanceTimersByTime(51);
  await expect(one).rejects.toMatchObject({ status: 504 });
  expect(workers[0].disconnect).toHaveBeenCalled();
  workers[0].done();
  workers[1].done();
  await expect(next).resolves.toEqual(result);
  queue.close();
});

it('进程异常退出不阻断后续任务，应用停止时清空队列', async () => {
  const { queue, workers } = setup();
  const first = queue.enqueue(job, signal);
  const second = queue.enqueue(job, signal);
  workers[0].exitCode = 1;
  workers[0].emit('exit', 1);
  await expect(first).rejects.toMatchObject({ status: 503 });
  expect(workers[1].send).toHaveBeenCalledTimes(1);
  const last = queue.enqueue(job, signal);
  queue.close();
  await expect(second).rejects.toThrow('Export.Cancelled');
  await expect(last).rejects.toThrow('Export.Cancelled');
  expect(workers[1].disconnect).toHaveBeenCalled();
});

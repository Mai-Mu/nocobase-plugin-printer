// 复用 3.0 SDK 的连接生命周期用例，补测本插件依赖的消息关联及断线不重放。
import { afterEach, describe, expect, it, vi } from 'vitest';

const { io, success, error } = vi.hoisted(() => ({ io: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock('socket.io-client', () => ({ io }));
vi.mock('antd', () => ({ message: { success, error } }));
import { PrintService } from '../print-service';

function mockSocket() {
  const events = new Map<string, (...args: any[]) => void>();
  const managerEvents = new Map<string, (...args: any[]) => void>();
  const socket = {
    connected: false,
    emit: vi.fn(),
    sendBuffer: [],
    active: false,
    on: vi.fn((event, handler) => events.set(event, handler)),
    io: {
      on: vi.fn((event, handler) => managerEvents.set(event, handler)),
      off: vi.fn((event) => managerEvents.delete(event)),
    },
    connect: vi.fn(() => {
      socket.active = true;
    }),
    disconnect: vi.fn(() => {
      socket.connected = false;
      socket.active = false;
    }),
    removeAllListeners: vi.fn(() => events.clear()),
  };
  io.mockReturnValueOnce(socket);
  return { socket, events, managerEvents };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('本机打印服务连接恢复', () => {
  it('连接中和已连接时均复用连接，成功只提示一次', async () => {
    const { socket, events } = mockSocket();
    const service = new PrintService();
    const pending = service.connect();
    expect(service.connect()).toBe(pending);
    socket.connected = true;
    events.get('connect')();
    await pending;
    await service.ensureConnected();
    expect(io).toHaveBeenCalledOnce();
    expect(success).toHaveBeenCalledOnce();
  });

  it('首次连接重试耗尽不弹错误，下次检查可重新连接', async () => {
    const first = mockSocket();
    const service = new PrintService();
    const failed = expect(service.ensureConnected()).rejects.toThrow('reconnection failed');
    first.managerEvents.get('reconnect_failed')();
    await failed;
    expect(error).not.toHaveBeenCalled();
    const pending = service.connect();
    first.socket.connected = true;
    first.events.get('connect')();
    await pending;
    expect(first.socket.connect).toHaveBeenCalledTimes(2);
    expect(io).toHaveBeenCalledOnce();
  });

  it.each(['重试耗尽', '服务端主动断开'])('连接成功后%s，下次调用重新连接', async (reason) => {
    const first = mockSocket();
    const service = new PrintService();
    const initial = service.connect();
    first.socket.connected = true;
    first.events.get('connect')();
    await initial;
    first.socket.connected = false;
    first.socket.active = reason !== '服务端主动断开';
    first.events.get('disconnect')(reason === '服务端主动断开' ? 'io server disconnect' : 'transport close');
    if (reason === '重试耗尽') first.managerEvents.get('reconnect_failed')();
    const pending = service.connect();
    first.socket.connected = true;
    first.events.get('connect')();
    await pending;
    await service.ensureConnected();
    expect(io).toHaveBeenCalledOnce();
    expect(error).not.toHaveBeenCalled();
  });

  it('等待超时不打断共享连接，成功后清理定时器', async () => {
    vi.useFakeTimers();
    const fake = mockSocket();
    const service = new PrintService();
    const failed = expect(service.ensureConnected(100)).rejects.toThrow('Connection wait timeout');
    const other = service.ensureConnected(1000);
    await vi.advanceTimersByTimeAsync(100);
    await failed;
    expect(fake.socket.disconnect).not.toHaveBeenCalled();
    fake.socket.connected = true;
    fake.events.get('connect')();
    await other;
    expect(vi.getTimerCount()).toBe(0);
    service.disconnect();
  });

  it('主动断开取消等待并移除监听', async () => {
    const fake = mockSocket();
    const service = new PrintService();
    const failed = expect(service.ensureConnected()).rejects.toThrow('cancelled');
    service.disconnect();
    await failed;
    expect(fake.socket.removeAllListeners).toHaveBeenCalledOnce();
    expect(fake.managerEvents.size).toBe(0);
  });

  it('已连接允许强制重连，改地址后使用新地址', async () => {
    const first = mockSocket();
    const service = new PrintService();
    expect(service.init()).toBe(service);
    expect(io).not.toHaveBeenCalled();
    const initial = service.connect();
    first.socket.connected = true;
    first.events.get('connect')();
    await initial;
    const second = mockSocket();
    const retry = service.connect(true);
    expect(first.socket.disconnect).toHaveBeenCalledOnce();
    second.socket.connected = true;
    second.events.get('connect')();
    await retry;
    service.setConfig('http://localhost:18766');
    expect(second.socket.disconnect).toHaveBeenCalledOnce();
    const third = mockSocket();
    const next = service.connect();
    expect(io).toHaveBeenLastCalledWith('http://localhost:18766', expect.any(Object));
    third.socket.connected = true;
    third.events.get('connect')();
    await next;
    service.disconnect();
  });

  it('浏览器拒绝创建连接时结束等待，放行后可重连', async () => {
    io.mockImplementationOnce(() => {
      throw new Error('denied');
    });
    const service = new PrintService();
    await expect(service.ensureConnected(10)).rejects.toThrow('denied');
    const fake = mockSocket();
    const retry = service.ensureConnected();
    fake.socket.connected = true;
    fake.events.get('connect')();
    await retry;
    service.disconnect();
  });

  it('服务拒绝连接立即结束等待', async () => {
    const fake = mockSocket();
    const service = new PrintService();
    const failed = expect(service.ensureConnected()).rejects.toThrow('denied');
    fake.socket.active = false;
    fake.events.get('connect_error')(new Error('denied'));
    await failed;
    service.disconnect();
  });
});

async function connected() {
  const test = mockSocket();
  const service = new PrintService();
  const ready = service.connect();
  test.socket.connected = true;
  test.events.get('connect')();
  await ready;
  let value = 0;
  vi.stubGlobal('crypto', { getRandomValues: (buffer: Uint8Array) => buffer.fill(++value) });
  return { ...test, service };
}

describe('PrintHelper v2 消息关联', () => {
  it('同一连接乱序回包和错误事件不会串单', async () => {
    const { socket, events, service } = await connected();
    expect(io).toHaveBeenCalledWith('http://localhost:18765', expect.objectContaining({ transports: ['websocket'] }));
    const a = service.print('A');
    const b = service.print('B');
    await vi.waitFor(() => expect(socket.emit).toHaveBeenCalledTimes(2));
    const [[event, first], [, second]] = socket.emit.mock.calls;
    expect(event).toBe('print');
    expect(first.requestId).not.toBe(second.requestId);
    expect(first.data).toMatchObject({ html: 'A', copies: 1, silent: true });
    events.get('status')({ requestId: first.requestId, data: { success: false } });
    events.get('printResult')({ requestId: second.requestId, data: { success: false, message: '拒绝' } });
    events.get('printResult')({ requestId: second.requestId, data: { success: true } });
    events.get('printResult')({ requestId: first.requestId, data: { success: true, jobId: '01' } });
    await expect(a).resolves.toEqual({ success: true, jobId: '01' });
    await expect(b).resolves.toEqual({ success: false, message: '拒绝' });
    service.disconnect();
  });

  it('断开后拒绝当前任务，恢复连接时不重发', async () => {
    const { socket, events, service } = await connected();
    const pending = expect(service.print('A')).rejects.toMatchObject({ code: 'SERVICE_DISCONNECTED' });
    await vi.waitFor(() => expect(socket.emit).toHaveBeenCalledOnce());
    socket.connected = false;
    events.get('disconnect')('transport close');
    await pending;
    socket.connected = true;
    events.get('connect')();
    await service.ensureConnected();
    expect(socket.emit).toHaveBeenCalledOnce();
    service.disconnect();
  });

  it('清除心跳过期进入发送缓冲的任务，保留无关请求', async () => {
    const { socket, service } = await connected();
    const other = { data: ['status', { requestId: 'other' }] };
    socket.sendBuffer.push(other);
    socket.emit.mockImplementationOnce((...data) => {
      socket.sendBuffer.push({ data });
    });
    await expect(service.print('A')).rejects.toMatchObject({ code: 'SERVICE_DISCONNECTED' });
    expect(socket.sendBuffer).toEqual([other]);
    service.disconnect();
  });

  it('60 秒没有回执时结果未知，迟到响应不能完成下次请求', async () => {
    vi.useFakeTimers();
    const { socket, events, service } = await connected();
    const waiting = expect(service.print('A')).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(60000);
    await waiting;
    const next = service.print('B');
    await vi.advanceTimersByTimeAsync(1);
    const [[, first], [, second]] = socket.emit.mock.calls;
    events.get('printResult')({ requestId: first.requestId, data: { success: true } });
    events.get('printResult')({
      requestId: second.requestId,
      data: null,
      error: { code: 'OPERATION_FAILED', message: '模拟异常' },
    });
    await expect(next).rejects.toMatchObject({ code: 'OPERATION_FAILED' });
    expect(vi.getTimerCount()).toBe(0);
    service.disconnect();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { prepareSilentPrint } from '../output';

vi.mock('../../print/sheets', () => ({
  paperStyle: ({ width, height }) => `@page { size: ${width}mm ${height}mm; margin: 0; }`,
}));
const t = (key: string, values?: Record<string, unknown>) => key + (values ? JSON.stringify(values) : '');
const paper = { width: 35, height: 5 };
const sheet = (text: string) => {
  const element = document.createElement('div');
  element.className = 'sheet';
  element.textContent = text;
  return element;
};
function mockService() {
  const print = vi.fn(async (_html: string, _options: object) => ({ success: true, jobId: 'ok' }));
  return {
    isConnected: true,
    ensureConnected: vi.fn().mockResolvedValue(undefined),
    getStatus: vi.fn().mockResolvedValue({ running: true, defaultPrinter: 'A' }),
    print,
  };
}

describe('静默打印 · 物理纸页', () => {
  it('按画板分批、保持原顺序、份数不翻倍，先整批登记一次', async () => {
    const service = mockService();
    const before = vi.fn(async () => {
      expect(service.print).not.toHaveBeenCalled();
    });
    const batch = await prepareSilentPrint(t, service);
    batch.append(sheet('第一张<文本>'), paper, 0);
    batch.append(sheet('第二张'), paper, 0);
    batch.append(sheet('单据'), { width: 210, height: 297 }, 1);
    batch.append(sheet('另一模板'), { width: 210, height: 297 }, 2);
    const result = await batch.submit(before);
    expect(before).toHaveBeenCalledOnce();
    expect(service.getStatus).toHaveBeenCalledOnce();
    expect(result.map(({ firstPage, lastPage }) => [firstPage, lastPage])).toEqual([
      [1, 2],
      [3, 3],
      [4, 4],
    ]);
    const [[first, a], [second, b]] = service.print.mock.calls;
    expect(first).toContain('35mm 5mm');
    expect(first).toMatch(/第一张&lt;文本&gt;.*第二张/);
    expect(first).not.toContain('单据');
    expect(second).toContain('单据');
    expect(second).not.toContain('另一模板');
    expect(a).toMatchObject({
      printer: 'A',
      pageSize: { width: 35000, height: 5000 },
      margins: { marginType: 'none' },
      landscape: true,
      copies: 1,
      silent: true,
    });
    expect(b).toMatchObject({ pageSize: { width: 210000, height: 297000 }, landscape: false });
    await expect(batch.submit(before)).rejects.toThrow('SDK.Replayed');
    expect(before).toHaveBeenCalledOnce();
    expect(service.print).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['字', 110000],
    ['X', 500000],
    ['"', 300000],
  ] as const)('按数据 URL、UTF-8 或转义后大小分包 %s', async (ch, n) => {
    const service = mockService();
    const batch = await prepareSilentPrint(t, service);
    for (const no of [1, 2]) batch.append(sheet(no + ch.repeat(n)), paper, 0);
    const jobs = await batch.submit(vi.fn());
    expect(jobs).toHaveLength(2);
    for (const [html, options] of service.print.mock.calls) {
      expect(Buffer.byteLength(JSON.stringify({ requestId: 'x'.repeat(36), data: { ...options, html } }))).toBeLessThan(
        1000000,
      );
      expect(encodeURIComponent(html).length).toBeLessThan(2000000);
    }
  });

  it('单页放不下时，之前的小页也不发送', async () => {
    const service = mockService();
    const batch = await prepareSilentPrint(t, service);
    batch.append(sheet('首张'), paper, 0);
    expect(() => batch.append(sheet('照片'.repeat(165000)), paper, 0)).toThrow('Helper.LargePage');
    expect(service.print).not.toHaveBeenCalled();
  });

  it('连接失败、旧助手没有 v2 状态、无设备或排版时断开都不计次', async () => {
    const service = mockService();
    service.ensureConnected.mockRejectedValueOnce(new Error('offline'));
    await expect(prepareSilentPrint(t, service)).rejects.toThrow('Helper.Unavailable');
    const before = vi.fn();
    for (const [status, connected, reason] of [
      [null, true, 'Helper.NoStatus'],
      [{ running: true, defaultPrinter: '' }, true, 'Helper.NoPrinter'],
      [{ running: true, defaultPrinter: 'A' }, false, 'Helper.NoStatus'],
    ] as const) {
      const batch = await prepareSilentPrint(t, service);
      batch.append(sheet('x'), paper, 0);
      service.getStatus.mockResolvedValueOnce(status);
      service.isConnected = connected;
      await expect(batch.submit(before)).rejects.toThrow(reason);
    }
    expect(before).not.toHaveBeenCalled();
    expect(service.print).not.toHaveBeenCalled();
  });

  it('快照失效或幂等重放不会下发；落账后断线不重连补发', async () => {
    const service = mockService();
    for (const fail of [true, false]) {
      const batch = await prepareSilentPrint(t, service);
      batch.append(sheet('x'), paper, 0);
      await expect(
        batch.submit(async () => {
          if (fail) throw new Error('SDK.Replayed');
          service.isConnected = false;
        }),
      ).rejects.toThrow(fail ? 'SDK.Replayed' : 'Helper.NotSent');
    }
    expect(service.print).not.toHaveBeenCalled();
  });

  it.each([true, false])('第 2 包失败显示已提交页数，停止其余任务，异常=%s', async (transport) => {
    const service = mockService();
    service.print.mockResolvedValueOnce({ success: true, jobId: '01' });
    if (transport)
      service.print.mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'REQUEST_TIMEOUT' }));
    else service.print.mockResolvedValueOnce({ success: false, message: '缺纸' } as any);
    const batch = await prepareSilentPrint(t, service);
    for (let i = 0; i < 3; i++) batch.append(sheet('页' + i), paper, i);
    const before = vi.fn();
    await expect(batch.submit(before)).rejects.toThrow(
      transport ? /"done":1.*Helper.Unknown.*REQUEST_TIMEOUT/ : /"done":1.*缺纸/,
    );
    expect(before).toHaveBeenCalledOnce();
    expect(service.print).toHaveBeenCalledTimes(2);
  });
});

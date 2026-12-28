import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExportButtons } from '../ExportButtons';
import { exportFile, fileName } from '../export-derive';

vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('@nocobase/client', () => ({ Plugin: class {} }));

const t = (key: string) => key;
const request = { kind: 'business', ids: [2, 3], snapshot: { at: 'test', digest: 'abc' } };
const source = (download: any) => ({ download, name: '物料/样例', values: () => request });
const clicks: string[] = [];

beforeEach(() => {
  clicks.length = 0;
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, {
      createObjectURL: vi.fn(() => 'blob:test'),
      revokeObjectURL: vi.fn(),
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    clicks.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('PDF 下载只发原业务请求及快照，不发页面上的模板或数据，不重复提交', async () => {
  const onBusy = vi.fn();
  let finish;
  const download = vi.fn(
    (_input: Record<string, unknown>) =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<ExportButtons {...source(download)} onBusy={onBusy} disabled={false} description="整批" />);
  const pdf = screen.getByText('Export.PDF');
  fireEvent.click(pdf);
  fireEvent.click(pdf);
  expect(download).toHaveBeenCalledTimes(1);
  expect(download.mock.calls[0][0]).toEqual({
    ...request,
    timeZone: expect.any(String),
    output: { format: 'pdf', encoding: 'binary', scope: 'sheet' },
  });
  expect(screen.getByText('Export.PNG').closest('button').disabled).toBe(true);
  finish({ data: new Blob(['file'], { type: 'application/pdf' }), headers: {} });
  await waitFor(() => expect(clicks).toEqual(['物料_样例.pdf']));
  expect(onBusy.mock.calls).toEqual([[true], [false]]);
});

it('仅允许 HTML 的场景导出单个文档，不发送 PNG 分辨率', async () => {
  const download = vi.fn(async (_input: any) => ({
    data: new Blob(['<!DOCTYPE html>'], { type: 'text/html; charset=utf-8' }),
    headers: {},
  }));
  render(
    <ExportButtons {...source(download)} formats={['html']} onBusy={vi.fn()} disabled={false} description="整批" />,
  );
  expect(screen.queryByText('Export.PDF')).toBeNull();
  expect(screen.queryByText('Export.PNG')).toBeNull();
  fireEvent.click(screen.getByText('Export.HTML'));
  await waitFor(() => expect(clicks).toEqual(['物料_样例.html']));
  expect(download.mock.calls[0][0].output).toEqual({ format: 'html', encoding: 'binary', scope: 'sheet' });
});

it('PNG 默认 300 dpi，下拉可选 600 dpi，多页按 ZIP 下载', async () => {
  const download = vi.fn(async (_input: any) => ({
    data: new Blob(['zip'], { type: 'application/zip' }),
    headers: {},
  }));
  render(<ExportButtons {...source(download)} onBusy={vi.fn()} disabled={false} description="整批" />);
  fireEvent.click(screen.getByText('Export.PNG'));
  await waitFor(() => expect(clicks).toEqual(['物料_样例.zip']));
  expect(download.mock.calls[0][0].output.dpi).toBe(300);
  fireEvent.click(screen.getByLabelText('Export.Resolution'));
  fireEvent.click(await screen.findByText('Export.PNG · 600 dpi'));
  await waitFor(() => expect(clicks.length).toBe(2));
  expect(download.mock.calls[1][0].output).toMatchObject({ format: 'png', dpi: 600 });
});

it('错误文件不会下载，能提取 Blob 中的服务端提示，关闭后忽略迟到响应', async () => {
  const controller = new AbortController();
  const fail = async () => {
    throw { response: { data: { text: async () => '{"errors":[{"message":"请重新预览"}]}' } } };
  };
  await expect(exportFile(source(fail), 'pdf', 300, controller.signal, t)).rejects.toThrow('请重新预览');
  const login = async () => ({ data: new Blob(['login'], { type: 'text/html' }) });
  await expect(exportFile(source(login), 'png', 203, controller.signal, t)).rejects.toThrow('Export.RenderFailed');
  controller.abort();
  await expect(exportFile(source(login), 'png', 203, controller.signal, t)).rejects.toBeDefined();
  expect(clicks).toEqual([]);
  expect(fileName('..', 'png')).toBe('print.png');
});

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrinterButton, getPrinter } from '../../../../sdk/web';
import { PrinterProvider } from '../Provider';
import { createPrinter } from '../service';
import { miniTemplate } from '../../samples/label-5x5';

const request = vi.fn();
let runtime: ReturnType<typeof createPrinter>;
const physical = vi.fn();
const before = vi.fn();
const matches = [
  { code: 'A', name: '产品', count: 1, total: 1 },
  { code: 'B', name: '明细', count: 1, total: 1 },
];
let info: any;
let replayed = false;

vi.mock('@nocobase/client', () => ({ Plugin: class {}, usePlugin: () => runtime }));
vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('../../usePrinter', () => ({ usePrinterCollections: () => [] }));
vi.mock('../../print', () => ({
  BusinessPreview: ({ data, onReady }) => {
    React.useEffect(() => {
      onReady(true);
    }, [onReady]);
    return <div data-testid="image">{data[0].code}</div>;
  },
  printBusiness: async (groups, _t, issue) => {
    before(groups);
    await issue();
    physical(groups[0].code);
  },
}));

beforeEach(() => {
  runtime = createPrinter({ request } as any, String);
  info = {
    code: 'BOX',
    name: '装箱',
    typeCode: 'T',
    collectionName: 'boxes',
    preview: true,
    printMode: 'auto',
    revision: 4,
    previewFields: [],
    formats: ['png'],
    dpi: 600,
    scope: 'label',
    count: true,
  };
  replayed = false;
  request.mockImplementation(async ({ url, data, responseType }) => {
    if (responseType === 'blob') return { data: new Blob(['ok'], { type: 'image/png' }), headers: {} };
    const code = data.templateCode ?? 'A';
    const payload = {
      scenes: [info],
      match: { scene: info, matches },
      prepare: {
        scene: info,
        matches,
        snapshot: { at: 'now', digest: code },
        groups: [
          {
            code,
            name: '模板' + code,
            template: miniTemplate,
            category: 'LABEL',
            ids: [7],
            data: [{ code }],
          },
        ],
      },
      issue: { jobId: 'job', batchId: 21, requestId: data.requestId, replayed },
      render: { format: 'png', pageCount: 1 },
      submit: { batchId: 22 },
      status: { status: 'completed' },
    }[url.split(':')[1]];
    return { data: { data: payload } };
  });
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, { createObjectURL: () => 'blob:preview', revokeObjectURL: vi.fn() }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('复制版 SDK 与应用共用一个实例，按场景预览，切模板后带最新快照导出和提交', async () => {
  const done = vi.fn();
  expect(getPrinter({ pm: { get: () => runtime } })).toBe(runtime.printer);
  render(
    <PrinterProvider runtime={runtime}>
      <PrinterButton sceneCode="BOX" recordIds={[7]} onResult={done}>
        打印标签
      </PrinterButton>
    </PrinterProvider>,
  );
  fireEvent.click(screen.getByText('打印标签'));
  expect((await screen.findByTestId('image', {}, { timeout: 10000 })).textContent).toBe('A');
  expect(screen.queryByText('Export.PDF')).toBeNull();
  const box = screen.getByRole('combobox', { name: '当前模板' });
  fireEvent.mouseDown(box);
  fireEvent.click(await screen.findByText(/^明细 · B/));
  await waitFor(() => expect(screen.getByTestId('image').textContent).toBe('B'));
  fireEvent.click(screen.getByText('Export.PNG'));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'printerSdk:render',
        responseType: 'blob',
        data: expect.objectContaining({
          sceneCode: 'BOX',
          revision: 4,
          templateCode: 'B',
          snapshot: { at: 'now', digest: 'B' },
          output: { format: 'png', scope: 'label', dpi: 600, encoding: 'binary' },
        }),
      }),
    ),
  );
  await waitFor(() => expect(screen.getByText('打印全部 (1)').closest('button').disabled).toBe(false));
  fireEvent.click(screen.getByText('打印全部 (1)'));
  await waitFor(() => expect(done).toHaveBeenCalledWith(expect.objectContaining({ status: 'submitted', batchId: 21 })));
  expect(physical).toHaveBeenCalledWith('B');
  expect(request.mock.calls.at(-1)[0]).toMatchObject({
    url: 'printerSdk:issue',
    data: { sceneCode: 'BOX', templateCode: 'B', revision: 4, snapshot: { digest: 'B' } },
  });
  expect(request.mock.calls.at(-1)[0].data).not.toHaveProperty('groups');
}, 15000);

it('手选取消不打印，页面并发操作受到保护，场景预览不更新源表时提示正确', async () => {
  info = { ...info, printMode: 'manual', preview: false };
  render(<PrinterProvider runtime={runtime} />);
  let first: ReturnType<typeof runtime.printer.print>;
  await act(async () => {
    first = runtime.printer.print('BOX', [7]);
  });
  await screen.findByRole('dialog', { name: /^选择打印模板/ });
  await expect(runtime.printer.print('BOX', [7])).rejects.toThrow('SDK.Busy');
  fireEvent.click(screen.getByText(/取\s*消/));
  await expect(first).resolves.toEqual({ status: 'cancelled' });
  expect(physical).not.toHaveBeenCalled();
  info = { ...info, preview: true, count: false, formats: [] };
  await act(async () => {
    first = runtime.printer.print({ sceneCode: 'BOX', data: { code: 'X' } });
  });
  await screen.findByLabelText(/SDK.NoCount/);
  expect(screen.queryByText('Export.PNG')).toBeNull();
  fireEvent.click(screen.getByText(/关\s*闭/));
  await expect(first).resolves.toEqual({ status: 'cancelled' });
});

it('未提供回调的按钮也会提交，关闭预览直接打印，重放不重复弹框', async () => {
  info = { ...info, preview: false };
  const failed = vi.fn();
  render(
    <PrinterProvider runtime={runtime}>
      <PrinterButton typeCode="T" data={{ code: 'demo' }} onError={failed} />
    </PrinterProvider>,
  );
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(physical).toHaveBeenCalledTimes(1));
  expect(request.mock.calls.at(-1)[0]).toMatchObject({
    url: 'printerSdk:issue',
    data: { sceneCode: 'BOX', typeCode: 'T', revision: 4 },
  });
  replayed = true;
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: 'SDK.Replayed' })));
  expect(physical).toHaveBeenCalledTimes(1);
});

it('场景列表、试渲染、正式取文件及查回执共用平台 API 客户端，支持取消', async () => {
  const input = { sceneCode: 'BOX', recordIds: [1] };
  const ctrl = new AbortController();
  expect((await runtime.printer.scenes())[0].code).toBe('BOX');
  await runtime.printer.render(input, ctrl.signal);
  expect(request).toHaveBeenLastCalledWith(
    expect.objectContaining({
      url: 'printerSdk:render',
      signal: ctrl.signal,
      data: expect.objectContaining({ output: { encoding: 'base64' } }),
    }),
  );
  expect(await runtime.printer.submit({ ...input, requestId: 'box-1' })).toMatchObject({ batchId: 22 });
  expect(await runtime.printer.status('box-1')).toEqual({ status: 'completed' });
  await expect(runtime.printer.print(input)).rejects.toThrow('SDK.Unavailable');
});

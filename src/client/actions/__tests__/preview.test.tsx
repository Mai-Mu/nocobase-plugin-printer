import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { defaults } from '../../print/layout-derive';
import { drawSheets, paginate } from '../../print/sheets';
import { miniTemplate } from '../../samples/label-5x5';
import { previewPages } from '../actions-derive';
import { Preview } from '../Preview';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('../../usePrinter', () => ({ usePrinterCollections: () => [] }));
vi.mock('../../print/sheets', () => ({
  labelRenderer: () => null,
  businessRenderers: (panels: unknown[]) => panels.map(() => vi.fn()),
  drawSheets: vi.fn(async () => ({})),
  paginate: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('业务预览按拼版页跳转，替换展示字段，保留整批打印数量', async () => {
  const rows = Array.from({ length: 53 }, (_, i) => ({ qr: 'QR-' + (i + 1) }));
  const items = previewPages(
    [
      {
        name: 'Mini',
        code: 'MINI',
        template: miniTemplate,
        category: 'LABEL',
        layout: { ...defaults(miniTemplate.panels[0]), enabled: true },
        data: rows,
        display: rows,
      },
    ],
    ['qr'],
  );
  const print = vi.fn();
  render(<Preview items={items} onPrint={print} busy={false} onClose={vi.fn()} />);
  const calls = vi.mocked(drawSheets).mock.calls;
  await waitFor(() => expect(calls.length).toBe(1));
  expect(calls[0][1]).toMatchObject({ pages: 11, count: 53, plan: { width: 35, height: 5, capacity: 5 } });
  expect(calls[0][4].page).toBe(0);
  expect(screen.getByText('QR-5')).toBeTruthy();
  expect(screen.queryByText('QR-6')).toBeNull();
  const input = screen.getByLabelText('Print.Page');
  act(() => input.focus());
  fireEvent.change(input, { target: { value: '11' } });
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
  await waitFor(() => expect(calls.length).toBe(2));
  expect(calls[1][4].page).toBe(10);
  expect(screen.queryByText('QR-5')).toBeNull();
  expect(screen.getByText('QR-53')).toBeTruthy();
  const button = screen.getByText('打印全部 (53)').closest('button');
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  expect(print).toHaveBeenCalledTimes(1);
});

it('预览第二张单据只排这一条，错误包含真实记录号，禁止提交整批', async () => {
  const data = [{ code: 'A' }, { code: 'B' }];
  const items = previewPages([
    { name: '领料单', code: 'DOC', template: miniTemplate, category: 'DOCUMENT', data, ids: [100, 357] },
  ]);
  vi.mocked(paginate).mockImplementationOnce(async (job, render, signal, ids) => {
    throw new Error('数据 ID ' + ids[0] + ' · 明细行 5');
  });
  render(<Preview items={items} initialPage={1} onPrint={vi.fn()} busy={false} onClose={vi.fn()} />);
  expect(await screen.findByText('数据 ID 357 · 明细行 5')).toBeTruthy();
  expect(paginate).toHaveBeenCalledTimes(1);
  expect(vi.mocked(paginate).mock.calls[0][0].rows).toEqual([data[1]]);
  expect(screen.getByText('打印全部 (2)').closest('button').disabled).toBe(true);
  expect(drawSheets).not.toHaveBeenCalled();
});

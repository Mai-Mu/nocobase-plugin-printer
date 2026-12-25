import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { miniTemplate } from '../../samples/label-5x5';
import { defaults } from '../../print/layout-derive';
import { drawSheets } from '../../print/sheets';
import { registerPrinterActions } from '../index';
import '../BusinessDialog';
import type { PrintConfig } from '../actions-derive';

const api = { post: vi.fn(), download: vi.fn() };
const submitted = vi.fn();
const refresh = vi.fn();

vi.mock('@formily/react', () => ({ useField: () => ({}), useFieldSchema: () => ({ 'x-uid': 'action' }) }));
vi.mock('@nocobase/client', () => ({
  Plugin: class {},
  Action: ({ onClick, loading }) => (
    <button disabled={loading} onClick={onClick}>
      执行
    </button>
  ),
  ButtonEditor: () => null,
  SchemaSettingsLinkageRules: () => null,
  RemoveButton: () => null,
  SchemaSettings: class {},
  SchemaSettingAccessControl: {},
  withDynamicSchemaProps: (Component) => Component,
  useDesignable: () => ({}),
  useCollection: () => ({ name: 'items' }),
  useCollectionRecordData: () => ({}),
  usePerformanceTableBlockContext: () => ({ selectedRowData: [{ id: 1 }, { id: 2 }] }),
  useDataBlockRequest: () => ({ refresh }),
  useAPIClient: () => ({}),
}));
vi.mock('../History', () => ({ History: () => null }));
vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('../../usePrinter', () => ({ usePrinterAPI: () => api, usePrinterCollections: () => [] }));
vi.mock('../../print', async () => ({
  ...(await vi.importActual<typeof import('../../print')>('../../print')),
  printBusiness: async (groups, _t, beforePrint) => {
    await beforePrint();
    submitted(groups);
  },
}));
vi.mock('../../print/sheets', () => ({
  labelRenderer: () => null,
  businessRenderers: (panels: unknown[]) => panels.map(() => vi.fn()),
  drawSheets: vi.fn(async () => ({})),
  paginate: vi.fn(),
}));

const matches = ['A', 'B', 'C'].map((code) => ({ code, name: '模板' + code, total: 2, count: 2 }));
function prepared(code: string, candidates = matches) {
  const group = {
    code,
    name: '模板' + code,
    template: miniTemplate,
    category: 'LABEL',
    ids: [1, 2],
    layout: code === 'B' ? { ...defaults(miniTemplate.panels[0]), enabled: true } : null,
    data: [{ qr: code + '1' }, { qr: code + '2' }],
    display: [{ code: code + '1' }, { code: code + '2' }],
  };
  return { groups: [group], snapshot: { at: 'now', digest: code }, matches: candidates };
}

function start(printMode: PrintConfig['printMode'], previewBeforePrint = true) {
  let Action;
  registerPrinterActions({
    addComponents: ({ PrinterAction }) => {
      Action = PrinterAction;
    },
    schemaSettingsManager: { add: vi.fn() },
    schemaInitializerManager: { addItem: vi.fn() },
  });
  const printConfig: PrintConfig = {
    title: '测试',
    typeCode: 't',
    printMode,
    templateCode: printMode === 'fixed' ? 'A' : undefined,
    collectionName: 'items',
    fieldName: 'id',
    source: 'test',
    previewBeforePrint,
    previewFields: ['code'],
    selectionMode: 'multiple',
  };
  render(<Action printConfig={printConfig} />);
  fireEvent.click(screen.getByText('执行'));
}

async function choose(code: string) {
  const box = await screen.findByRole('combobox', { name: '当前模板' });
  fireEvent.mouseDown(box);
  const label = code ? new RegExp('^模板' + code + ' · ' + code) : /^逐条自动匹配$/;
  fireEvent.click(await screen.findByText(label));
}

const button = () => screen.getByText('打印全部 (2)').closest('button');
const ready = () => waitFor(() => expect(button().disabled).toBe(false), { timeout: 5000 });

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, { createObjectURL: () => 'blob:preview', revokeObjectURL: vi.fn() }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  api.download.mockImplementation(async ({ output }) => ({
    data: new Blob(['ok'], { type: output.format === 'pdf' ? 'application/pdf' : 'image/png' }),
    headers: {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  api.post.mockReset();
});

it('自动预览直接打开，翻页后切换到拼版，PDF、PNG、打印与提交用同一份新快照', async () => {
  api.post.mockImplementation(async (action, input) =>
    action === 'prepare' ? prepared(input.templateCode || 'A') : {},
  );
  start('auto');
  await ready();
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('选择打印模板')).toBeNull();
  fireEvent.click(screen.getByLabelText('下一条'));
  await screen.findByText('A2');
  await choose('B');
  await screen.findByText('B1');
  await ready();
  expect(screen.getByText('B2')).toBeTruthy();
  expect(screen.getByLabelText('Print.Next')).toHaveProperty('disabled', true);
  const calls = vi.mocked(drawSheets).mock.calls;
  expect(calls[calls.length - 1][1]).toMatchObject({ pages: 1, plan: { capacity: 5 } });
  expect(calls[calls.length - 1][4].page).toBe(0);
  for (const format of ['PDF', 'PNG']) {
    fireEvent.click(screen.getByText('Export.' + format));
    await waitFor(() =>
      expect(api.download).toHaveBeenLastCalledWith(
        expect.objectContaining({
          templateCode: 'B',
          kind: 'business',
          ids: [1, 2],
          snapshot: prepared('B').snapshot,
          output: expect.objectContaining({ format: format.toLowerCase() }),
        }),
        expect.anything(),
      ),
    );
    await ready();
  }
  expect(api.post.mock.calls.map(([action]) => action)).toEqual(['prepare', 'prepare']);
  fireEvent.click(button());
  await waitFor(() => expect(submitted).toHaveBeenCalledWith(prepared('B').groups));
  expect(api.post).toHaveBeenLastCalledWith(
    'issue',
    expect.objectContaining({ templateCode: 'B', printMode: 'auto', snapshot: prepared('B').snapshot }),
  );
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('打印预览')).toBeNull();
});

it('手动模式优先预览整批适用项，部分匹配给出提示，准备失败允许原地更换或重试', async () => {
  const manual = [{ ...matches[0], count: 1 }, matches[1]];
  let retry = false;
  api.post.mockImplementation(async (action, input) => {
    if (action === 'match') return manual;
    if (input.templateCode === 'A' && !retry) throw new Error('A 缺少必填字段');
    const { groups, snapshot } = prepared(input.templateCode);
    return { groups, snapshot };
  });
  start('manual');
  await ready();
  expect(screen.getByText('B1')).toBeTruthy();
  expect(screen.queryByText('选择打印模板')).toBeNull();
  await choose('A');
  expect(await screen.findByText('A 缺少必填字段')).toBeTruthy();
  expect(screen.getByText(/部分记录不匹配/)).toBeTruthy();
  expect(screen.queryByText('打印全部 (2)')).toBeNull();
  expect(screen.queryByText('Export.PDF')).toBeNull();
  retry = true;
  fireEvent.click(screen.getByText(/^重\s*试$/));
  await screen.findByText('A1');
  await ready();
  expect(api.post.mock.calls.filter(([name]) => name === 'match')).toHaveLength(1);
  fireEvent.click(screen.getByText(/^关\s*闭$/));
  expect(submitted).not.toHaveBeenCalled();
  expect(screen.queryByText('选择打印模板')).toBeNull();
});

it('快速改选时取消旧请求，即使返回较晚也不覆盖当前预览', async () => {
  let finish: (job: ReturnType<typeof prepared>) => void;
  api.post.mockImplementation(async (_action, input) =>
    input.templateCode === 'B'
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : prepared(input.templateCode || 'A'),
  );
  start('auto');
  await ready();
  await choose('B');
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
  const signal = api.post.mock.calls[1][2];
  expect(screen.queryByText('打印全部 (2)')).toBeNull();
  await choose('C');
  await screen.findByText('C1');
  expect(signal.aborted).toBe(true);
  await act(async () => finish(prepared('B')));
  expect(screen.getByText('C1')).toBeTruthy();
  expect(screen.queryByText('B1')).toBeNull();
});

it('自动首选模板缺少必填值时，仍能改选整批匹配项，关闭时中断未完成的准备', async () => {
  api.post.mockImplementation(async (action, input) => {
    if (action === 'match') return matches;
    if (!input.templateCode) throw Object.assign(new Error('必填值缺失'), { response: { status: 400 } });
    if (input.templateCode === 'C') return new Promise(() => {});
    return prepared(input.templateCode);
  });
  start('auto');
  await screen.findByText('必填值缺失', {}, { timeout: 5000 });
  await choose('B');
  await ready();
  expect(screen.getByText('B1')).toBeTruthy();
  await choose('C');
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(4));
  const signal = api.post.mock.calls[3][2];
  fireEvent.click(screen.getByRole('button', { name: /close/i }));
  expect(signal.aborted).toBe(true);
  expect(submitted).not.toHaveBeenCalled();
});

it('自动分组可切到整批通用版并恢复原来的逐条匹配', async () => {
  const common = [matches[1]];
  const mixed = prepared('A', common);
  mixed.groups = ['A', 'C'].map((code, i) => ({
    ...prepared(code).groups[0],
    ids: [i + 1],
    data: [{ qr: code }],
    display: [{ code }],
  }));
  api.post.mockImplementation(async (_action, input) => (input.templateCode ? prepared('B', common) : mixed));
  start('auto');
  await ready();
  await choose('B');
  await screen.findByText('B1');
  await choose('');
  await screen.findByText('模板A');
  expect(api.post.mock.calls[api.post.mock.calls.length - 1][1].templateCode).toBeUndefined();
  fireEvent.click(screen.getByLabelText('下一条'));
  await screen.findByText('模板C');
});

it.each(['auto', 'manual', 'fixed'] as const)('仅一个可选模板时 %s 直接预览，不显示选择框', async (mode) => {
  const single = [matches[0]];
  api.post.mockImplementation(async (action) => (action === 'match' ? single : prepared('A', single)));
  start(mode);
  await ready();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByText('选择打印模板')).toBeNull();
});

it('关闭预览的手动按钮保留选择确认，不自动打印', async () => {
  api.post.mockImplementation(async (action, input) => (action === 'match' ? matches : prepared(input.templateCode)));
  start('manual', false);
  await screen.findByRole('dialog', { name: '选择打印模板' });
  expect(api.post).toHaveBeenCalledTimes(1);
  await choose('B');
  fireEvent.click(screen.getByText('打印整批'));
  await waitFor(() => expect(submitted).toHaveBeenCalledWith(prepared('B').groups));
  expect(screen.queryByText('打印预览')).toBeNull();
});

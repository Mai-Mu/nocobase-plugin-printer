import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompactBatch } from '../../../common/contracts';
import { History } from '../History';
import { historyPages, restoreBatch } from '../actions-derive';
import { printBusiness } from '../../print';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => {
  const t = (key: string, values?: { split: number; copy: number }) =>
    key === 'Hook.HistoryPosition' ? '第 ' + values.split + ' 项 · 第 ' + values.copy + ' 份' : key;
  return { useT: () => t };
});
vi.mock('../../print', () => ({
  printBusiness: vi.fn(async (_groups, _t, beforePrint) => beforePrint()),
}));
vi.mock('../../workbench/VersionHistory', () => ({
  default: ({ code, initialVersion, onRestore }) => (
    <div>{code + ' V' + initialVersion + (onRestore ? ' 可恢复版本' : ' 只读')}</div>
  ),
}));

const batch = {
  id: 88,
  code: 'PR-88',
  source: '物料',
  collectionName: 'sku',
  count: 2,
  printedBy: '操作员',
  createdAt: '2026-12-22T07:30:00.000Z',
};
const snapshot = {
  template: { schemaVersion: 1, pages: [{ width: 5, height: 5, elements: [] }] },
  layout: { enabled: true, x: 5, y: 1 },
};
const result: CompactBatch = {
  ...batch,
  snapshots: [snapshot],
  details: ['001', '037'].map((serialNo, i) => ({
    id: i + 11,
    recordId: batch.id,
    sourceId: i + 101,
    name: '物料标签',
    code: 'SKU',
    category: 'LABEL' as const,
    snapshotIndex: 0,
    data: { serialNo },
  })),
  logs: [],
};
const t = (key: string) => key;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('历史打印快照', () => {
  it('同一来源可按原拆分序号和份号挑选，旧明细不猜测位置', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce({ items: [batch], total: 1 })
      .mockResolvedValueOnce({
        ...result,
        hookBinding: { beforeHook: 'split' },
        details: [result.details[0], { ...result.details[1], sourceId: 101, splitIndex: 6, copyIndex: 2 }],
      });
    render(<History api={{ post }} revision={0} collections={[]} />);
    fireEvent.click(await screen.findByText('明细与补打'));
    expect(await screen.findByText(/明细 ID 12.*第 6 项 · 第 2 份/)).toBeTruthy();
    expect(screen.queryByText(/明细 ID 11.*第 .* 份/)).toBeNull();
  });
  it('打印明细只读查看打印时版本，旧记录保留未知状态', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce({ items: [batch], total: 1 })
      .mockResolvedValueOnce({
        ...result,
        details: [{ ...result.details[0], publishedVersion: 3 }, result.details[1]],
      });
    render(<History api={{ post }} revision={0} collections={[]} />);
    fireEvent.click(await screen.findByText('明细与补打'));
    fireEvent.click(await screen.findByText('V3'));
    expect(await screen.findByText('SKU V3 只读')).toBeTruthy();
    expect(screen.getByText(/Library.UnknownVersion/)).toBeTruthy();
    expect(screen.getAllByTitle('Library.ViewVersion')).toHaveLength(1);
  });

  it('同版式明细共用模板和拼版引用，单条预览独立取数，兼容旧版展开响应', () => {
    const expanded = restoreBatch(result, t);
    const [first, second] = expanded.details;
    expect(first.template).toBe(second.template);
    expect(first.layout).toBe(second.layout);
    expect(restoreBatch(expanded, t)).toBe(expanded);
    expect(historyPages(expanded.details).at(1)).toMatchObject({
      group: snapshot,
      rows: [{ serialNo: '037' }],
      records: [{ sourceId: 102 }],
    });
  });

  it('拒绝缺失的快照，避免误用其他明细的模板', () => {
    expect(() => restoreBatch({ ...result, snapshots: [] }, t)).toThrow('Print.SnapshotMissing');
    const expanded = restoreBatch(result, t);
    expanded.details[1].template = {};
    expect(() => restoreBatch(expanded, t)).toThrow('Print.SnapshotMissing');
    expanded.details[1].template = { panels: [] };
    expect(() => restoreBatch(expanded, t)).toThrow('Template.Version');
    expanded.details[1].template = null;
    expect(() => restoreBatch(expanded, t)).toThrow('Print.SnapshotMissing');
  });

  it.each([false, true])('补打使用本次选中的打印方式，成功后只更新履历，静默=%s', async (silent) => {
    const log = { id: 7, recordId: 88, count: 1, printedBy: '补打员', detailIds: [12], createdAt: batch.createdAt };
    const post = vi
      .fn()
      .mockResolvedValueOnce({ items: [batch], total: 1 })
      .mockResolvedValueOnce(result)
      .mockResolvedValueOnce({ logs: [log] });
    render(<History api={{ post }} revision={0} collections={[]} />);
    fireEvent.click(await screen.findByText('明细与补打'));
    fireEvent.click(await screen.findByLabelText('选择记录 12'));
    fireEvent.click(screen.getByText('补打选中 (1)'));
    if (silent) fireEvent.click(await screen.findByLabelText('Helper.Silent'));
    fireEvent.click(await screen.findByText('确认补打'));
    fireEvent.click(await screen.findByText('补打履历 (1)'));
    expect(await screen.findByText('补打员')).toBeTruthy();
    expect(post.mock.calls.slice(1)).toEqual([
      ['record', { id: 88, compact: true }],
      ['reprint', { id: 88, detailIds: [12], logsOnly: true }],
    ]);
    expect(vi.mocked(printBusiness).mock.calls[0][3]).toBe(silent);
    expect(vi.mocked(printBusiness).mock.calls[0][0]).toMatchObject([
      { ...snapshot, data: [{ serialNo: '037' }], ids: [102] },
    ]);
  });
});

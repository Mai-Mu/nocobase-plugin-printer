import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import copy from 'copy-to-clipboard';
import { blank, Summary } from '../../library-derive';
import VersionHistory from '../VersionHistory';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn(() => true) }));
vi.mock('../../print', () => ({
  LabelPreview: ({ category, panel, layout, data }) => (
    <div>
      预览 {category} {panel.width} mm {layout ? '拼版' : '原稿'} {data[0].code}
    </div>
  ),
  PrintDialog: ({ panel, layout, data, onLoadData, onClose }) => (
    <>
      <div>
        试打印 {panel.width} mm {layout ? '拼版' : '原稿'}
      </div>
      <span>{data.map((row) => row.code).join(',')}</span>
      <button onClick={onLoadData}>载入样例</button>
      <button onClick={onClose}>关闭试印</button>
    </>
  ),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const record: Summary = { id: 1, version: 6, code: 'MAT', name: '物料', updatedAt: '', publishedVersion: 3 };
const metadata = (publishedVersion: number) => ({
  publishedVersion,
  note: '说明-' + publishedVersion,
  publishedBy: '管理员',
  createdAt: '2026-12-24T10:00:00Z',
});
const detail = (publishedVersion: number) => ({
  ...metadata(publishedVersion),
  category: 'DOCUMENT',
  template: { schemaVersion: 1, pages: [{ ...blank('物料').source.pages[0], width: publishedVersion * 10 }] },
});

describe('版本历史', () => {
  it('不支持的历史版式允许只读查看并复制原始存档，禁用恢复与试印', async () => {
    const template = { panels: [{ archived: '旧版存档' }] };
    const post = vi.fn().mockImplementation(async (action, values) => {
      if (action === 'versions') return { versions: [3, 2, 1].map(metadata), count: 3 };
      if (action === 'versionDetail') return { ...detail(values.publishedVersion), template };
    });
    render(
      <VersionHistory
        api={{ post }}
        code="MAT"
        record={record}
        initialVersion={1}
        onClose={vi.fn()}
        onRestore={vi.fn()}
      />,
    );
    await screen.findByText(/Template.Version/);
    for (const name of ['Export.Trial', 'Version.Restore'])
      expect(screen.getByText(name).closest('button')?.disabled).toBe(true);
    fireEvent.click(screen.getByText('Template JSON'));
    const input = screen.getByLabelText('Template JSON') as HTMLTextAreaElement;
    expect(input.readOnly).toBe(true);
    expect(JSON.parse(input.value)).toEqual(template);
    fireEvent.click(screen.getByText('Copy JSON'));
    expect(JSON.parse(vi.mocked(copy).mock.calls[0][0])).toEqual(template);
    expect(post.mock.calls.map(([action]) => action)).toEqual(['versions', 'versionDetail']);
  });
  it('打印明细从 61 个版本中定位 V1，只读取目标正文，不能修改历史或恢复', async () => {
    const post = vi.fn().mockImplementation(async (action, values) => {
      if (action === 'versions')
        return {
          count: 61,
          versions: (values.page === 1 ? [61, 60] : [1]).map(metadata),
        };
      if (action === 'versionDetail') return detail(values.publishedVersion);
    });
    render(<VersionHistory api={{ post }} code="MAT" initialVersion={1} onClose={vi.fn()} />);
    await screen.findByText(/预览 DOCUMENT 10 mm 原稿/);
    await waitFor(() => expect(post).toHaveBeenCalledWith('versions', { code: 'MAT', page: 7, pageSize: 10 }));
    expect(post.mock.calls.filter(([action]) => action === 'versionDetail')).toEqual([
      ['versionDetail', { code: 'MAT', publishedVersion: 1 }],
    ]);
    expect(screen.queryByText('Version.Restore')).toBeNull();
    fireEvent.click(screen.getByText('Template JSON'));
    const input = screen.getByLabelText('Template JSON') as HTMLTextAreaElement;
    expect(input.readOnly).toBe(true);
    expect(JSON.parse(input.value)).toEqual(detail(1).template);
    fireEvent.click(screen.getByText('Copy JSON'));
    expect(JSON.parse(vi.mocked(copy).mock.calls[0][0])).toEqual(detail(1).template);
  });

  it('切换旧版后按原画板预览和试印，覆盖提示确认后才写草稿', async () => {
    const onRestore = vi.fn();
    const onClose = vi.fn();
    const saved = { ...record, version: 7, restoredFrom: 1, hasDraft: true, template: detail(1).template };
    const post = vi.fn().mockImplementation(async (action, values) => {
      if (action === 'versions') return { versions: [3, 2, 1].map(metadata), count: 3 };
      if (action === 'versionDetail') return detail(values.publishedVersion);
      if (action === 'restoreVersion') return saved;
    });
    render(<VersionHistory api={{ post }} code="MAT" record={record} onClose={onClose} onRestore={onRestore} dirty />);
    await screen.findByText(/预览 DOCUMENT 30 mm 原稿/);
    expect(post).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Version.Restore')).toBeNull();
    fireEvent.click(screen.getByText('说明-1'));
    await screen.findByText(/预览 DOCUMENT 10 mm 原稿/);
    fireEvent.click(screen.getByText('Export.Trial'));
    expect(screen.getByText('试打印 10 mm 原稿')).toBeTruthy();
    fireEvent.click(screen.getByText('载入样例'));
    fireEvent.change(screen.getByLabelText('Sample data'), { target: { value: '[{"code":"ABC"},{"code":"DEF"}]' } });
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByText(/原稿 ABC/)).toBeTruthy();
    expect(screen.getByText('ABC,DEF')).toBeTruthy();
    fireEvent.click(screen.getByText('关闭试印'));
    fireEvent.click(screen.getByText('Version.Restore'));
    await screen.findByText('Version.Overwrite');
    expect(post).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getAllByText('Version.Restore').find((item) => item.closest('.ant-modal-confirm')));
    await waitFor(() => expect(onRestore).toHaveBeenCalledWith(saved));
    expect(post).toHaveBeenLastCalledWith('restoreVersion', { id: 1, version: 6, publishedVersion: 1 });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

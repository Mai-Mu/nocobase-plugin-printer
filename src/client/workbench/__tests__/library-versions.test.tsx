import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { configOf, Summary } from '../../library-derive';
import { Library } from '../Library';
import { TemplateCopy } from '../TemplateCopy';
import { TemplateOptions } from '../TemplateOptions';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));
vi.mock('../VersionHistory', () => ({
  default: ({ code, onRestore }) => <div>{code + (onRestore ? ' 可恢复版本' : ' 只读')}</div>,
}));
afterEach(cleanup);

const settings = { types: [], templates: [], mappings: [], models: [] };
const row: Summary = {
  id: 9,
  code: 'SKU',
  name: '标签',
  version: 8,
  publishedVersion: 3,
  enabled: true,
  hasDraft: true,
  updatedAt: '',
};

function fixture(record = row) {
  const list = vi.fn().mockResolvedValue({ data: [record], meta: { count: 1 } });
  return { list, write: vi.fn(), get: vi.fn(), remove: vi.fn(), post: vi.fn() };
}

describe('模板库版本管理', () => {
  it('复制优先选中正式版，可切换到草稿，去掉类型后同步取消匹配规则', async () => {
    const api = fixture();
    const onCopied = vi.fn();
    render(<TemplateCopy row={row} api={api} onClose={vi.fn()} onCopied={onCopied} />);
    expect((screen.getByLabelText(/Library.LiveSource/) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByLabelText('Template name'), { target: { value: '  新标签  ' } });
    fireEvent.click(screen.getByLabelText('Library.LatestDraft'));
    fireEvent.click(screen.getByLabelText('Library.CopyType'));
    const rules = screen.getByLabelText('Library.CopyRules') as HTMLInputElement;
    expect(rules.disabled).toBe(true);
    expect(rules.checked).toBe(false);
    fireEvent.click(screen.getByText('Library.ConfirmCopy'));
    await waitFor(() => expect(onCopied).toHaveBeenCalledOnce());
    expect(api.write).toHaveBeenCalledWith('copy', {
      id: 9,
      version: 8,
      source: 'draft',
      name: '新标签',
      copyType: false,
      copyRules: false,
      copyLayout: true,
    });
  });

  it('无正式版时仅能复制草稿，不显示来源切换', async () => {
    const api = fixture();
    const onCopied = vi.fn();
    render(<TemplateCopy row={{ ...row, publishedVersion: 0 }} api={api} onClose={vi.fn()} onCopied={onCopied} />);
    expect(screen.queryByText('Library.CopySource')).toBeNull();
    fireEvent.click(screen.getByLabelText('Library.CopyLayout'));
    fireEvent.click(screen.getByText('Library.ConfirmCopy'));
    await waitFor(() => expect(onCopied).toHaveBeenCalledOnce());
    expect(api.write).toHaveBeenCalledWith(
      'copy',
      expect.objectContaining({
        source: 'draft',
        copyType: true,
        copyRules: true,
        copyLayout: false,
      }),
    );
  });

  it('首次发布前设置里不能启用，保存时也不会带回启用状态', async () => {
    const apply = vi.fn();
    render(
      <TemplateOptions
        settings={settings}
        collections={[]}
        saved
        unpublished
        name={row.name}
        config={configOf(row)}
        template={{ schemaVersion: 1, pages: [{ width: 100, height: 70, elements: [] }] }}
        onApply={apply}
        onClose={vi.fn()}
      />,
    );
    const enabled = screen.getByRole('switch') as HTMLButtonElement;
    expect(enabled.disabled).toBe(true);
    expect(enabled.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(apply).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }), row.name));
  });

  it('已发布模板不可删除，确认归档时回传所见绑定路径和并发版本', async () => {
    const api = fixture();
    const refresh = vi.fn();
    const bindings = ['物料 / 模板打印'];
    api.post.mockResolvedValueOnce({ bindings });
    render(<Library api={api} settings={settings} collections={[]} revision={0} refresh={refresh} />);
    expect(await screen.findByText('V3')).toBeTruthy();
    expect(screen.getByText('Library.HasDraft')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('More'));
    fireEvent.click(await screen.findByText('Library.Archive'));
    expect(screen.queryByText('Delete')).toBeNull();
    expect(await screen.findByText(bindings[0])).toBeTruthy();
    expect(api.post.mock.calls).toEqual([['archiveImpact', { id: 9, version: 8 }]]);
    fireEvent.click(screen.getByText('Library.ConfirmArchive'));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(api.post).toHaveBeenLastCalledWith('archive', { id: 9, version: 8, bindings });
  });

  it('归档模板只能查看历史或恢复模板', async () => {
    const api = fixture({ ...row, archived: true, enabled: false });
    const refresh = vi.fn();
    render(<Library api={api} settings={settings} collections={[]} revision={0} refresh={refresh} />);
    fireEvent.click(await screen.findByText('V3'));
    expect(await screen.findByText('SKU 只读')).toBeTruthy();
    expect(screen.queryByLabelText('More')).toBeNull();
    expect(screen.queryByText('Design')).toBeNull();
    expect(screen.queryByText('设置')).toBeNull();
    fireEvent.click(screen.getByText('Library.Unarchive'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('Library.Unarchive'));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(api.post.mock.calls).toEqual([['unarchive', { id: 9, version: 8 }]]);
  });

  it('归档、未发布、已发布停用的筛选条件互斥', async () => {
    const api = fixture();
    render(<Library api={api} settings={settings} collections={[]} revision={0} refresh={vi.fn()} />);
    await screen.findByText('V3');
    async function choose(label: string) {
      const calls = api.list.mock.calls.length;
      fireEvent.mouseDown(screen.getByRole('combobox', { name: '状态' }));
      fireEvent.click(await screen.findByText(label));
      await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(calls));
      return api.list.mock.calls.at(-1)[3];
    }
    expect(await choose('Library.Archived')).toEqual({ archived: true });
    expect(await choose('Library.Unpublished')).toEqual({ unpublished: true });
    expect(await choose('停用')).toEqual({ enabled: false });
  });
});

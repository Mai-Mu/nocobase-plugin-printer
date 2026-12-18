import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import copy from 'copy-to-clipboard';
import Editor from '../workbench/Editor';
import type { Category } from '../../common/contracts';
import { blank } from '../library-derive';
import type { LibraryAPI } from '../library-derive';
import { drawSheets } from '../print/sheets';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../locale', () => ({ useT: () => String }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn(() => true) }));
vi.mock('../workbench/PickData', () => ({
  PickData: ({ onPick }) => <button onClick={() => onPick('{"code":"SKU-A"}')}>载入所选</button>,
}));
vi.mock('../workbench/TemplateOptions', () => ({ TemplateOptions: () => null }));
vi.mock('../print/sheets', () => ({ labelRenderer: () => null, drawSheets: vi.fn(async () => ({})) }));
vi.mock('../designer', () => ({
  Designer: ({ template, onChange, onLayoutLockChange }) => (
    <>
      <button onClick={() => onLayoutLockChange(true)}>锁定布局</button>
      <button
        onClick={() =>
          onChange({
            ...template,
            panels: [{ ...template.panels[0], width: template.panels[0].width === 100 ? 50 : 100 }],
          })
        }
      >
        调整画板
      </button>
    </>
  ),
}));

function mount(saved = true, options?: Record<string, unknown>, category: Category = 'LABEL') {
  const draft = blank('物料标签', category);
  draft.source.panels[0].printElements.push({ printElementType: { type: 'text' }, options: { field: 'code' } });
  if (options) draft.source = { template: draft.source, options };
  const record = {
    name: draft.name,
    code: 'TPL-01',
    category,
    id: 1,
    version: 1,
    updatedAt: '',
    template: draft.source,
  };
  const write = vi.fn(async (_, values) => ({ ...record, ...values, version: 2 }));
  render(
    <Editor
      api={{ write } as unknown as LibraryAPI}
      settings={{ types: [], models: [], mappings: [], templates: [] }}
      collections={[]}
      initial={saved ? { ...draft, record } : draft}
      onBack={vi.fn()}
    />,
  );
  return write;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe('设计器操作栏', () => {
  it('编辑画板不加载打印模块，按需加载失败后保留草稿并允许重试', async () => {
    const load = vi.fn(() => {
      throw new Error('network unavailable');
    });
    vi.doMock('../print', load);
    try {
      mount();
      fireEvent.click(screen.getByText('调整画板'));
      expect(load).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('Print.Join'));
      expect(await screen.findByText('Print.Unavailable')).toBeTruthy();
      expect(load).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('status').textContent).toBe('Unsaved');
    } finally {
      vi.doUnmock('../print');
    }
    fireEvent.click(screen.getByText('Print.Trial'));
    expect(await screen.findByTitle('Print.Preview')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
  });

  it('旧模板仅有列数时不高亮，保存启用或关闭后同步拼版按钮和状态栏', async () => {
    const write = mount(true, { x: 5, y: 1, width: 500, height: 70 });
    const button = screen.getByText('Print.Join').closest('button');
    const background = button.style.backgroundColor;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('switch'));
    expect(button.getAttribute('aria-pressed')).toBe('false');
    const save = screen.getByText('Print.Save').closest('button');
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('true'));
    expect(button.style.backgroundColor).not.toBe(background);
    expect(button.title).toBe('Print.Join 5 × 1');
    expect(screen.getByText(button.title)).toBeTruthy();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('switch'));
    expect(button.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByText('Print.Save'));
    await waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('false'));
    expect(button.style.backgroundColor).toBe(background);
    expect(screen.queryByText('Print.Join 5 × 1')).toBeNull();
    expect(write).toHaveBeenCalledTimes(2);
  });
  it('旧版包装模板从 options 读取已启用的拼版', () => {
    mount(true, { enabled: true, x: 5, y: 1, width: 500, height: 70 });
    expect(screen.getByTitle('Print.Join 5 × 1').getAttribute('aria-pressed')).toBe('true');
  });
  it('单据即使带有旧拼版参数也不显示拼版入口和状态', () => {
    mount(true, { enabled: true, x: 5, y: 1, width: 500, height: 70 }, 'DOCUMENT');
    expect(screen.queryByText(/Print\.Join/)).toBeNull();
  });
  it('新模板标为未保存，点击试打印才加载预览', async () => {
    mount(false);
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByText('Sample data')).toBeNull();
    expect(screen.queryByText('Load sample data')).toBeNull();
    fireEvent.click(screen.getByText('Print.Trial'));
    expect(await screen.findByText('Load sample data')).toBeTruthy();
    expect(screen.getByTitle('Print.Preview')).toBeTruthy();
  });
  it('试打印应用样例后自动预览，保留张数，业务记录可直接载入', async () => {
    const write = mount();
    fireEvent.click(screen.getByText('Print.Trial'));
    fireEvent.change(await screen.findByLabelText('Print.Quantity'), { target: { value: '3' } });
    fireEvent.click(screen.getByText('Load sample data'));
    const input = screen.getByRole('textbox', { name: 'Sample data' });
    fireEvent.change(input, { target: { value: '{' } });
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByText(/Invalid JSON/)).toBeTruthy();
    fireEvent.change(input, { target: { value: '[{"code":"X"},{"code":"Y"}]' } });
    fireEvent.click(screen.getByText('Apply'));
    const lastJob = () => vi.mocked(drawSheets).mock.calls.slice(-1)[0]?.[1];
    await waitFor(() => expect(lastJob()).toMatchObject({ rows: [{ code: 'X' }], count: 3 }));
    fireEvent.click(screen.getByText('Load sample data'));
    fireEvent.click(screen.getByText('Print.Batch'));
    await waitFor(() => expect(lastJob()).toMatchObject({ rows: [{ code: 'X' }, { code: 'Y' }], count: 2 }));
    fireEvent.click(screen.getByText('Load sample data'));
    fireEvent.click(screen.getByText('选择业务数据'));
    fireEvent.click(screen.getByText('载入所选'));
    await waitFor(() => expect(lastJob()).toMatchObject({ rows: [{ code: 'SKU-A' }], count: 1 }));
    expect(write).not.toHaveBeenCalled();
  });
  it('导入、复制和下载统一在模板 JSON 弹窗，应用后才更新画板', () => {
    const write = mount();
    expect(screen.queryByText('Export')).toBeNull();
    expect(screen.queryByText('Download TXT')).toBeNull();
    fireEvent.click(screen.getByText('Template JSON'));
    for (const label of ['Import JSON', 'Copy JSON', 'Download TXT', 'Apply']) {
      expect(screen.getByText(label).closest('button').disabled).toBe(false);
    }
    const input = screen.getByRole('textbox', { name: 'Template JSON' }) as HTMLTextAreaElement;
    const updated = JSON.parse(input.value);
    updated.panels[0].width = 82;
    fireEvent.change(input, { target: { value: JSON.stringify(updated) } });
    expect(screen.getByRole('status').textContent).toBe('Saved');
    fireEvent.click(screen.getByText('Apply'));
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Template JSON'));
    const reopened = screen.getByRole('textbox', { name: 'Template JSON' }) as HTMLTextAreaElement;
    expect(JSON.parse(reopened.value).panels[0].width).toBe(82);
  });
  it('复制模板编辑框中的单行 JSON，保留字符串内容，无效草稿不会覆盖剪贴板', () => {
    mount();
    fireEvent.click(screen.getByText('Template JSON'));
    const input = screen.getByRole('textbox', { name: 'Template JSON' });
    const next = blank('测试').source;
    next.notes = '首行\n  次行';
    fireEvent.change(input, { target: { value: JSON.stringify(next, null, 2) } });
    fireEvent.click(screen.getByText('Copy JSON'));
    const text = vi.mocked(copy).mock.calls[0][0];
    expect(text).not.toMatch(/[\r\n]/);
    expect(JSON.parse(text)).toEqual(next);
    expect(screen.getByRole('status').textContent).toBe('Saved');
    fireEvent.change(input, { target: { value: '{}' } });
    fireEvent.click(screen.getByText('Copy JSON'));
    expect(screen.getByText('Provide at least one panel in panels')).toBeTruthy();
    expect(copy).toHaveBeenCalledTimes(1);
  });
  it('锁定布局后可查看复制模板 JSON，禁止通过导入或应用变更画板', () => {
    mount();
    fireEvent.click(screen.getByText('锁定布局'));
    fireEvent.click(screen.getByText('Template JSON'));
    expect((screen.getByRole('textbox', { name: 'Template JSON' }) as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.getByText('Import JSON').closest('button').disabled).toBe(true);
    expect(screen.getByText('Apply').closest('button').disabled).toBe(true);
    fireEvent.click(screen.getByText('Copy JSON'));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Download TXT').closest('button').disabled).toBe(false);
  });
  it('双击改名，Esc 取消，回车确认，保存成功后恢复已保存状态', async () => {
    const write = mount();
    const rename = () => {
      fireEvent.doubleClick(screen.getByText('物料标签'));
      const input = screen.getByLabelText('Template name');
      fireEvent.change(input, { target: { value: '  成品标签  ' } });
      return input;
    };
    fireEvent.keyDown(rename(), { key: 'Escape' });
    expect(screen.getByRole('status').textContent).toBe('Saved');
    fireEvent.keyDown(rename(), { key: 'Enter' });
    expect(screen.getByText('成品标签')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    expect(write).toHaveBeenCalledWith('update', expect.objectContaining({ name: '成品标签', version: 1, id: 1 }));
    fireEvent.click(screen.getByText('调整画板'));
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    fireEvent.click(screen.getByText('调整画板'));
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });
});

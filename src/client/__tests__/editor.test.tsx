import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Editor from '../workbench/Editor';
import { blank, type LibraryAPI } from '../library-derive';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../locale', () => ({ useT: () => (key: string) => key }));
vi.mock('../workbench/PickData', () => ({ PickData: () => null }));
vi.mock('../workbench/TemplateOptions', () => ({ TemplateOptions: () => null }));
vi.mock('../print', () => ({ PrintDialog: ({ mode }) => <div>{mode}</div> }));
vi.mock('../designer', () => ({
  Designer: ({ template, onChange }) => (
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
  ),
}));

function mount(saved = true) {
  const draft = blank('物料标签');
  const record = { name: draft.name, code: 'TPL-01', id: 1, version: 1, updatedAt: '', template: draft.source };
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

afterEach(cleanup);
describe('设计器操作栏', () => {
  it('新模板标为未保存，试打印直接打开预览', () => {
    mount(false);
    expect(screen.getByRole('status').textContent).toBe('Unsaved');
    expect(screen.queryByRole('tab')).toBeNull();
    fireEvent.click(screen.getByText('Print.Trial'));
    expect(screen.getByText('trial')).toBeTruthy();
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

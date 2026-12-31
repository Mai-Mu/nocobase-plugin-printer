import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FieldNode } from '../../../common/contracts';
import { Binding, ColumnEditor } from '../Bindings';
import { FormatEditor } from '../FormatEditor';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));

afterEach(cleanup);

function fixture() {
  const code = { value: 'code', label: '编码', type: 'string' };
  const loadSku = vi.fn(() => [
    { ...code, label: '物料编码' },
    { value: 'name', label: '物料名称', type: 'string' },
  ]);
  const sku: FieldNode = {
    value: 'sku',
    label: '物料',
    type: 'belongsTo',
    target: 'skus',
    get children() {
      return loadSku();
    },
  };
  const loadLines = vi.fn(() => [sku, code]);
  const lines: FieldNode = {
    value: 'lines',
    label: '明细',
    type: 'hasMany',
    multiple: true,
    target: 'lines',
    get children() {
      return loadLines();
    },
  };
  return { fields: [sku, lines, code], loadSku, loadLines };
}

describe('设计器字段选择', () => {
  it('拼接回显中文名和完整关联路径，只加载绑定分支，保留未知路径和重复片段', async () => {
    const { fields, loadSku, loadLines } = fixture();
    const onChange = vi.fn();
    const code = { type: 'field', field: 'sku.code', required: true };
    const parsed = [code, { type: 'string', value: '|' }, { type: 'field', field: 'missing.path' }, { ...code }];
    render(<FormatEditor fields={fields} parsed={parsed} onChange={onChange} />);
    expect(loadSku).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/编辑拼接/));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getAllByText('物料编码 · sku.code')).toHaveLength(2);
    expect(dialog.getByText('missing.path')).toBeTruthy();
    expect(dialog.queryByLabelText('手动输入')).toBeNull();
    expect(dialog.queryByLabelText('上移')).toBeNull();
    expect(dialog.getAllByLabelText('Template.DragPart')).toHaveLength(4);
    expect(loadLines).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: /OK|确\s*定/ }));
    expect(onChange).toHaveBeenCalledWith(parsed);
  });

  it('拼接通过字段树选择和清空，空字段阻止确认，保存不带显示名', async () => {
    const { fields, loadLines } = fixture();
    const onChange = vi.fn();
    render(<FormatEditor fields={fields} onChange={onChange} />);
    fireEvent.click(screen.getByText('编辑拼接'));
    const dialog = within(await screen.findByRole('dialog'));
    const input = dialog.getByRole('combobox', { name: '字段名' });
    const ok = dialog.getByRole('button', { name: /OK|确\s*定/ }) as HTMLButtonElement;
    expect(ok.disabled).toBe(true);
    fireEvent.mouseDown(input);
    fireEvent.click(await screen.findByText('物料 · sku'));
    fireEvent.click(await screen.findByText('物料编码 · code'));
    expect(await dialog.findByText('物料编码 · sku.code')).toBeTruthy();
    expect(ok.disabled).toBe(false);
    fireEvent.mouseDown(input.closest('.ant-select').querySelector('.ant-select-clear'));
    expect(ok.disabled).toBe(true);
    fireEvent.mouseDown(input);
    fireEvent.click(await screen.findByText('编码 · code'));
    fireEvent.click(ok);
    expect(onChange).toHaveBeenCalledWith([{ type: 'field', field: 'code', value: '' }]);
    expect(loadLines).not.toHaveBeenCalled();
  });

  it('普通字段隐藏一对多明细，打开、搜索和切换手动路径均不读取关联', async () => {
    const { fields, loadSku, loadLines } = fixture();
    const onChange = vi.fn();
    render(<Binding fields={fields} value="" onChange={onChange} />);
    const input = screen.getByRole('combobox');
    fireEvent.mouseDown(input);
    await screen.findByText(/^物料/);
    expect(screen.queryByText(/^明细/)).toBeNull();
    fireEvent.change(input, { target: { value: '编码' } });
    fireEvent.click(screen.getByLabelText('手动输入'));
    fireEvent.change(screen.getByPlaceholderText('输入字段路径'), { target: { value: 'sku.code' } });
    expect(onChange).toHaveBeenCalledWith('sku.code');
    expect(loadSku).not.toHaveBeenCalled();
    expect(loadLines).not.toHaveBeenCalled();
  });

  it('表格列只读展开的关联，自动标题随末级字段切换，手改标题保持原样', async () => {
    const { fields, loadSku } = fixture();
    const onChange = vi.fn();
    render(<ColumnEditor fields={fields} path="lines" value={[[{}]]} onChange={onChange} />);
    fireEvent.click(screen.getByText('编辑表格列'));
    const field = await screen.findByRole('combobox');
    const title = screen.getByLabelText('标题') as HTMLInputElement;
    expect(field.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    async function pick(label: string) {
      fireEvent.mouseDown(field);
      fireEvent.click(await screen.findByText('物料 · sku'));
      fireEvent.click(await screen.findByText(label));
    }
    expect(loadSku).not.toHaveBeenCalled();
    await pick('物料编码 · code');
    expect(title.value).toBe('物料编码');
    await pick('物料名称 · name');
    expect(title.value).toBe('物料名称');
    fireEvent.change(title, { target: { value: '料号' } });
    await pick('物料编码 · code');
    expect(title.value).toBe('料号');
    fireEvent.click(screen.getByRole('button', { name: /OK|确\s*定/ }));
    expect(onChange).toHaveBeenCalledWith([[{ field: 'sku.code', title: '料号', autoTitle: undefined }]]);
  });

  it('表格可直接选择明细，打开列编辑器才读取本层，多个列共用字段且不预读下一级', async () => {
    const { fields, loadSku, loadLines } = fixture();
    const onChange = vi.fn();
    render(
      <>
        <Binding table fields={fields} value="" onChange={onChange} />
        <ColumnEditor
          fields={fields}
          path="lines"
          value={[[{ field: 'code' }, { field: 'sku.code' }]]}
          onChange={onChange}
        />
      </>,
    );
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByText(/^明细/));
    expect(onChange).toHaveBeenCalledWith('lines');
    expect(loadLines).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('编辑表格列'));
    await screen.findByText('添加列');
    expect(loadLines).toHaveBeenCalledTimes(1);
    expect(loadSku).not.toHaveBeenCalled();
  });
});

import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FieldNode } from '../../../common/contracts';
import { Binding, ColumnEditor } from '../Bindings';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));

afterEach(cleanup);

function fixture() {
  const code = { value: 'code', label: '编码', type: 'string' };
  const loadSku = vi.fn(() => [code]);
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

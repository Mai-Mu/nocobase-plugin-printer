import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { preparePreview } from '../../engine/template';
import { ColumnEditor } from '../Bindings';

vi.mock('@nocobase/client', () => ({ Plugin: class {} }));
vi.mock('../../locale', () => ({ useT: () => String }));

afterEach(cleanup);

function edit(columns: Record<string, any>[]) {
  const onChange = vi.fn();
  render(<ColumnEditor fields={[]} path="lines" value={[columns]} onChange={onChange} />);
  fireEvent.click(screen.getByText('编辑表格列'));
  return () => {
    fireEvent.click(screen.getByRole('button', { name: /OK|确\s*定/ }));
    return onChange.mock.calls[0][0];
  };
}

describe('明细排序', () => {
  it('只列出可排序字段，选中数量降序后调整列顺序仍按数量排序', async () => {
    const qty = { title: '数量', field: 'qty' };
    const serial = { title: '序号', field: 'id', tableTextType: 'sequence' };
    const save = edit([qty, serial]);
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Column.SortBy' }));
    fireEvent.click(await screen.findByText('数量 · qty'));
    expect(screen.queryByText('序号 · id')).toBeNull();
    fireEvent.click(screen.getByText('Column.Descending'));
    fireEvent.click(screen.getAllByLabelText('下移')[0]);
    expect(save()).toEqual([[serial, { ...qty, tableSort: 'desc' }]]);
    expect(qty).not.toHaveProperty('tableSort');
  });

  it('切换排序字段后可恢复原顺序，旧列不残留标记', async () => {
    const qty = { title: '数量', field: 'qty' };
    const code = { title: '编码', field: 'sku.code' };
    const save = edit([{ ...qty, tableSort: 'desc' }, code]);
    const choose = await screen.findByRole('combobox', { name: 'Column.SortBy' });
    fireEvent.mouseDown(choose);
    fireEvent.click(await screen.findByText('编码 · sku.code'));
    fireEvent.mouseDown(choose);
    fireEvent.click(await screen.findByText('Column.OriginalOrder'));
    expect(save()).toEqual([[qty, code]]);
  });

  it('手动换绑排序列后不沿用原字段的排序', async () => {
    const save = edit([{ field: 'qty', title: '数量', tableSort: 'asc' }]);
    fireEvent.change(await screen.findByPlaceholderText('输入字段路径'), { target: { value: 'amount' } });
    expect(save()).toEqual([[{ field: 'amount', title: '数量' }]]);
  });

  it('整表函数后按原始数量稳定降序，序号与单元格函数、汇总值使用相同顺序', async () => {
    const lines = [{ qty: 30 }, { qty: '2' }, { qty: '10.01' }, { qty: 2 }, { qty: null }];
    const options = {
      field: 'lines',
      formatter: '(title, list) => list.slice(1)',
      columns: [
        [
          { tableTextType: 'sequence' },
          { field: 'qty', tableSort: 'desc', tableSummary: 'sum', cellFormatter: '(v,row,index)=>index+"-"+v' },
        ],
      ],
    };
    const table = { options, printElementType: { type: 'table' } };
    const doc = { panels: [{ width: 210, height: 297, printElements: [table] }] };
    const result = await preparePreview(doc, { lines }, String, true);
    expect(result.data.preview_0_0).toEqual([
      { c_0_0: '1', c_0_1: '0-10.01' },
      { c_0_0: '2', c_0_1: '1-2' },
      { c_0_0: '3', c_0_1: '2-2' },
      { c_0_0: '4', c_0_1: '3-null' },
    ]);
    expect(result.template.panels[0].printElements[0].tableData.rawRows.map((row) => row.c_0_1)).toEqual([
      '10.01',
      '2',
      2,
      null,
    ]);
  });

  it('嵌套字段支持高精度数字字符串和自然文本排序，空值始终排后，同源的另一表仍按原顺序', async () => {
    const counts = ['9007199254740993', null, 'B10', 'B2', '9007199254740992', -3, '  '];
    const lines = counts.map((qty) => ({ sku: { qty } }));
    const printElements = ['asc', 'desc', undefined].map((tableSort) => ({
      printElementType: { type: 'table' },
      options: { field: 'lines', columns: [[{ field: 'sku.qty', tableSort }]] },
    }));
    const doc = { panels: [{ width: 210, height: 297, printElements }] };
    const { data } = await preparePreview(doc, { lines });
    const values = (key: string) => data[key].map((row) => row.c_0_0);
    expect(values('preview_0_0')).toEqual(['-3', counts[4], counts[0], 'B2', 'B10', '', '  ']);
    expect(values('preview_0_1')).toEqual(['B10', 'B2', counts[0], counts[4], '-3', '', '  ']);
    expect(values('preview_0_2')).toEqual(counts.map((v) => String(v ?? '')));
    expect(lines.map((row) => row.sku.qty)).toEqual(counts);
  });
});

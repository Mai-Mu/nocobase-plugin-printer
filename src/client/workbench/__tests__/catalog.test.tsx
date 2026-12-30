import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrinterCollection, Settings } from '../../../common/contracts';
import { Catalog } from '../Catalog';

vi.mock('@orchisky/client-kit/client', () => ({ useKitTheme: () => ({}), Tag: ({ label }) => <span>{label}</span> }));
vi.mock('../../locale', () => ({ useT: () => (key: string) => key }));
afterEach(cleanup);

const collections: PrinterCollection[] = [
  { name: 'stock', title: '库存', fields: [{ value: 'code', type: 'string', label: '库存编码' }] },
  { name: 'items', title: '产品', fields: [{ value: 'code', type: 'string', label: '产品编码' }] },
];
const mapping = {
  id: 7,
  name: '库存标签',
  code: 'STOCK',
  typeCode: 'LABEL',
  collectionName: 'stock',
  details: [{ modelField: 'code', collectionField: 'code' }],
};
const settings: Settings = {
  models: [
    {
      id: 1,
      name: '物料',
      code: 'sku',
      fields: [
        { path: 'code', title: '物料编码', type: 'string' },
        { path: 'name', title: '物料名称', type: 'string' },
      ],
    },
    { id: 2, name: '订单', code: 'order', fields: [{ path: 'code', title: '单号', type: 'string' }] },
    { id: 3, name: '未关联', code: 'empty', fields: [{ path: 'code', title: '编码', type: 'string' }] },
  ],
  types: [
    { name: '物料标签', code: 'LABEL', mode: 'MODEL', sourceName: 'sku' },
    { name: '订单标签', code: 'ORDER', mode: 'MODEL', sourceName: 'order' },
  ],
  mappings: [mapping, { ...mapping, id: 8, code: 'OTHER', typeCode: 'ORDER', name: '其他映射' }],
  templates: [],
};
function mount() {
  const post = vi.fn().mockResolvedValue({});
  const refresh = vi.fn();
  const view = (data: Settings) => (
    <Catalog kind="model" settings={data} collections={collections} api={{ post }} refresh={refresh} />
  );
  const { rerender } = render(view(settings));
  return { post, refresh, update: (data: Settings) => rerender(view(data)) };
}

it('打印类型过滤不匹配的处理器，失效时保留可见编码并可重新绑定', async () => {
  const type = { ...settings.types[0], id: 1, beforeHook: 'old.split' };
  const hooks: Settings['hooks'] = {
    before: [
      {
        name: '装箱拆分',
        code: 'sku.split',
        models: ['sku'],
        inputs: ['records'],
        inputFields: ['code'],
        outputFields: [{ name: 'packQty', title: '包装数量', type: 'integer' }],
      },
      { name: '订单处理', code: 'order.split', models: ['order'], inputs: ['records'] },
    ],
    after: [{ name: '通用登记', code: 'all.save', inputs: ['records', 'data'] }],
  };
  const post = vi.fn().mockResolvedValue({});
  render(
    <Catalog
      kind="type"
      settings={{ ...settings, types: [type], hooks }}
      collections={collections}
      api={{ post }}
      refresh={vi.fn()}
    />,
  );
  expect(screen.getByText(/old.split.*Hook.Invalid/)).toBeTruthy();
  fireEvent.click(screen.getByText('物料标签'));
  const panel = within(await screen.findByRole('dialog'));
  await panel.findByText('Hook.Fix');
  fireEvent.mouseDown(panel.getByRole('combobox', { name: 'Hook.Before' }));
  const option = await screen.findByText('装箱拆分 · sku.split');
  expect(screen.queryByText(/订单处理/)).toBeNull();
  fireEvent.click(option);
  await waitFor(() => expect(panel.queryByText('Hook.Fix')).toBeNull());
  expect(panel.getByText(/Hook.Depends/)).toBeTruthy();
  expect(panel.getByText('Hook.Outputs 包装数量 (packQty)')).toBeTruthy();
  fireEvent.mouseDown(panel.getByRole('combobox', { name: 'Hook.After' }));
  fireEvent.click(await screen.findByText('通用登记 · all.save'));
  fireEvent.click(panel.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('saveSetting', {
      kind: 'type',
      item: { ...type, beforeHook: 'sku.split', afterHook: 'all.save' },
    }),
  );
});

describe('数据模型中的业务表映射', () => {
  it('从数量直达当前模型的旧映射，编辑仅提交映射，刷新后停留在映射列表', async () => {
    const { post, refresh, update } = mount();
    fireEvent.click(screen.getByLabelText('物料 · 业务表映射'));
    expect(await screen.findByText('1 / 2')).toBeTruthy();
    expect(screen.queryByText('其他映射')).toBeNull();
    fireEvent.click(screen.getByText('库存标签'));
    const name = await screen.findByDisplayValue(mapping.name);
    fireEvent.change(name, { target: { value: '修改映射' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(post.mock.calls).toEqual([['saveSetting', { kind: 'mapping', item: { ...mapping, name: '修改映射' } }]]);
    update({ ...settings, mappings: [{ ...mapping, name: '修改映射' }] });
    expect(screen.getByText('修改映射')).toBeTruthy();
    expect(screen.getByRole('tab', { selected: true }).textContent).toContain('业务表映射');
  });
  it('新增只提供当前模型的打印类型，匹配同名字段后保存不丢失模型草稿', async () => {
    const { post, refresh, update } = mount();
    fireEvent.click(screen.getByText('物料'));
    const name = await screen.findByDisplayValue('物料');
    fireEvent.change(name, { target: { value: '物料草稿' } });
    fireEvent.click(screen.getByRole('tab', { name: /业务表映射/ }));
    fireEvent.click(await screen.findByText('新增映射'));
    const drawer = within((await screen.findByText('匹配同名字段')).closest<HTMLElement>('[role="dialog"]'));
    fireEvent.change(drawer.getByRole('textbox', { name: '名称' }), { target: { value: '新映射' } });
    fireEvent.change(drawer.getByRole('textbox', { name: '编码' }), { target: { value: 'NEW' } });
    const type = drawer.getByRole('combobox', { name: '打印类型' });
    expect(drawer.getByText('物料标签 · LABEL')).toBeTruthy();
    fireEvent.mouseDown(type);
    expect(screen.queryByText('订单标签 · ORDER')).toBeNull();
    fireEvent.keyDown(type, { key: 'Escape', keyCode: 27 });
    fireEvent.mouseDown(drawer.getByRole('combobox', { name: '业务表' }));
    fireEvent.click(await screen.findByText('产品 · items'));
    fireEvent.click(drawer.getByText('匹配同名字段'));
    fireEvent.click(drawer.getByText('Save'));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const item = { ...mapping, id: undefined, name: '新映射', code: 'NEW', collectionName: 'items' };
    expect(post.mock.calls).toEqual([['saveSetting', { kind: 'mapping', item }]]);
    update({ ...settings, mappings: [...settings.mappings, { ...item, id: 9 }] });
    expect(screen.getByText('新映射')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '模型字段' }));
    expect(screen.getByDisplayValue('物料草稿')).toBeTruthy();
  });
  it('没有引用模型的打印类型时只提示下一步，不允许新建其他模型的映射', async () => {
    mount();
    fireEvent.click(screen.getByLabelText('未关联 · 业务表映射'));
    expect(await screen.findByText(/还没有打印类型使用此模型/)).toBeTruthy();
    expect(screen.queryByText('新增映射')).toBeNull();
    expect(screen.queryByText('其他映射')).toBeNull();
  });
  it('新建模型时先引导保存，返回模型字段仍保留输入', async () => {
    const { post } = mount();
    fireEvent.click(screen.getByText('新增数据模型'));
    const name = await screen.findByRole('textbox', { name: '名称' });
    fireEvent.change(name, { target: { value: '新模型' } });
    fireEvent.click(screen.getByRole('tab', { name: /业务表映射/ }));
    expect(await screen.findByText(/请先保存数据模型/)).toBeTruthy();
    expect(screen.queryByText('新增映射')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '模型字段' }));
    expect(screen.getByDisplayValue('新模型')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
  it('删除只提交映射 ID，刷新后仍能为该模型新增映射', async () => {
    const { post, refresh, update } = mount();
    fireEvent.click(screen.getByLabelText('物料 · 业务表映射'));
    const row = (await screen.findByText('库存标签')).closest('tr');
    fireEvent.click(within(row).getByText('Delete'));
    const prompt = await screen.findByText('确定删除此配置？');
    const buttons = within(prompt.closest<HTMLElement>('.ant-popconfirm')).getAllByRole('button');
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(post.mock.calls).toEqual([['deleteSetting', { kind: 'mapping', id: 7 }]]);
    update({ ...settings, mappings: [settings.mappings[1]] });
    expect(screen.queryByText('库存标签')).toBeNull();
    expect(screen.getByText('新增映射')).toBeTruthy();
  });
});

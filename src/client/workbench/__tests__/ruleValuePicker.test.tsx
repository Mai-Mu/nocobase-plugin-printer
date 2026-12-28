import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrinterCollection, Settings } from '../../../common/contracts';
import { RuleValuePicker } from '../RuleValuePicker';
import { PickData } from '../PickData';

const { client, list } = vi.hoisted(() => {
  const list = vi.fn();
  return { list, client: { resource: vi.fn(() => ({ list })) } };
});
vi.mock('@nocobase/client', () => ({
  Plugin: class {},
  useAPIClient: () => client,
  useCurrentUserContext: () => ({}),
}));
vi.mock('../../locale', () => {
  const t = (key: string, args?: any) => key.replace('{{count}}', args?.count);
  return { useT: () => t };
});

const collections: PrinterCollection[] = [
  {
    name: 'orders',
    title: '订单',
    fields: [
      { value: 'status', type: 'string', label: '状态' },
      { value: 'item', type: 'belongsTo', target: 'items', label: '物料' },
    ],
  },
  { name: 'items', title: '物料', fields: [{ value: 'code', type: 'string', label: '编号' }] },
];
const settings: Settings = {
  types: [
    { code: 'order', name: '订单', mode: 'DATABASE', sourceName: 'orders' },
    { code: 'label', name: '物料', mode: 'MODEL', sourceName: 'sku' },
  ],
  mappings: [
    {
      code: 'sku',
      name: '物料映射',
      typeCode: 'label',
      collectionName: 'orders',
      details: [{ modelField: 'product', collectionField: 'item' }],
    },
  ],
  models: [],
  templates: [],
};

function mount(overrides: Partial<React.ComponentProps<typeof RuleValuePicker>> = {}) {
  const onChange = vi.fn();
  render(
    <RuleValuePicker
      settings={settings}
      collections={collections}
      typeCode="order"
      path="status"
      label="状态"
      value={[]}
      selectedOnly={false}
      onChange={onChange}
      onClose={vi.fn()}
      {...overrides}
    />,
  );
  return onChange;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const wideTable: PrinterCollection = {
  name: 'orders',
  title: '订单',
  fields: [
    { value: 'id', type: 'integer', label: 'ID' },
    ...Array.from({ length: 12 }, (_, i) => ({ value: 'ref' + i, type: 'string', label: '外键' + i })),
    { value: 'sku', type: 'string', label: '货号' },
    { value: 'name', type: 'string', label: '名称' },
    { value: 'code', type: 'string', label: '编码' },
    { value: 'qty', type: 'integer', label: '数量' },
    { value: 'enabled', type: 'boolean', label: '启用' },
    { value: 'private', type: 'string', label: '未授权字段' },
    { value: 'lines', type: 'hasMany', label: '明细', target: 'items', children: collections[1].fields },
  ],
};
const sample = {
  id: 25,
  ref0: null,
  name: '长名称'.repeat(25),
  code: 'ORD-25',
  sku: 'SKU-23',
  qty: 0,
  enabled: false,
  lines: [{ code: 'P01' }, { code: 'P02' }],
};

describe('业务数据预览', () => {
  it('跨过前十个空列，展示完整长文本、零、否和关联明细，切换空列不影响试打印取数', async () => {
    list.mockResolvedValueOnce({ data: { data: [sample], meta: { count: 1 } } });
    const pick = vi.fn();
    render(
      <PickData
        config={{ typeCode: 'order', extraFields: ['lines.code'] }}
        collections={[wideTable]}
        settings={settings}
        template={{ schemaVersion: 1, pages: [{ width: 100, height: 70, elements: [] }] }}
        onPick={pick}
        onClose={vi.fn()}
      />,
    );
    const code = await screen.findByText(sample.code);
    expect(list.mock.calls[0][0].appends).toEqual(['lines']);
    const row = within(code.closest('tr'));
    for (const value of [sample.name, 'SKU-23', '0', '否', 'P01、P02']) expect(row.getByText(value)).toBeTruthy();
    expect(screen.queryByText('外键0')).toBeNull();
    fireEvent.click(screen.getByLabelText('显示空列'));
    expect(screen.getByText('外键0')).toBeTruthy();
    expect(screen.queryByText('未授权字段')).toBeNull();
    fireEvent.click(row.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /载入所选/ }));
    expect(JSON.parse(pick.mock.calls[0][0])).toMatchObject(sample);
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe('选择适用值', () => {
  it('适用值取完整授权列，名称和货号可以核对，保存仅回传适用字段值', async () => {
    list.mockResolvedValueOnce({ data: { data: [sample], meta: { count: 1 } } });
    const change = mount({ collections: [wideTable], path: 'code', label: '编码' });
    const code = await screen.findByText(sample.code);
    expect(list.mock.calls[0][0].fields).toBeUndefined();
    expect(screen.getByText(sample.name)).toBeTruthy();
    expect(screen.getByText(sample.sku)).toBeTruthy();
    fireEvent.click(within(code.closest('tr')).getByRole('checkbox'));
    fireEvent.click(screen.getByLabelText('显示空列'));
    expect(screen.getByText('外键0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(change).toHaveBeenCalledWith([sample.code]);
  });

  it('模型映射到关联表，搜索时使用业务字段名，跨搜索保留勾选并按字段值去重', async () => {
    list.mockResolvedValueOnce({ data: { data: [{ code: 'A' }, { code: 'A' }], meta: { count: 2 } } });
    list.mockResolvedValueOnce({ data: { data: [{ code: 'B' }], meta: { count: 1 } } });
    const changed = mount({ typeCode: 'label', path: 'product.code', label: '编号', value: ['原值'] });
    const [first] = await screen.findAllByText('A');
    expect(client.resource).toHaveBeenCalledWith('items');
    fireEvent.click(within(first.closest('tr')).getByRole('checkbox'));
    expect(screen.getByText('本次选择 2 项')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('编号'), { target: { value: 'B' } });
    fireEvent.click(screen.getByRole('button', { name: /搜\s*索/ }));
    const match = await screen.findByText('B');
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ filter: { code: { $includes: 'B' } } }),
      expect.anything(),
    );
    fireEvent.click(within(match.closest('tr')).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(changed).toHaveBeenCalledWith(['原值', 'A', 'B']);
  });

  it('只查看已选时保留 0 和 false，不访问业务表。可切换至全部，取消不会回写', async () => {
    list.mockResolvedValueOnce({ data: { data: [], meta: { count: 0 } } });
    const changed = mount({ selectedOnly: true, value: [0, false, '0'] });
    expect(screen.getByText('本次选择 2 项')).toBeTruthy();
    expect(screen.getByText('否')).toBeTruthy();
    expect(list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: '全部' }));
    await waitFor(() => expect(client.resource).toHaveBeenCalledWith('orders'));
    fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }));
    expect(changed).not.toHaveBeenCalled();
  });
});

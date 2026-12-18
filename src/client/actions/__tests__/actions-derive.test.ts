import { describe, expect, it, vi } from 'vitest';
import type { PrinterCollection, Settings } from '../../../common/contracts';
import {
  displayFields,
  displayTitle,
  previewItems,
  PrintConfig,
  printRequest,
  resolveIds,
  targetCollections,
  validIdPath,
} from '../actions-derive';

const t = (value: string) => value;
const config: PrintConfig = {
  title: '打印',
  source: '测试',
  selectionMode: 'multiple',
  printMode: 'auto',
  typeCode: 'ORDER',
  collectionName: 'orders',
  fieldName: 'id',
  previewBeforePrint: true,
  previewFields: ['number'],
};
const lookup: PrintConfig = { ...config, collectionName: 'parts', fieldName: 'items.part.id' };
const collections: PrinterCollection[] = [
  { name: 'parts', title: '零件', fields: [] },
  {
    name: 'orders',
    title: '订单',
    fields: [
      { value: 'number', label: '单号', type: 'string' },
      {
        value: 'items',
        label: '明细',
        type: 'hasMany',
        target: 'items',
        multiple: true,
        children: [
          {
            value: 'part',
            label: '零件',
            type: 'belongsTo',
            target: 'parts',
            children: [{ value: 'id', label: '编号', type: 'bigint' }],
          },
        ],
      },
    ],
  },
  { name: 'items', title: '明细', fields: [] },
];
const settings: Settings = {
  types: [
    { code: 'ORDER', name: '订单', mode: 'DATABASE', sourceName: 'orders' },
    { code: 'MODEL', name: '物料', mode: 'MODEL', sourceName: 'parts_model' },
  ],
  models: [],
  templates: [],
  mappings: ['parts', 'orders'].map((name) => ({
    code: name,
    name,
    typeCode: 'MODEL',
    collectionName: name,
    details: [],
  })),
};

describe('打印按钮配置', () => {
  it('只显示数据源或已映射的表，并优先显示当前表', () => {
    expect(targetCollections(settings, 'ORDER', collections, 'parts').map((r) => r.name)).toEqual(['orders']);
    expect(targetCollections(settings, 'MODEL', collections, 'orders').map((r) => r.name)).toEqual(['orders', 'parts']);
    expect(targetCollections(settings, 'UNKNOWN', collections, 'orders')).toEqual([]);
  });
  it('只允许指向目标表的 ID 路径，预览可以选关联字段', () => {
    const current = collections[1];
    expect(validIdPath(current, 'orders', 'id')).toBe(true);
    expect(validIdPath(current, 'orders', 'items.part.id')).toBe(false);
    expect(validIdPath(current, 'parts', 'id')).toBe(false);
    expect(validIdPath(current, 'parts', 'items.part.id')).toBe(true);
    expect(validIdPath(current, 'parts', 'items.part.code')).toBe(false);
    expect(validIdPath(current, 'another', 'items.part.id')).toBe(false);
    expect(displayFields(current, ['number', 'items.part.id', 'items', 'gone'])).toEqual(['number', 'items.part.id']);
    expect(displayTitle(current, 'items.part.id')).toEqual('明细 / 零件 / 编号');
  });
  it('只读取校验路径所经过的分支，目标表没有显式 ID 也能选中', () => {
    const unused = vi.fn(() => []);
    const relation = (value: string, target: string) => ({
      value,
      target,
      type: 'belongsTo',
      label: value,
      get children() {
        return unused();
      },
    });
    const current: PrinterCollection = {
      name: 'invoices',
      title: '发票',
      fields: [
        relation('owner', 'users'),
        {
          value: 'order',
          label: '订单',
          type: 'belongsTo',
          target: 'orders',
          children: [{ value: 'number', label: '单号', type: 'string' }, relation('part', 'parts')],
        },
      ],
    };
    expect(validIdPath(current, 'parts', 'order.part.id')).toBe(true);
    expect(validIdPath(current, 'orders', 'order.part.id')).toBe(false);
    expect(displayFields(current, ['order.number', 'order.part', 'order.missing'])).toEqual(['order.number']);
    expect(displayTitle(current, 'order.part')).toBe('订单 / part');
    expect(unused).not.toHaveBeenCalled();
  });
});

describe('打印执行范围', () => {
  it('同表无需额外查询，ID 去重并保留用户勾选顺序', async () => {
    const fetch = vi.fn();
    expect(await resolveIds([{ id: 2 }, { id: 1 }, { id: '2' }], config, fetch, t)).toEqual([2, 1]);
    expect(fetch).not.toHaveBeenCalled();
    await expect(resolveIds([], config, fetch, t)).rejects.toThrow('请先选择');
    await expect(resolveIds([{}], config, fetch, t)).rejects.toThrow('缺少 ID');
  });
  it('列未显示时重新加载关联，支持一对多、嵌套和跨行去重', async () => {
    const load = vi.fn().mockResolvedValue([
      { id: 1, items: [{ part: { id: 13 } }, { part: { id: 17 } }] },
      { id: 2, items: [{ part: { id: 19 } }, { part: { id: 13 } }] },
    ]);
    expect(await resolveIds([{ id: 2 }, { id: 1 }], lookup, load, t)).toEqual([19, 13, 17]);
    expect(load).toHaveBeenCalledWith([2, 1], ['items.part']);
    await expect(resolveIds([{ id: 2 }], { ...lookup, selectionMode: 'single' }, load, t)).rejects.toThrow(
      '多条打印数据',
    );
    await expect(resolveIds([{ id: 1 }, { id: 3 }], lookup, load, t)).rejects.toThrow('关联路径');
  });
  it('手动选中模板仅作用于当前请求，固定模式不受临时选择影响', () => {
    const manual = { ...config, printMode: 'manual' as const };
    expect(printRequest(manual, [1, 2]).templateCode).toBeUndefined();
    expect(printRequest(manual, [1, 2], 'B')).toMatchObject({
      templateCode: 'B',
      ids: [1, 2],
      previewFields: ['number'],
    });
    expect(
      printRequest({ ...config, printMode: 'fixed', templateCode: 'A', previewBeforePrint: false }, [1], 'B'),
    ).toMatchObject({ templateCode: 'A', previewFields: [] });
    expect(printRequest(config, [1], 'B').templateCode).toBeUndefined();
  });
  it('分页预览为每个模板保留对应记录和展示值', () => {
    const group = {
      category: 'DOCUMENT' as const,
      code: 'ORDER',
      name: '订单',
      template: {},
      ids: [1, 2],
      data: [{ id: 1 }, { id: 2 }],
      display: [
        { number: 'A', items: [{ part: { id: 123 } }, { part: { id: 456 } }], unused: 'other' },
        { number: 'B' },
      ],
    };
    const pages = previewItems(
      [group, { ...group, code: 'LABEL', ids: [3], data: [{ id: 3 }], display: [{ number: 'C' }] }],
      ['number', 'items.part.id'],
    );
    expect(pages[0].display).toEqual({ number: 'A', 'items.part.id': [123, 456] });
    expect(pages.map((item) => [item.code, item.sourceId, item.display.number])).toEqual([
      ['ORDER', 1, 'A'],
      ['ORDER', 2, 'B'],
      ['LABEL', 3, 'C'],
    ]);
  });
});

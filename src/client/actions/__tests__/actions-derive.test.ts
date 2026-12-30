import { describe, expect, it, vi } from 'vitest';
import { singleLabel } from '../../../common/serial';
import { templateFields, typeFields } from '../../fields-derive';
import type { PrinterCollection, Settings } from '../../../common/contracts';
import {
  displayFields,
  displayTitle,
  historyPages,
  multiIdPath,
  previewPages,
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
  it('工单按钮只提交工单主键，校验包含多值关系且指向正确的序列号表', async () => {
    const fetch = vi.fn();
    expect(multiIdPath(collections[1], 'parts', lookup.fieldName)).toBe(true);
    expect(multiIdPath(collections[1], 'items', lookup.fieldName)).toBe(false);
    expect(multiIdPath(collections[1], 'orders', 'id')).toBe(false);
    const serial = { sourceCollection: 'orders', fieldName: lookup.fieldName };
    const cfg: PrintConfig = { ...lookup, selectionMode: 'single', serial };
    expect(await resolveIds([{ id: '001', items: [{ part: { id: 77 } }] }], cfg, fetch, t)).toEqual(['001']);
    await expect(resolveIds([{ id: 1 }, { id: 2 }], cfg, fetch, t)).rejects.toThrow('一条记录');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('预览改选仅作用于当前请求，固定模板和自动直打不受临时选择影响', () => {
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
    expect(printRequest(config, [1], 'B')).toMatchObject({ printMode: 'auto', templateCode: 'B' });
    expect(printRequest(config, [1]).templateCode).toBeUndefined();
    expect(printRequest({ ...config, previewBeforePrint: false }, [1], 'B').templateCode).toBeUndefined();
  });
  it('分页预览为每个模板保留对应记录和展示值', () => {
    const group = {
      category: 'DOCUMENT' as const,
      layout: { enabled: true, x: 5, y: 1 },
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
    const pages = previewPages(
      [
        group,
        {
          ...group,
          category: 'LABEL',
          layout: null,
          code: 'LABEL',
          ids: [3],
          data: [{ id: 3 }],
          display: [{ number: 'C' }],
        },
      ],
      ['number', 'items.part.id'],
    );
    expect(pages).toMatchObject({ joined: false, length: 3, total: 3 });
    expect(pages.at(1).rows).toEqual([{ id: 2 }]);
    expect(pages.at(0).records[0].display).toEqual({ number: 'A', 'items.part.id': [123, 456] });
    expect(
      [0, 1, 2].map((index) => {
        const { group, records } = pages.at(index);
        return [group.code, records[0].sourceId, records[0].display.number];
      }),
    ).toEqual([
      ['ORDER', 1, 'A'],
      ['ORDER', 2, 'B'],
      ['LABEL', 3, 'C'],
    ]);
  });

  const mini = {
    code: 'MINI',
    name: 'Mini',
    category: 'LABEL' as const,
    template: {},
    layout: { enabled: true, x: 5, y: 1, width: 35, height: 5 },
    ids: [1, 2, 3, 4, 5, 6, 7],
    data: Array.from({ length: 7 }, (_, i) => ({ qr: i + 1 })),
  };
  it('拼版按整页预览，末页不补齐、不混入其他模板，打印总数仍按记录计算', () => {
    const second = { ...mini, code: 'OTHER', ids: [8, 9, 10], data: [{ qr: 8 }, { qr: 9 }, { qr: 10 }] };
    const pages = previewPages([mini, second, { ...mini, layout: { ...mini.layout, enabled: false } }]);
    expect(pages).toMatchObject({ joined: true, length: 10, total: 17 });
    expect(pages.at(0).records.map((r) => r.sourceId)).toEqual([1, 2, 3, 4, 5]);
    expect(pages.at(1)).toMatchObject({ page: 1, records: [{ sourceId: 6 }, { sourceId: 7 }] });
    expect(pages.at(2)).toMatchObject({
      page: 0,
      group: { code: 'OTHER' },
      records: [{ sourceId: 8 }, { sourceId: 9 }, { sourceId: 10 }],
    });
    expect(pages.at(9)).toMatchObject({ page: 6, records: [{ sourceId: 7 }] });
  });

  it('多工单拼版按 ID 与张号定位，切换模板保留选中项，合版后一张跨页也能定位', () => {
    const args = {
      groups: [
        { sourceId: 99, title: '已移除', labels: [{ id: 99, text: '无' }] },
        {
          sourceId: 2,
          title: '第二组',
          labels: [
            { id: '5', text: 'SN5' },
            { id: 7, text: 'SN7' },
          ],
        },
        { sourceId: 1, title: '第一组', labels: [{ id: 1, text: 'SN1' }] },
      ],
    };
    const group = { ...mini, ids: [1, 2, 3, 4, 5, 5, 7] };
    const index = previewPages([group], [], args).serial;
    expect(index.groups).toHaveLength(2);
    expect(index.locate()).toMatchObject({ group: 0, index: 0, entry: { id: 5, page: 0, cell: 4 } });
    const selected = index.locate({ id: '5', copy: 2 });
    expect(selected).toMatchObject({ group: 0, index: 1, entry: { page: 1, cell: 0, text: 'SN5 · 2/2' } });
    expect(index.locate({ id: 1, copy: 1 })).toMatchObject({ group: 1, index: 0, entry: { page: 0, cell: 0 } });
    const single = previewPages([{ ...group, layout: null }], [], args).serial;
    expect(single.locate(selected.entry)).toMatchObject({ group: 0, index: 1, entry: { page: 5 } });
  });

  it('前置输出跨模板时按来源内序号选择，版面格位和实际提交保持一致', () => {
    const group = (code: string, ordinals: number[]) => ({
      ...mini,
      code,
      ids: ordinals.map(() => 99),
      origins: ordinals.map((ordinal) => ({
        ordinal,
        splitIndex: Math.ceil(ordinal / 2),
        copyIndex: ordinal % 2 ? 1 : 2,
      })),
      data: ordinals.map((n) => ({ value: n })),
    });
    const groups = [group('A', [1, 2, 5, 6]), group('B', [3, 4])];
    const serial = { groups: [{ sourceId: 99, title: '', labels: [{ id: 99, text: '轴承', copies: 6 }] }] };
    const index = previewPages(groups, [], serial).serial;
    expect(index.groups[0].entries.map((v) => v.copy)).toEqual([1, 2, 3, 4, 5, 6]);
    const selection = { id: 99, copy: 4 };
    expect(index.locate(selection).entry).toMatchObject({ page: 1, cell: 1 });
    expect(singleLabel(groups, selection)).toMatchObject({
      code: 'B',
      data: [{ value: 4 }],
      ids: [99],
      origins: [{ ordinal: 4, splitIndex: 2, copyIndex: 2 }],
    });
    expect(singleLabel(groups, { id: 99, copy: 7 })).toBeUndefined();
  });

  it('前置输出仅出现在所绑定类型的模板和规则字段中，不混入来源字段或重复同名字段', () => {
    const type = { name: '标签', code: 'BOX', mode: 'DATABASE' as const, sourceName: 'items', beforeHook: 'split' };
    const options: Settings = {
      types: [type],
      templates: [],
      models: [],
      mappings: [],
      hooks: {
        before: [
          {
            code: 'split',
            name: '分箱',
            collections: ['items'],
            outputFields: [
              { name: 'code', title: '重复' },
              { name: 'last', title: '尾箱', type: 'boolean' },
            ],
          },
        ],
        after: [],
      },
    };
    const sources = [{ name: 'items', title: '物料', fields: [{ value: 'code', label: '编码', type: 'string' }] }];
    expect(templateFields(options, sources, 'BOX')).toEqual([
      ...sources[0].fields,
      { value: 'last', label: '尾箱 · 分箱', type: 'boolean' },
    ]);
    expect(typeFields(options, sources, 'BOX')).toHaveLength(1);
    options.hooks.before[0].collections = ['other'];
    expect(templateFields(options, sources, 'BOX')).toHaveLength(1);
  });

  it('万条记录按 5 × 2 拼版，跳页只读取要显示的十条，不遍历或复制整批标签', () => {
    const read = vi.fn((i: number) => 'SKU-' + i);
    const data = Array.from({ length: 10000 }, (_, i) => ({
      get code() {
        return read(i);
      },
    }));
    const pages = previewPages(
      [{ ...mini, ids: undefined, data, display: data, layout: { ...mini.layout, y: 2, height: 10 } }],
      ['code'],
    );
    expect(pages.length).toBe(1000);
    expect(read).not.toHaveBeenCalled();
    const last = pages.at(999);
    expect(last.rows).toBe(data);
    expect(last.records[0].display).toEqual({ code: 'SKU-9990' });
    expect(last.records[9].display).toEqual({ code: 'SKU-9999' });
    expect(read).toHaveBeenCalledTimes(10);
  });

  it('历史预览沿用快照纸型，按原明细索引单条补打', () => {
    const details = mini.data.map((data, i) => ({ ...mini, id: i + 20, recordId: 2, sourceId: i + 1, data }));
    const history = historyPages(details);
    expect(history.length).toBe(7);
    expect(history.at(5)).toMatchObject({
      group: { layout: mini.layout },
      rows: [{ qr: 6 }],
      records: [{ sourceId: 6 }],
      page: 0,
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  extractFields,
  readPath,
  missingFields,
  mapRecord,
  matches,
  ruleFields,
  sourcePath,
} from '../../common/resolve';
import { appendPaths, findField, modelTree } from '../fields-derive';
import { blank } from '../library-derive';

describe('打印类型与字段依赖', () => {
  it('提取表格相对列、拼接字段、必填与额外字段，不改变原始配置', () => {
    const parts = [
      { type: 'field', field: 'batch', required: true },
      { type: 'string', value: '-' },
      { type: 'field', field: 'code' },
    ];
    const template = {
      panels: [
        {
          printElements: [
            {
              printElementType: { type: 'table' },
              options: {
                field: 'lines',
                required: true,
                columns: [
                  [
                    { field: 'product.name', required: true },
                    { field: 'memo', checked: false },
                  ],
                ],
              },
            },
            {
              printElementType: { type: 'text' },
              options: { field: 'systemQrCode', dataType: 'format', format: JSON.stringify(parts) },
            },
          ],
        },
      ],
    };
    expect(extractFields({ template: JSON.stringify(template) }, ['batch', 'extra'])).toEqual({
      templateFields: ['lines', 'lines.product.name', 'batch', 'code', 'extra'],
      requiredFields: ['lines', 'lines.product.name', 'batch'],
    });
  });
  it('模型树支持先录入明细列再录入父字段', () => {
    const nodes = modelTree([
      { path: 'items.qty', title: '数量', type: 'integer' },
      { path: 'items', title: '明细', type: 'array' },
    ]);
    expect(nodes[0].multiple).toBe(true);
    expect(findField(nodes, 'items.qty')).toMatchObject({ value: 'qty', label: '数量', type: 'integer' });
    expect(appendPaths([{ ...nodes[0], target: 'lines' }], ['items', 'items.qty', 'number'])).toEqual(['items']);
  });
  it('关联列映射保持行次，零与否均为有效输入', () => {
    const original = {
      lines: [
        { amount: 0, item: { name: 'A' } },
        { amount: 2, item: { name: 'B' } },
      ],
      ready: false,
    };
    const details = [
      { modelField: 'items', collectionField: 'lines' },
      { modelField: 'items.qty', collectionField: 'lines.amount' },
      { modelField: 'items.sku', collectionField: 'lines.item.name' },
    ];
    const row = mapRecord(original, details);
    expect(readPath(row, 'items.sku')).toEqual(['A', 'B']);
    expect(row.items[0].qty).toBe(0);
    expect(original.lines[0]).not.toHaveProperty('qty');
    expect(sourcePath('items.sku', details)).toBe('lines.item.name');
    expect(missingFields(row, ['items.qty', 'ready', 'items.tax'])).toEqual(['items.tax']);
    expect(missingFields({ items: [] }, ['items.qty'])).toEqual(['items.qty']);
    expect(readPath({}, 'constructor.prototype')).toBeUndefined();
  });
  it('嵌套且或组和条件内的关联依赖', () => {
    const filter = {
      $and: [
        { active: { $eq: true } },
        { $or: [{ lines: { qty: { $gte: 12 } } }, { orderNo: { $startsWith: 'VIP' } }] },
      ],
    };
    expect(ruleFields(filter)).toEqual(['active', 'lines.qty', 'orderNo']);
    expect(matches({ active: true, lines: [{ qty: 1 }, { qty: 12 }] }, filter)).toBe(true);
    expect(matches({ active: false, orderNo: 'VIP01' }, filter)).toBe(false);
    expect(matches({ active: true, orderNo: 'VIP01' }, filter)).toBe(true);
  });
  it('单据和标签有不同的初始纸张', () => {
    expect(blank('A', 'DOCUMENT').source.panels[0]).toMatchObject({
      width: 210,
      height: 297,
      paperNumberDisabled: false,
    });
    expect(blank('B').source.panels[0]).toMatchObject({ width: 100, height: 70, paperNumberDisabled: true });
  });
});

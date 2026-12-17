import { describe, expect, it } from 'vitest';
import type { FieldNode } from '../../../common/contracts';
import { activeParts, bindingTree, parseParts, relativeFields, reorder, sequencePatch } from '../bindings-derive';
import { patchItem } from '../designer-derive';
import { choicePatch, defaultChoice } from '../inspector-derive';

const code: FieldNode = { value: 'code', label: '编码', type: 'string' };
const inventory: FieldNode = { value: 'sku', label: '物料', type: 'belongsTo', target: 'skus', children: [code] };
const lines: FieldNode = {
  value: 'details',
  label: '明细',
  type: 'hasMany',
  multiple: true,
  children: [inventory, code],
};
const fields: FieldNode[] = [inventory, { value: 'order', label: '订单', type: 'belongsTo', children: [lines] }];

describe('字段选择路径', () => {
  it('多级一对一字段可选，一对多仅在表格选择，列路径相对于绑定明细', () => {
    expect(bindingTree(fields)).toEqual([
      expect.objectContaining({
        value: 'sku',
        selectable: false,
        children: [expect.objectContaining({ value: 'sku.code', selectable: true })],
      }),
    ]);
    const tables = bindingTree(fields, true);
    expect(tables).toHaveLength(1);
    expect(tables[0].children[0]).toMatchObject({ value: 'order.details', selectable: true });
    expect(bindingTree(relativeFields(fields, 'order.details'))[0].children[0].value).toBe('sku.code');
    expect(relativeFields(fields, 'legacy.items')).toEqual([]);
  });

  it('保留旧模板的拼接扩展属性，移动和删除不改原数组', () => {
    const initial = [
      { type: 'field', field: 'sku.code', required: true, extension: 1 },
      { type: 'string', value: ';' },
    ];
    const parsed = parseParts(JSON.stringify(initial));
    expect(parsed).toEqual(initial);
    expect(reorder(parsed, 0, 1)).toEqual([initial[1], initial[0]]);
    expect(reorder(parsed, 1, 0)).toEqual([initial[0]]);
    expect(parsed).toEqual(initial);
    expect(parseParts('yyyy-MM-dd')).toBeUndefined();
    expect(parseParts({})).toBeUndefined();
  });

  it('仅启用的非空拼接接管字段，清除时恢复原字段及必填标志', () => {
    const item = { options: { field: 'sku.code', required: true, testData: '123' } };
    const parts = [
      { type: 'string', value: 'SKU-' },
      { type: 'field', field: 'serial' },
    ];
    for (const format of [parts, JSON.stringify(parts)]) {
      const next = patchItem(item, sequencePatch(format));
      expect(activeParts(next.options)).toEqual(parts);
      expect(activeParts({ format, dataType: 'datetime' })).toBeUndefined();
      expect(patchItem(next, sequencePatch()).options).toEqual(item.options);
      expect(patchItem(next, choicePatch('dataType', '', next.options.dataType)).options).toEqual(item.options);
    }
    for (const format of [undefined, '', '[]', [], '[', 'yyyy-MM-dd']) {
      expect(activeParts({ dataType: 'format', format })).toBeUndefined();
    }
  });
});

describe('属性下拉默认值', () => {
  it('区分条码、二维码和形状默认值', () => {
    expect(defaultChoice('barcodeMode', 'barcode')).toBe('CODE128');
    expect(defaultChoice('barTextMode', 'barcode')).toBe('text');
    expect(defaultChoice('qrCodeLevel', 'qrcode')).toBe('0');
    expect(defaultChoice('tableHeaderRepeat', 'table')).toBe('page');
    expect(defaultChoice('borderTop', 'hline')).toBe('true');
    expect(defaultChoice('borderLeft', 'hline')).toBe('false');
    expect(defaultChoice('borderLeft', 'vline')).toBe('true');
    expect(defaultChoice('borderRight', 'rect')).toBe('true');
    expect(defaultChoice('borderRight', 'text')).toBe('false');
  });

  it('保留零和布尔值类型，选择无额外限制的选项会移除对应配置', () => {
    expect(choicePatch('qrCodeLevel', '0')).toEqual({ qrCodeLevel: 0 });
    expect(choicePatch('hideTitle', 'false')).toEqual({ hideTitle: false });
    expect(choicePatch('fixed', 'true')).toEqual({ fixed: true });
    expect(choicePatch('barcodeMode', 'CODE128')).toEqual({ barcodeMode: 'CODE128' });
    const item = { options: { axis: 'x', textContentWrap: 'clip' } };
    const free = patchItem(item, choicePatch('axis', defaultChoice('axis', 'text')));
    expect(free.options).toEqual({ textContentWrap: 'clip' });
    expect(patchItem(free, choicePatch('textContentWrap', '')).options).toEqual({});
  });
});

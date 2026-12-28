import { describe, expect, it } from 'vitest';
import { arrange, dragDelta, geometry, kindOf, kinds, newItem, patchItem, ptPerMm, shift } from '../designer-derive';
import { functionPrompt, signature } from '../function-prompt';

describe('标签设计器', () => {
  it('固定位置后拖动、方向键和多选排列都不会改变坐标，但可以单独调整宽高', () => {
    const fixed = { id: 'a', type: 'text', options: { left: 12, top: 3, width: 5, height: 6, fixed: true } };
    const other = { id: 'b', type: 'text', options: { ...fixed.options, left: 4, fixed: false } };
    expect(shift(fixed, 1, 1)).toBe(fixed);
    expect(shift(fixed, 1, 1, true).options).toMatchObject({ left: 12, top: 3, width: 6, height: 7 });
    expect(arrange([other, fixed], [0, 1], 'left', 0)[1]).toBe(fixed);
    expect(shift(patchItem(fixed, { fixed: 'false' }), 1, 0).options.left).toBe(13);
  });

  it('提示词使用当前的函数参数和有效字段，不包含样例值和原函数', () => {
    const item = {
      id: 'a',
      type: 'text',
      options: {
        field: 'old',
        dataType: 'format',
        format: [{ type: 'field', field: 'sku.code' }],
        testData: 'SECRET',
        formatter: 'privateFn',
      },
    };
    const prompt = functionPrompt(item, 'formatter', (key) => key);
    expect(prompt).toContain('sku.code');
    expect(prompt).toContain('function(title,value,options,templateData,target)');
    expect(prompt).not.toMatch(/old|SECRET|privateFn/);
    expect(signature({ ...item, type: 'image' }, 'formatter')).toBe('function(value,options,templateData){}');
    expect(signature(item, 'styler')).toBe('function(value,options,target,templateData){}');
  });
  it('单击和细微抖动不产生编辑，按缩放比例换算 0.1 pt 步长', () => {
    expect(dragDelta(0, 0, 1)).toBeNull();
    expect(dragDelta(2, -2, 1)).toBeNull();
    expect(dragDelta(4, -8, 1.5)).toEqual({ x: 2, y: -4 });
    expect(dragDelta(4, 0, 30)).toEqual({ x: 0.1, y: 0 });
  });

  it('未编辑的坐标、样式和扩展属性保留原值，移动不影响原对象', () => {
    const original = {
      options: Object.freeze({
        field: 'oldCode',
        left: 26.6088,
        top: 7.3519,
        width: 10,
        height: 8,
        styler: 'function(){}',
      }),
      id: 'a',
      type: 'text',
      vendor: { type: 'label' },
    };
    const next = patchItem(original, { title: 'SKU', field: 'newCode' });
    expect(geometry(next).left).toBe(26.6088);
    expect(next.options.field).toBe('newCode');
    expect(next.id).toBe(original.id);
    expect(next.options.styler).toBe(original.options.styler);
    expect(next).toMatchObject({ vendor: original.vendor });
    expect(shift(next, 0.1, 0).options).toMatchObject({ left: 26.7088, top: 7.3519 });
    expect(original.options.left).toBe(26.6088);
    expect(original.options.field).toBe('oldCode');
  });

  it('各工具点击和拖入 4 × 4 mm 标签时，初始元素都在纸张范围内', () => {
    const panel = { width: 4, height: 4, items: [] };
    for (const kind of kinds) {
      const item = newItem(panel, kind, kind, { left: 100, top: 50 });
      const b = geometry(item);
      expect(kindOf(item)).toBe(kind);
      expect(b.left + b.width).toBeLessThanOrEqual(4 * ptPerMm + 0.005);
      expect(b.top + b.height).toBeLessThanOrEqual(4 * ptPerMm + 0.005);
    }
  });

  it('按元素实际宽度排等距、对齐，不改动未选中的项', () => {
    const items = [13, 25, 9, 60].map((left, i) => ({
      id: String(i),
      type: 'text',
      options: { left, top: i, width: 4 + i, height: 6 },
    }));
    const result = arrange(items, [2, 0, 1], 'spaceX', 2);
    expect(result.map((i) => i.options.left)).toEqual([17, 23, 9, 60]);
    expect(result[3]).toBe(items[3]);
    expect(arrange(items, [1, 2], 'right', 0)[2].options.left).toBe(24);
    expect(items[2].options.left).toBe(9);
  });
});

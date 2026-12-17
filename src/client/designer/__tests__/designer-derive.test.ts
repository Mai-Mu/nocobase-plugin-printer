import { describe, expect, it } from 'vitest';
import { arrange, dragDelta, geometry, kindOf, kinds, newItem, patchItem, ptPerMm, shift } from '../designer-derive';

describe('标签设计器', () => {
  it('单击和细微抖动不产生编辑，按缩放比例换算 0.1 pt 步长', () => {
    expect(dragDelta(0, 0, 1)).toBeNull();
    expect(dragDelta(2, -2, 1)).toBeNull();
    expect(dragDelta(4, -8, 1.5)).toEqual({ x: 2, y: -4 });
    expect(dragDelta(4, 0, 30)).toEqual({ x: 0.1, y: 0 });
  });

  it('未编辑的坐标、样式和扩展属性保留原值，移动不影响原对象', () => {
    const original = {
      options: Object.freeze({ left: 26.6088, top: 7.3519, width: 10, height: 8, styler: 'function(){}' }),
      printElementType: { type: 'text', field: 'oldCode' },
      vendor: { type: 'label' },
    };
    const next = patchItem(original, { title: 'SKU', field: 'newCode' });
    expect(geometry(next).left).toBe(26.6088);
    expect(next.printElementType.field).toBeUndefined();
    expect(next.options.styler).toBe(original.options.styler);
    expect(next).toMatchObject({ vendor: original.vendor });
    expect(shift(next, 0.1, 0).options).toMatchObject({ left: 26.7088, top: 7.3519 });
    expect(original.options.left).toBe(26.6088);
    expect(original.printElementType.field).toBe('oldCode');
  });

  it('各工具点击和拖入 4 × 4 mm 标签时，初始元素都在纸张范围内', () => {
    const panel = { width: '4', height: '4', printElements: [] };
    for (const kind of kinds) {
      const item = newItem(panel, kind, kind, { left: 100, top: 50 });
      const b = geometry(item);
      expect(kindOf(item)).toBe(kind);
      expect(b.left + b.width).toBeLessThanOrEqual(4 * ptPerMm + 0.005);
      expect(b.top + b.height).toBeLessThanOrEqual(4 * ptPerMm + 0.005);
    }
  });

  it('按元素实际宽度排等距、对齐，不改动未选中的项', () => {
    const items = [13, 25, 9, 60].map((left, i) => ({ options: { left, top: i, width: 4 + i, height: 6 } }));
    const result = arrange(items, [2, 0, 1], 'spaceX', 2);
    expect(result.map((i) => i.options.left)).toEqual([17, 23, 9, 60]);
    expect(result[3]).toBe(items[3]);
    expect(arrange(items, [1, 2], 'right', 0)[2].options.left).toBe(24);
    expect(items[2].options.left).toBe(9);
  });
});

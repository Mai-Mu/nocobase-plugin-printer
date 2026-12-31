import { describe, expect, it } from 'vitest';
import { editElement, storeElement } from '../../../common/design-model';
import {
  arrange,
  dragDelta,
  geometry,
  kindOf,
  kinds,
  newItem,
  patchItem,
  ptPerMm,
  ratioLocked,
  resizeItem,
  shift,
} from '../designer-derive';
import { functionPrompt, signature } from '../function-prompt';

describe('标签设计器', () => {
  it('二维码默认锁定 1:1，横向、纵向、角点拖拽及手输都保持正方形', () => {
    const qr = newItem({ width: 100, height: 70, items: [] }, 'qrcode', '二维码');
    expect(qr.options).toMatchObject({ width: 48, height: 48, widthHeightSync: true });
    expect(shift(qr, 9, 0, true).options).toMatchObject({ width: 57, height: 57 });
    expect(shift(qr, 0, -5, true).options).toMatchObject({ width: 43, height: 43 });
    expect(shift(qr, 1, 8, true).options).toMatchObject({ width: 56, height: 56 });
    expect(resizeItem(qr, 84.3).options).toMatchObject({ width: 84.3, height: 84.3 });
    expect(resizeItem(qr, undefined, 82.85).options).toMatchObject({ width: 82.85, height: 82.85 });
    const stored = storeElement(qr);
    expect(stored.lockRatio).toBe(true);
    expect(ratioLocked(editElement(stored, 100))).toBe(true);
  });

  it('原有矩形码框打开时不变形，调整后默认正方形，手动解锁可保存并重新锁定', () => {
    const qr = editElement({ id: 'qr', type: 'qr', x: 5, y: 6, width: 30, height: 28, value: 'SKU' }, 100);
    expect(ratioLocked(qr)).toBe(true);
    expect(storeElement(qr)).toMatchObject({ x: 5, y: 6, width: 30, height: 28 });
    expect(shift(qr, 0, 2, true).options.width).toBe(shift(qr, 0, 2, true).options.height);
    const free = patchItem(qr, { widthHeightSync: false });
    const stored = storeElement(resizeItem(free, 90, 40));
    expect(stored.lockRatio).toBe(false);
    const reopened = editElement(stored, 100);
    expect(ratioLocked(reopened)).toBe(false);
    expect(shift(reopened, 10, 5, true).options).toMatchObject({ width: 100, height: 45 });
    const locked = patchItem(reopened, { widthHeightSync: true });
    expect(locked.options.width).toBe(locked.options.height);
    expect(locked.options.height).toBeCloseTo(40);
  });

  it('文本切换二维码后默认取短边，其他组件仍按原比例联动', () => {
    const text = { id: 'a', type: 'text', options: { width: 60, height: 14 } };
    const qr = patchItem(text, { textType: 'qrcode' });
    expect(ratioLocked(qr)).toBe(true);
    expect(qr.options).toMatchObject({ width: 14, height: 14 });
    expect(ratioLocked(text)).toBe(false);
    const linked = patchItem(text, { widthHeightSync: true });
    expect(shift(linked, 30, 3, true).options).toMatchObject({ width: 90, height: 21 });
    expect(resizeItem(linked, undefined, 7).options).toMatchObject({ width: 30, height: 7 });
  });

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

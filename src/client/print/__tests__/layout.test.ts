import { describe, expect, it } from 'vitest';
import { defaults, loadLayout, mm, overflow, overlaps, pageRange, planSheet, printJob } from '../layout-derive';

const t = (key: string) => key;
const label = { width: 5, height: 5 };
const five = { ...defaults(label), enabled: true };
const data = ['01', '02', '03', '04', '05'].map((qr) => ({ qr }));

describe('打印与拼版', () => {
  it('默认关闭拼版，已保存的纸型和补偿不能影响普通试打', () => {
    const plan = planSheet(label, { ...five, enabled: false, width: 0, offsetX: 1, offsetY: 1 }, t);
    expect(defaults(label).enabled).toBe(false);
    expect(plan).toMatchObject({ width: 5, height: 5, capacity: 1, joined: false });
    expect(plan.position(5)).toMatchObject({ left: 0, top: 0, page: 5 });
    const job = printJob(plan, 'trial', [data[0]], 6, t);
    expect(job).toMatchObject({ count: 6, pages: 6, rows: [data[0]], guides: false });
    expect(printJob(plan, 'trial', [], 3, t)).toMatchObject({ count: 3, rows: [{}] });
  });

  it('五列按实测位置计算，补偿不影响纸型、间距和右留边', () => {
    const plan = planSheet(label, five, t);
    expect(plan).toMatchObject({ width: 35, height: 5, pitch: 7, capacity: 5, rightMargin: 1 });
    expect(data.map((_, i) => plan.position(i).left)).toEqual([1, 8, 15, 22, 29]);
    const shifted = planSheet(label, { ...five, offsetX: 0.4, offsetY: -0.1 }, t);
    expect(data.map((_, i) => mm(shifted.position(i).left))).toEqual([1.4, 8.4, 15.4, 22.4, 29.4]);
    expect(shifted.position(5)).toMatchObject({ left: 1.4, top: -0.1, page: 1 });
    expect(shifted.rightMargin).toBe(1);
  });

  it('七条试印数据按顺序输出，单列七页、五列两页，只有拼版配置预览重复首条', () => {
    const rows = [...data, { qr: '06' }, { qr: '07' }];
    const single = planSheet(label, defaults(label), t);
    expect(printJob(single, 'trial', rows, 1, t)).toMatchObject({ count: 7, pages: 7, rows });
    const plan = planSheet(label, five, t);
    const job = printJob(plan, 'trial', rows, 1, t);
    expect(job).toMatchObject({ pages: 2, count: 7, rows, guides: false });
    expect(pageRange(job, 0)).toEqual({ start: 0, end: 5 });
    expect(pageRange(job, 1)).toEqual({ start: 5, end: 7 });
    expect(printJob(plan, 'trial', rows, 2, t)).toMatchObject({ count: 14, pages: 3, rows });
    expect(printJob(plan, 'batch', data, 2, t)).toMatchObject({ count: 10, pages: 2, rows: data, guides: false });
    expect(printJob(plan, 'join', data, 1, t)).toMatchObject({ count: 5, pages: 1, rows: [data[0]], guides: true });
    expect(() => printJob(plan, 'batch', [], 1, t)).toThrow('Print.NoData');
  });

  it('跨页多行保持原标签高度和尾页左对齐', () => {
    const plan = planSheet(label, { ...five, height: 10, y: 2 }, t);
    expect(plan.position(5)).toEqual({ page: 0, row: 1, col: 0, left: 1, top: 5 });
    expect(plan.position(10)).toEqual({ page: 1, row: 0, col: 0, left: 1, top: 0 });
    expect(pageRange(printJob(plan, 'trial', [data[0]], 11, t), 1)).toEqual({ start: 10, end: 11 });
    expect(planSheet(label, { ...five, height: 12, y: 2 }, t).position(5).top).toBe(6.5);
    for (const dimensions of [
      { width: 4, height: 4 },
      { width: 100, height: 70 },
    ]) {
      expect(planSheet(dimensions, defaults(dimensions), t).position(0).top).toBe(0);
    }
  });

  it('兼容旧版留边参数且不直接开启拼版', () => {
    const legacy = Object.freeze({ x: 5, y: 1, width: 35, height: 5, offset: 1 });
    expect(loadLayout(label, legacy)).toMatchObject({ leftMargin: 1.8, horizontalGap: 1.6, enabled: false });
    expect(loadLayout(label, { ...legacy, x: 1 }).horizontalGap).toBe(0);
    expect(loadLayout(label, five)).toEqual(five);
  });

  it('拒绝超宽、超高、缺失字段与无效数量，负补偿不能掩盖版面错误', () => {
    expect(() => planSheet(label, { ...five, horizontalGap: 2.5, offsetX: -1 }, t)).toThrow('36 mm');
    for (const bad of [
      { x: 1.5 },
      { y: 0 },
      { y: 2 },
      { leftMargin: -1 },
      { width: NaN },
      { height: 0 },
      { offsetX: Infinity },
      { horizontalGap: -1 },
    ]) {
      expect(() => planSheet(label, { ...five, ...bad }, t)).toThrow();
    }
    for (const count of [-1, 0, 1.5, NaN, Infinity]) {
      expect(() => printJob(planSheet(label, five, t), 'trial', data, count, t)).toThrow('Print.InvalidQuantity');
    }
  });

  it('预检区分码框跨贴纸与跨整页，并忽略刚好相切的码框', () => {
    const box = { left: 1.2, top: 0.2, width: 4.6, height: 4.6 };
    expect(overflow({ ...box, top: 0.4 }, five)).toEqual([]);
    const [[edge, distance]] = overflow({ ...box, top: 0.5 }, five);
    expect(edge).toBe('Print.Bottom');
    expect(distance).toBeCloseTo(0.1);
    expect(overflow({ ...box, top: -0.1 }, five)).toEqual([['Print.Top', 0.1]]);
    expect(overflow({ ...box, left: 2.6 }, five)).toEqual([]);
    expect(overflow({ ...box, left: 30.6 }, five)[0][0]).toBe('Print.Right');
    expect(overlaps(box, { ...box, left: 5.6 })).toBe(true);
    expect(overlaps(box, { ...box, left: 5.8 })).toBe(false);
  });
});

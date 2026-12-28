import { describe, expect, it } from 'vitest';
import { saveDesign } from '../../../common/design-model';
import { extractFields } from '../../../common/resolve';
import { describeTemplate, preparePreview } from '../template';
import { designText } from '../text-derive';
import { pageBounds, panelOffset, renderPanel, resizeGuides, showGuides } from '../page-derive';

const templateOf = (options: any, type = 'text') => ({
  boards: [
    {
      width: 100,
      height: 70,
      items: [
        {
          id: 'cell',
          type: options.textType || type,
          options: Object.assign(options, { width: options.width ?? 50, height: options.height ?? 10 }),
        },
      ],
    },
  ],
});
const field = (field: string, opts = {}) => ({ type: 'field', field, ...opts });
const text = (value: string) => ({ type: 'string', value });

describe('文本设计和试印', () => {
  it.each(['text', 'longText', 'customText'])(
    '%s 试印和业务排版固定默认字体顺序，优先使用元素和画板字体',
    async (type) => {
      const options = { field: 'code', title: '物料编码', width: 86, height: 14, fontSize: 9 };
      const template = templateOf(options, type);
      const font = async (business: boolean) => {
        const result = await preparePreview(template, { code: '10000001' }, undefined, business);
        return result.template.boards[0].items[0].options.fontFamily;
      };
      expect(await font(true)).toMatch(/^Noto Sans CJK SC, Noto Sans SC, Arial,/);
      expect(await font(false)).toBe(await font(true));
      expect(options).not.toHaveProperty('fontFamily');
      Object.assign(template.boards[0], { fontFamily: 'SimSun' });
      expect(await font(true)).toBe('SimSun');
      Object.assign(options, { fontFamily: 'Microsoft YaHei' });
      expect(await font(true)).toBe('Microsoft YaHei');
    },
  );

  it('试印通过内嵌 QuickJS 执行格式化和样式函数', async () => {
    const template = templateOf({
      field: 'code',
      formatter: '(title, value) => "标签-" + value',
      styler: '(value, options, target) => { target.css("color", "#ff0000"); }',
    });
    const preview = await preparePreview(template, { code: '42' });
    expect(preview.data.preview_0_0).toBe('标签-42');
    expect(preview.template.boards[0].items[0].options.color).toBe('#ff0000');
  });

  it.each(['text', 'longText', 'customText'])('%s 绑定标题只显示一个冒号，原文保持不变', async (type) => {
    const options = { field: 'code', title: '物料编码：', testData: '123' };
    expect(designText({}, '物料编码', 'code')).toBe('物料编码：');
    expect(designText(options, options.title, options.field)).toBe('物料编码：123');
    expect(designText(options, '物料编码:', options.field)).toBe('物料编码：123');
    expect(designText(options, '物料编码')).toBe('物料编码');
    expect(designText(options, '', 'code')).toBe('123');
    expect(designText({ ...options, hideTitle: true }, options.title, 'code')).toBe('123');
    const template = templateOf(options, type);
    const trial = await preparePreview(template, {});
    // 引擎为有绑定的文本自动加冒号，传入标题不能再带分隔符。
    expect(trial.template.boards[0].items[0].options).toMatchObject({
      title: '物料编码',
      field: 'preview_0_0',
    });
    expect(trial.data.preview_0_0).toBe('123');
    expect(options.title).toBe('物料编码：');
    expect((await preparePreview(template, {}, undefined, true)).data.preview_0_0).toBe('');
    for (const code of [false, 0, '', null, 'A']) {
      expect((await preparePreview(template, { code })).data.preview_0_0).toBe(String(code ?? ''));
    }
  });

  it('无样例时拼接使用同画板的单字段测试值，样例及正式打印不混入这些值', async () => {
    const template = templateOf({ field: 'code', testData: '123' });
    const add = (options: any) => template.boards[0].items.push(templateOf(options).boards[0].items[0]);
    add({ field: 'sku.name', testData: '拿铁' });
    add({
      textType: 'qrcode',
      dataType: 'format',
      field: 'code',
      testData: '旧值',
      format: [field('code'), field('sku.name')],
    });
    add({ textType: 'barcode', field: 'barcode', testData: 'ABC' });
    expect((await preparePreview(template, {})).data).toMatchObject({ preview_0_2: '123拿铁', preview_0_3: 'ABC' });
    expect((await preparePreview(template, { code: '实值' })).data).toMatchObject({
      preview_0_2: '实值',
      preview_0_3: '',
    });
    expect((await preparePreview(template, {}, undefined, true)).data.preview_0_2).toBe('');
    add({ field: 'code', testData: '456' });
    expect((await preparePreview(template, {})).data.preview_0_2).toBe('拿铁');
  });

  it('拼接替代旧字段和测试数据，设计显示结构，实际取数保留零和否', async () => {
    const options = {
      title: '编号',
      field: 'old',
      testData: '旧值',
      required: true,
      dataType: 'format',
      format: JSON.stringify([text('P'), field('sku.code'), text('/'), field('ok', { required: false })]),
    };
    const template = templateOf(options);
    expect(designText(options, options.title, options.field)).toBe('编号：P{sku.code}/{ok}');
    expect(extractFields(saveDesign(template))).toEqual({
      templateFields: ['sku.code', 'ok'],
      requiredFields: ['sku.code'],
    });
    expect(describeTemplate(template).fields).toEqual(['sku.code', 'ok']);
    for (const business of [true, false]) {
      const { data } = await preparePreview(template, { old: '旧', sku: { code: 0 }, ok: false }, undefined, business);
      expect(data.preview_0_0).toBe('P0/false');
    }
    options.format = '[]';
    expect(designText(options, options.title, options.field)).toBe('编号：旧值');
    expect(extractFields(saveDesign(template))).toEqual({ templateFields: ['old'], requiredFields: ['old'] });
    expect(describeTemplate(template).fields).toEqual(['old']);
    expect((await preparePreview(template, { old: '原字段' })).data.preview_0_0).toBe('原字段');
    options.format = '[';
    expect(designText(options, options.title, options.field)).toBe('编号');
    expect(() => extractFields(saveDesign(template))).toThrow();
    await expect(preparePreview(template, {})).rejects.toThrow('Invalid JSON');
  });
});

describe('业务模板取值', () => {
  it.each(['qrcode', 'barcode', 'text'])('拼接 %s 支持零基截取、前补零、布尔、周码及多级路径', async (textType) => {
    const format = [
      field('sku.code', { start: 2, length: 3 }),
      text(';'),
      field('qty', { length: 4, padStart: 4 }),
      text(';'),
      field('active', { dataType: 'boolean', format: 'OK:NG', length: 4 }),
      text(';'),
      field('date', { dataType: 'datetime', format: 'yyyy-ww' }),
      text(';'),
      field('sku.code', { start: -2 }),
    ];
    const data = { sku: { code: 'ABCDEFG' }, qty: 12, active: false, date: '2021-01-01T10:30:00' };
    const { data: output } = await preparePreview(
      templateOf({ dataType: 'format', textType, hideTitle: true, format: JSON.stringify(format) }),
      data,
    );
    expect(output.preview_0_0).toBe('CDE;0012;NG;2020-53;FG');
  });
  it('保留厂商日期字符、按数组拼接和布尔值正向映射', async () => {
    const format = [
      field('date', { dataType: 'datetime', format: 'yyyy-MM-dd HH:mm:ss N X x n P p v q' }),
      text('/'),
      field('ok', { dataType: 'boolean', format: 'Y:N' }),
    ];
    const { data } = await preparePreview(templateOf({ dataType: 'format', format }), {
      date: '2025-12-10T12:04:05',
      ok: 1,
    });
    expect(data.preview_0_0).toBe('2025-12-10 12:04:05 O C L M A A A 4/Y');
  });
  it('表格按一对多数组输出，使用列相对路径并保留 0 和 false', async () => {
    const columns = [[{ field: 'sku.code' }, { field: 'qty' }, { field: 'ok' }]];
    const { data } = await preparePreview(templateOf({ field: 'order.items', columns }, 'table'), {
      order: {
        items: [
          { sku: { code: 'A' }, qty: 0, ok: false },
          { sku: { code: 'B' }, qty: 3, ok: true },
        ],
      },
    });
    expect(data.preview_0_0).toEqual([
      { c_0_0: 'A', c_0_1: '0', c_0_2: 'false' },
      { c_0_0: 'B', c_0_1: '3', c_0_2: 'true' },
    ]);
  });
  it('仅工作台可回退示例明细，缺少业务绑定值时不打印演示数据', async () => {
    const template = templateOf(
      { field: 'order.items', columns: [[{ field: 'code' }]], testData: [{ code: 'DEMO' }] },
      'table',
    );
    expect((await preparePreview(template, {})).data.preview_0_0).toEqual([{ c_0_0: 'DEMO' }]);
    expect((await preparePreview(template, {}, undefined, true)).data.preview_0_0).toEqual([]);
    const qr = templateOf({ field: 'code', textType: 'qrcode', testData: 'DEMO-QR' });
    expect((await preparePreview(qr, {}, undefined, true)).data.preview_0_0).toBe('');
    expect(
      (await preparePreview(templateOf({ textType: 'qrcode', testData: 'DEMO-QR' }), {}, undefined, true)).data
        .preview_0_0,
    ).toBe('DEMO-QR');
  });
  it('异常拼接长度不会为单个字段分配超大字符串', async () => {
    const format = [field('code', { length: 999999999 })];
    await expect(preparePreview(templateOf({ dataType: 'format', format }), { code: 'Q' })).rejects.toThrow('截取长度');
  });
});

describe('画板偏移', () => {
  it.each([
    { leftOffset: '-2.25', topOffset: '1.1', x: -2.25, y: 1.1 },
    { leftOffset: 0.1, topOffset: -3, x: 0.1, y: -3 },
    { leftOffset: 'abc', topOffset: null, x: 0, y: 0 },
  ])('设计、试印和正式打印使用同一组 pt 偏移，不改动原坐标 $x, $y', async ({ leftOffset, topOffset, x, y }) => {
    const panel = { ...templateOf({ title: '测试', left: 10, top: 11 }).boards[0], leftOffset, topOffset };
    expect(panelOffset(panel)).toEqual({ x, y });
    for (const business of [false, true]) {
      const preview = await preparePreview({ boards: [renderPanel(panel, false)] }, {}, undefined, business);
      const [paper] = preview.template.boards;
      expect(paper).toMatchObject({ leftOffset: x, topOffset: y });
      expect(paper.items[0].options).toMatchObject({ left: 10, top: 11 });
    }
    expect(panel).toMatchObject({ leftOffset, topOffset });
  });
});

describe('页眉页脚边界', () => {
  const original = Object.freeze({ width: 210, height: 297, panelPageRule: 'none' });
  it('默认单据显示页码，显式关闭分页时保留设置，标签不额外显示页码和分界线', () => {
    expect(renderPanel(original, true)).toMatchObject({ paperHeader: 90, paperNumberDisabled: false });
    expect(showGuides(original, false)).toBe(false);
    expect(renderPanel(original, false)).toMatchObject({ paperNumberDisabled: true, panelPageRule: 'none' });
    expect(renderPanel({ ...original, paperNumberDisabled: false }, false).paperNumberDisabled).toBe(false);
    expect(renderPanel(original, true).panelPageRule).toBe('none');
    expect(original.panelPageRule).toBe('none');
  });
  it('切换较小纸型仍保留有效正文区，页脚和页眉不可交错', () => {
    const guides = resizeGuides({ ...original, paperHeader: 90, paperFooter: 778 }, 5);
    expect(guides.paperHeader).toBeLessThan(guides.paperFooter);
    expect(guides.paperFooter).toBeLessThan((5 * 72) / 25.4);
    const bounds = pageBounds({ ...original, paperHeader: 60, paperFooter: 55 });
    expect(bounds.paperFooter).toBeGreaterThan(bounds.paperHeader);
  });
});

import { describe, expect, it } from 'vitest';
import { extractFields } from '../../common/resolve';
import { compileDraft, inputSchema } from '../mcp/label';

const box = { xMm: 0, yMm: 0, widthMm: 4, heightMm: 4 };
const base = { name: '微型标签', widthMm: 4, heightMm: 4 };
const qr = { ...box, kind: 'qrcode' };

describe('标签图片导入的静态草稿', () => {
  it('保留图中文字和顺序，码值使用制式示例，草稿与工具描述都没有业务字段', () => {
    const text = '  产品  A&B\n<10 mm>  {code}  ';
    const result = compileDraft({
      ...base,
      name: '  样例  ',
      widthMm: 100,
      heightMm: 70,
      elements: [
        { ...box, kind: 'text', text, fontSizePt: 9.5, weight: 'bold', align: 'right' },
        { ...box, kind: 'rect', xMm: 10 },
        { ...qr, xMm: 20 },
        { ...box, kind: 'barcode', xMm: 30 },
        { ...box, kind: 'barcode', xMm: 40, barcodeMode: 'EAN13' },
        { ...box, kind: 'oval', xMm: 50 },
      ],
      notes: ['  首字模糊  '],
    });
    expect(result.name).toBe('样例');
    expect(result.elementCount).toBe(9);
    expect(result.warnings).toEqual([
      '首字模糊',
      expect.stringContaining('示例值'),
      expect.stringContaining('CODE128'),
    ]);
    expect(extractFields(result.template)).toEqual({ templateFields: [], requiredFields: [] });
    const [panel] = result.template.panels;
    expect(panel).toMatchObject({
      width: 100,
      height: 70,
      paperHeader: 0,
      paperFooter: 198.43,
      paperNumberDisabled: true,
    });
    const elements = panel.printElements;
    expect(elements[0]).toEqual({
      options: {
        left: 0,
        top: 0,
        width: 11.34,
        height: 11.34,
        title: text,
        fontSize: 9.5,
        fontWeight: 'bold',
        textAlign: 'right',
        textContentVerticalAlign: 'middle',
      },
      printElementType: { type: 'text', title: '文本' },
    });
    expect(elements[5].options).toMatchObject({ textType: 'qrcode', testData: 'DEMO-QR', hideTitle: true });
    expect(elements[6].options).toMatchObject({ textType: 'barcode', barcodeMode: 'CODE128', testData: '1234567890' });
    expect(elements[7].options).toMatchObject({ barcodeMode: 'EAN13', testData: '5901234123457' });
    expect(elements[8].printElementType).toEqual({ type: 'oval' });
    expect(inputSchema.additionalProperties).toBe(false);
    for (const variant of inputSchema.properties.elements.items.oneOf) {
      expect(variant.additionalProperties).toBe(false);
      expect(variant.properties).not.toHaveProperty('field');
    }
  });

  it('同一行的标题和数据默认上下居中，独立保留左右对齐和原图指定的上下对齐', () => {
    const cell = { kind: 'text', yMm: 9.2, widthMm: 18, heightMm: 7 };
    const draft = compileDraft({
      name: '物料标签',
      widthMm: 70,
      heightMm: 100,
      elements: [
        { ...cell, xMm: 2, text: '数量：', fontSizePt: 8, align: 'left' },
        { ...cell, xMm: 22, text: '14', fontSizePt: 9, align: 'right', verticalAlign: 'middle' },
        { ...cell, xMm: 42, text: '版本号', verticalAlign: 'top' },
        { ...cell, xMm: 42, yMm: 20, text: '01', verticalAlign: 'bottom' },
        { ...qr, xMm: 62, yMm: 10 },
      ],
    });
    const [label, value, title, version, code] = draft.template.panels[0].printElements.map((e) => e.options);
    expect(label).toMatchObject({ textAlign: 'left', textContentVerticalAlign: 'middle' });
    expect(value).toMatchObject({
      textAlign: 'right',
      textContentVerticalAlign: 'middle',
      top: label.top,
      height: label.height,
    });
    expect(title.textContentVerticalAlign).toBe('top');
    expect(version.textContentVerticalAlign).toBe('bottom');
    expect(code).not.toHaveProperty('textContentVerticalAlign');
  });

  it.each([
    { widthMm: 4, heightMm: 4, x: 0, y: 0, w: 4, h: 4, edges: [0, 0, 1133, 1133] },
    { widthMm: 100, heightMm: 70, x: 0, y: 0, w: 100, h: 70, edges: [0, 0, 28346, 19842] },
    { widthMm: 100, heightMm: 70, x: 1.37, y: 1.275, w: 43.52, h: 43.11, edges: [388, 361, 12725, 12582] },
  ])(
    '在 $widthMm × $heightMm mm 画板上，方框与四条独立线逐点一致，左边距 $x mm',
    ({ widthMm, heightMm, x, y, w, h, edges }) => {
      const paper = { ...base, widthMm, heightMm };
      const rect = { xMm: x, yMm: y, widthMm: w, heightMm: h, kind: 'rect' };
      const stroke = 0.26458;
      const result = compileDraft({ ...paper, elements: [rect] });
      expect(result).toEqual(
        compileDraft({
          ...paper,
          elements: [
            { ...rect, kind: 'hline', heightMm: stroke },
            { ...rect, kind: 'hline', heightMm: stroke, yMm: y + h - stroke },
            { ...rect, kind: 'vline', widthMm: stroke },
            { ...rect, kind: 'vline', widthMm: stroke, xMm: x + w - stroke },
          ],
        }),
      );
      const [left, top, right, bottom] = edges;
      const units = result.template.panels[0].printElements.map(({ options, printElementType }) => [
        printElementType.type,
        ...['left', 'top', 'width', 'height', 'borderWidth'].map((key) => Math.round(Number(options[key]) * 100)),
      ]);
      expect(units).toEqual([
        ['hline', left, top, right - left, 75, 75],
        ['hline', left, bottom - 75, right - left, 75, 75],
        ['vline', left, top, 75, bottom - top, 75],
        ['vline', right - 75, top, 75, bottom - top, 75],
      ]);
    },
  );

  it('未提供有效宽高、名称、元素或复核说明时拒绝导入', () => {
    for (const patch of [
      { name: '  ' },
      { name: 'a'.repeat(81) },
      { widthMm: undefined },
      { heightMm: null },
      { widthMm: '4' },
      { heightMm: 0 },
      { heightMm: Infinity },
      { widthMm: 2001 },
      { elements: [] },
      { elements: Array(513).fill(qr) },
      { notes: [' '] },
      { notes: [{}] },
      { template: {} },
      { enabled: true },
      { typeCode: 'type' },
      { image: 'data:' },
    ])
      expect(() => compileDraft({ ...base, elements: [qr], ...patch })).toThrow();
  });

  it('拒绝越界元素、非法样式、真实码值和字段脚本，错误定位到对应元素', () => {
    const text = { ...box, kind: 'text', text: '样例' };
    for (const bad of [
      null,
      { ...qr, xMm: -1 },
      { ...qr, yMm: 1 },
      { ...qr, widthMm: NaN },
      { ...qr, heightMm: 0.0001 },
      { ...qr, kind: 'html' },
      { ...qr, testData: '真实码值' },
      { ...qr, barcodeMode: 'CODE39' },
      { ...qr, kind: 'barcode', barcodeMode: 'unknown' },
      { ...text, text: '' },
      { ...text, text: 'a'.repeat(4097) },
      { ...text, weight: '100' },
      { ...text, align: 'top' },
      { ...text, verticalAlign: 'center' },
      { ...qr, verticalAlign: 'middle' },
      { ...text, fontSizePt: Infinity },
      { ...text, field: 'sku' },
      { ...text, options: {} },
      { ...text, formatter: 'function(){}' },
      { ...text, ['__proto__']: {} },
      { ...text, constructor: 'x' },
    ])
      expect(() => compileDraft({ ...base, elements: [qr, bad] })).toThrow(/第 2 个元素/);
  });
});

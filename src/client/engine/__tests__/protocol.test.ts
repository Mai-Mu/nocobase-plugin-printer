import { describe, expect, it } from 'vitest';
import { openDesign, saveDesign, singlePage, points, millimeters, placeFlow } from '../../../common/design-model';
import { validateTemplate, templateDependencies } from '../../../common/template-protocol';
import { sameDesign, stableJson } from '../../../common/versioning';
import { templateSchema } from '../../../common/template-schema';
import { kinds, newItem, patchItem } from '../../designer/designer-derive';
import { preparePreview, parseTemplate, serializeTemplate, canvasSamples } from '../template';
import { miniData, miniTemplate } from '../../samples/label-5x5';
import { shipmentData } from '../../samples/example-data';
import sample from '../../samples/label-100x70.json';
import data from '../../samples/print-data.json';
import box from '../../../../docs/examples/BOX_PRINT.json';
import shipment from '../../../../docs/examples/DELIVERY_NOTE.json';

const element = { id: 'sku', type: 'text', x: 0, y: 0, width: 20, height: 5, value: { field: 'sku.code' } };
const sheet = (...elements: any[]) => ({ schemaVersion: 1, pages: [{ width: 100, height: 70, elements }] });
const roundTrip = (spec: unknown) => saveDesign(openDesign(spec));

describe('模板 V1 · 编辑与保存', () => {
  it('发布的机器可读契约与前后端使用同一份定义', async () => {
    expect((await import('../../../../docs/template-v1.schema.json')).default).toEqual(templateSchema);
  });
  it('交付的模板与样例数据和设计器内置数据相同', async () => {
    expect((await import('../../../../docs/examples/MICRO_5X5.json')).default).toEqual(miniTemplate);
    expect((await import('../../../../docs/examples/MICRO_5X5.data.json')).default).toEqual(miniData);
    expect((await import('../../../../docs/examples/DELIVERY_LABEL.json')).default).toEqual(sample);
    expect((await import('../../../../docs/examples/DELIVERY_LABEL.data.json')).default).toEqual(data);
    expect((await import('../../../../docs/examples/DELIVERY_NOTE.data.json')).default).toEqual(shipmentData);
  });
  it.each([box, sample, shipment])('示例可以稳定往返，正常化默认值不会产生重复版本', (spec) => {
    const design = openDesign(spec),
      formatted = saveDesign(design);
    const copy = JSON.stringify(spec);
    expect(sameDesign(spec, formatted)).toBe(true);
    expect(stableJson(roundTrip(formatted))).toEqual(stableJson(formatted));
    expect(parseTemplate(serializeTemplate(formatted)).source).toEqual(formatted);
    expect(JSON.stringify(spec)).toBe(copy);
  });
  it.each(kinds)('%s 工具创建、保存、重开，修改尺寸后保持同一个元素 ID', (kind) => {
    const board = { width: 100, height: 70, items: [] };
    const item = newItem(board, kind, kind);
    const doc = singlePage({ ...board, items: [item] });
    const saved = openDesign(doc).boards[0].items[0];
    expect(saved).toMatchObject({ id: item.id, type: item.type });
    expect(saved.options.left).toBeCloseTo(item.options.left, 6);
    const next = singlePage({ ...board, items: [patchItem(saved, { height: 12 })] });
    expect(validateTemplate(next).pages[0].elements[0].id).toEqual(item.id);
    expect(roundTrip(next)).toEqual(next);
  });
  it('多画板共享变量，未使用变量不请求字段，必填按实际引用传播，计数标记延迟替换', async () => {
    const spec = {
      schemaVersion: 1,
      variables: {
        spare: { field: 'neverRead' },
        id: [{ field: 'sku.code', start: -3 }, '-', { field: 'quantity', padStart: 4, required: false }],
        print: ['#', { var: 'id' }, ' ', { system: 'printPage' }],
        counter: [{ system: 'pageNo' }, '/', { system: 'pageCount' }],
      },
      pages: [
        { width: 50, height: 20, elements: [{ ...element, value: { var: 'print' }, required: true }] },
        { width: 80, height: 40, elements: [{ ...element, id: 'page', value: { var: 'counter' } }] },
      ],
    };
    expect(templateDependencies(spec, ['sku.code', 'custom'])).toEqual({
      templateFields: ['sku.code', 'quantity', 'printPage', 'custom'],
      requiredFields: ['sku.code', 'printPage'],
    });
    const design = openDesign(spec);
    const output = await preparePreview(design, { sku: { code: 'ABCDEF' }, quantity: 0, printPage: 3 }, String, true);
    expect(output.data.preview_0_0).toBe('#DEF-0000 3');
    expect(output.template.boards[1].items[0].segments).toEqual([
      '',
      { system: 'pageNo' },
      '/',
      { system: 'pageCount' },
    ]);
    expect(singlePage(design.boards[1]).variables).toEqual(spec.variables);
  });
  it('实际交货模板共享周码、箱码和包装数量，条码和二维码的值均可复核', async () => {
    const values = Object.values((await preparePreview(openDesign(sample), data, String, true)).data);
    expect(values).toContain(
      'DEMO-PN-0248;202650;DEMO001;202650;000025;DEMO SERIES A;BDEMO0012026121100042CN;Demo Plant A;DEMO-SKU-0086',
    );
    expect(values).toContain('DEMO-PN-0248000025BDEMO0012026121100042CN');
  });
  it('保留显式数值 0、空串、含冒号的布尔映射、Unicode 截取和明细的原始汇总值', async () => {
    const spec = sheet(
      {
        ...element,
        value: [
          { field: 'ok', boolean: ['通过:是', ''] },
          ' ',
          { field: 'qty', decimals: 0 },
          ' ',
          { field: 'row', start: 1, length: 2, padStart: 3 },
        ],
      },
      {
        id: 'table',
        type: 'table',
        width: 60,
        height: 30,
        rows: 'items',
        columns: [
          { field: 'ok', boolean: ['Y:1', 'N:0'] },
          { field: 'qty', decimals: 2, start: 1, padStart: 5, summary: { type: 'sum', decimals: 2 } },
        ],
      },
    );
    for (const input of [spec, roundTrip(spec)]) {
      const prepared = await preparePreview(
        openDesign(input),
        { ok: true, qty: 0, row: '文🎯字', items: [{ ok: false, qty: 12.135 }] },
        String,
        true,
      );
      expect(prepared.data).toEqual({
        preview_0_0: '通过:是 0 0🎯字',
        preview_0_1: [{ c_0_0: 'N:0', c_0_1: '02.14' }],
      });
      expect(prepared.template.boards[0].items[1].tableData.rawRows[0]).toEqual({ c_0_1: 12.135 });
    }
  });
  it('画布用首条样例显示动态字段和每栏一行，跳过脚本并隔离未完成的单个元素', async () => {
    const fail = 'function(){throw new Error("仅允许试印运行")}';
    const spec = sheet(
      { ...element, formatter: fail },
      { id: 'bad', type: 'image', width: 25, height: 15, value: { field: 'bad' } },
      {
        id: 't',
        type: 'table',
        width: 40,
        height: 20,
        rows: 'items',
        lanes: 2,
        columns: [{ field: 'code', styler: fail }],
      },
    );
    const first = { sku: { code: 'A1' }, bad: 'invalid', items: [{ code: 'A' }, { code: 'B' }, { code: 'C' }] };
    const design = openDesign(spec);
    const result = await canvasSamples(design.boards[0], JSON.stringify([first, { sku: { code: 'A2' } }]));
    expect(result.has('bad')).toBe(false);
    expect(result.get('sku').value).toBe('A1');
    expect(result.get('t').rows).toEqual([{ c_0_0: 'A' }, { c_0_0: 'B' }]);
    expect((await canvasSamples(design.boards[0], '[')).size).toBe(0);
    await expect(preparePreview(design, first)).rejects.toThrow('仅允许试印运行');
  });
  it('绑定的图片保存测试图，业务数据为空时不误用，解绑重开可改成固定图片', async () => {
    const png = 'data:image/png;base64,aGk=';
    const input = sheet({
      id: 'logo',
      type: 'image',
      width: 10,
      height: 5,
      value: { field: 'photo' },
      sample: png,
      fit: 'contain',
    });
    const doc = roundTrip(input);
    expect(doc.pages[0].elements[0].sample).toBe(png);
    const design = openDesign(doc);
    expect((await preparePreview(design, {})).template.boards[0].items[0].options.src).toBe(png);
    expect((await preparePreview(design, {}, String, true)).template.boards[0].items[0].options.src).toBe('');
    const board = design.boards[0];
    board.items[0] = patchItem(board.items[0], { field: undefined });
    expect(singlePage(board).pages[0].elements[0].value).toBe(png);
  });
  it('流式页拖动、调整边距和换纸会保留页脚锚点以及延伸至续页的正文', () => {
    const page = {
      width: 100,
      height: 60,
      margin: 5,
      header: { height: 5, elements: [] },
      body: [
        { id: 'a', type: 'longText', height: 50, value: '长文本' },
        { id: 'b', type: 'text', gap: 3, value: '签字' },
      ],
      footer: { height: 5, elements: [{ ...element, id: 'f', y: 1 }] },
    };
    const board = openDesign({ schemaVersion: 1, pages: [page] }).boards[0];
    const bigger = placeFlow(
      { ...board, width: 120, height: 100, margin: points(8), paperHeader: points(13), paperFooter: points(87) },
      board,
    );
    const result = singlePage(bigger).pages[0];
    expect(result.body.map((i) => i.id)).toEqual(['a', 'b']);
    expect(result.body[1]).toMatchObject({ gap: 3, width: 104 });
    expect(result.footer.elements[0]).toMatchObject({ x: 0, y: 1 });
    const moved = placeFlow(
      { ...bigger, items: bigger.items.map((i) => (i.id === 'b' ? patchItem(i, { top: points(9) }) : i)) },
      bigger,
    );
    expect(singlePage(moved).pages[0].header.elements[0].id).toBe('b');
  });
  it('毫米坐标与字号互不影响，重复编辑不会积累偏移', () => {
    const spec = sheet({
      ...element,
      x: 2.5184517,
      style: {
        fontSize: 11,
        lineHeight: 12,
        letterSpacing: 2,
        borderWidth: 0.26458,
        edges: { left: { width: 0.21, style: 'dashed', color: '#00f' }, top: null },
      },
    });
    const item = openDesign(spec).boards[0].items[0];
    expect(item.options.fontSize).toBe(11);
    expect(item.options.left).toBeCloseTo((2.5184517 * 72) / 25.4, 7);
    expect(millimeters(points(0.002))).toBeCloseTo(0.002, 7);
    let result = roundTrip(spec);
    for (let i = 0; i < 50; i++) result = roundTrip(result);
    expect(result.pages[0].elements[0]).toMatchObject(spec.pages[0].elements[0]);
    expect(sameDesign(spec, sheet({ ...element, x: 2.51845177 }))).toBe(false);
  });
  it.each([true, false])('分组序号连续 %s，样式函数和小计保留记录位置', async (continuousSequence) => {
    const spec = sheet({
      id: 'g',
      type: 'table',
      width: 60,
      height: 20,
      groupBy: ['g'],
      rows: 'lines',
      continuousSequence,
      columns: [{ field: 'g' }, { type: 'sequence', formatter: '(v,row,index)=>v+"-"+index' }, { field: 'code' }],
    });
    const values = await preparePreview(openDesign(spec), { lines: [{ g: '甲' }, { g: '乙' }, { g: '甲' }] });
    const order = values.template.boards[0].items[0].tableData.order;
    expect(order).toEqual([0, 2, 1]);
    expect(order.map((i) => values.data.preview_0_0[i].c_0_1)).toEqual([
      '1-0',
      '2-2',
      continuousSequence ? '3-1' : '1-1',
    ]);
  });
});

describe('模板 V1 · 校验失败时能定位具体问题', () => {
  it.each([
    ['版本', { schemaVersion: 2, pages: [] }, 'Template.Version'],
    ['二次包装', { template: JSON.stringify(sheet()) }, 'Template.Version'],
    ['无画板', { schemaVersion: 1, pages: [] }, 'pages'],
    ['未知属性', sheet({ ...element, style: { notAStyle: 10 } }), 'notAStyle'],
    ['重复标识', sheet(element, element), 'Template.Duplicate'],
    ['缺少尺寸', sheet({ id: 'a', type: 'text' }), 'Template.Geometry'],
    ['混合尺寸', sheet({ ...element, type: 'qr', size: 5 }), 'Template.Geometry'],
    ['斜线', sheet({ id: 'a', type: 'line', x2: 2, y2: 2 }), 'Template.Line'],
    ['循环变量', { ...sheet(), variables: { a: { var: 'b' }, b: { var: 'a' } } }, 'Template.Variable'],
    ['未定义变量', sheet({ ...element, value: { var: 'test' } }), 'Template.Variable'],
    ['无效数字', sheet({ ...element, value: { field: 'a', decimals: 13 } }), 'decimals'],
    ['多重类型', sheet({ ...element, value: { field: 'a', decimals: 1, date: 'yyyy' } }), 'Template.Conversion'],
    ['页码用于码图', sheet({ ...element, type: 'qr', value: { system: 'pageCount' } }), 'Template.Counter'],
    ['页眉页脚相交', { schemaVersion: 1, pages: [{ width: 30, height: 10, margin: 5, body: [] }] }, 'Template.Region'],
    ['双重排版', { schemaVersion: 1, pages: [{ width: 30, height: 10, elements: [], body: [] }] }, 'Template.Unknown'],
    [
      '多个排序列',
      sheet({
        id: 'a',
        type: 'table',
        width: 10,
        height: 10,
        columns: [
          { field: 'x', sort: 'asc' },
          { field: 'y', sort: 'desc' },
        ],
      }),
      'Template.Columns',
    ],
    [
      '失效的分组',
      sheet({ id: 'a', type: 'table', width: 10, height: 10, groupBy: ['y'], columns: [{ field: 'x' }] }),
      'Template.Columns',
    ],
    [
      '隐藏全部列',
      sheet({ id: 'a', type: 'table', width: 10, height: 10, columns: [{ field: 'x', visible: false }] }),
      'Template.Columns',
    ],
    [
      '跨行覆盖越界',
      sheet({ id: 'a', type: 'table', width: 20, height: 10, columns: [{ field: 'x', rowspan: 2 }] }),
      'Template.Columns',
    ],
    [
      '表头缺列',
      sheet({
        id: 'a',
        type: 'table',
        width: 20,
        height: 10,
        columns: [[{ label: '分组', colspan: 2 }], [{ field: 'x' }]],
      }),
      'Template.Columns',
    ],
    [
      '栏间距大于纸宽',
      sheet({ id: 'a', type: 'table', width: 20, height: 10, lanes: 3, laneGap: 11, columns: [{ field: 'x' }] }),
      'Template.Columns',
    ],
    [
      '表头不支持的无效样式',
      sheet({
        id: 'a',
        type: 'table',
        width: 20,
        height: 10,
        headerStyle: { paddingLeft: 3 },
        columns: [{ field: 'x' }],
      }),
      'paddingLeft',
    ],
    ['不允许的字段', sheet({ ...element, value: { field: 'a.constructor' } }), 'field'],
  ])('%s', (_name, spec, message) => expect(() => validateTemplate(spec)).toThrow(String(message)));
  it('变量深度与重复引用都有上限', () => {
    for (const repeat of [1, 2]) {
      const variables: any = { v0: 'a' };
      for (let i = 1; i <= (repeat === 1 ? 33 : 14); i++)
        variables['v' + i] = Array.from({ length: repeat }, () => ({ var: 'v' + (i - 1) }));
      expect(() => validateTemplate({ ...sheet(), variables })).toThrow('Template.VariableLimit');
    }
  });
});

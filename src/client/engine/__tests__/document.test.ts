import { describe, expect, it } from 'vitest';
import { dateParts, dateText, formatDateValue, exampleDateScript } from '../date-derive';
import { preparePreview } from '../template';
import { summaryValue } from '../table-pages';
import { cleanEdges, effectiveEdges, cellBorders, cellStyle, tableSection } from '../paper-style';
import { columnFieldPatch } from '../../designer/bindings-derive';
import { patchItem } from '../../designer/designer-derive';
import { choicePatch } from '../../designer/inspector-derive';

const t = (key: string) => key;
const template = (elements: any[]) => ({ boards: [{ width: 210, height: 297, items: elements }] });
const element = (options: any, type = 'text') => ({ id: 'element', options, type: options.textType || type });
const date = {
  dataType: 'datetime',
  field: 'date',
  format: 'yyyy/MM/dd',
  dateScript: '(value, p) => value.slice(0,4)+"-"+p.dayOfYear',
};
describe('日期值处理', () => {
  it('本机日历、ISO 跨年周及本地时间', async () => {
    expect(dateParts('2024-12-31')).toMatchObject({
      year: 2024,
      month: 12,
      day: 31,
      dayOfYear: 366,
      week: 1,
      weekYear: 2025,
    });
    const stamp = '2026-12-21T17:30:15Z';
    const local = new Date(stamp);
    expect(dateParts(stamp)).toMatchObject({ hour: local.getHours(), day: local.getDate() });
    expect(dateText('2026-12-22', 'yyyyMMdd HH:mm:ss')).toBe('20261222 00:00:00');
    expect(await formatDateValue('2021-01-01', { dateScript: exampleDateScript })).toBe('2053');
    expect(await formatDateValue('2026-01-01', { dateScript: 'return 0' })).toBe('0');
    expect(await formatDateValue('', date)).toBe('');
  });
  it('普通字段、码图拼接与表格列共用原始值，保留后续整表、单元格处理', async () => {
    const doc = template([
      element({ ...date, formatter: '(title,value)=>"D"+value' }),
      element({
        textType: 'qrcode',
        dataType: 'format',
        format: JSON.stringify([
          { type: 'string', value: 'QR-' },
          { type: 'field', ...date },
        ]),
      }),
      element(
        {
          field: 'lines',
          formatter: '(title,list)=>list.slice(1)',
          styler: '()=>({fontSize:11})',
          columns: [
            [
              {
                ...date,
                cellFormatter: '(value,row,index,display)=>display+" "+row.code+index',
                cellStyler:
                  '(value,row,index,display,target)=>{target.css("color","#aabbcc");return {fontSize:"20px",position:"fixed",backgroundColor:"url(x)"}}',
              },
              { field: 'qty', dataType: 'number', format: 2, tableSummary: 'sum' },
              { field: 'enabled', dataType: 'boolean', format: '是:否' },
            ],
          ],
        },
        'table',
      ),
    ]);
    const before = JSON.stringify(doc);
    const res = await preparePreview(
      doc,
      { date: '2024-12-31', lines: [{}, { date: '2024-12-31', qty: '1.005', enabled: false, code: 'ROW' }] },
      t,
      true,
    );
    expect(res.data).toEqual({
      preview_0_0: 'D2024-366',
      preview_0_1: 'QR-2024-366',
      preview_0_2: [{ c_0_0: '2024-366 ROW0', c_0_1: '1.01', c_0_2: '否' }],
    });
    const table = res.template.boards[0].items[2];
    expect(table.options.fontSize).toBe(11);
    expect(table.tableData.styles[0].c_0_0).toEqual({ color: '#aabbcc', fontSize: 15 });
    expect(table.tableData.rawRows[0].c_0_1).toBe('1.005');
    expect(JSON.stringify(res.template)).not.toMatch(/dateScript|cellFormatter|cellStyler/);
    expect(JSON.stringify(doc)).toBe(before);
  });
  it('脚本失败带所在列及行号，禁止异步和访问宿主环境', async () => {
    const bad = template([
      element(
        { field: 'lines', columns: [[{ ...date, title: '生产日期', dateScript: 'return window.Date.now()' }]] },
        'table',
      ),
    ]);
    await expect(preparePreview(bad, { lines: [{}, { date: '2023-01-01' }] })).rejects.toThrow(
      /Print.DetailRow 2.*生产日期.*Date.Advanced/,
    );
    await expect(formatDateValue('2020-01-02', { dateScript: 'async () => 0' })).rejects.toThrow('synchronously');
    await expect(formatDateValue('2020-01-02', { dateScript: '()=>({})' })).rejects.toThrow('Date.ResultRequired');
  });
});
describe('表格与边框', () => {
  it('大字号和单列样式的自动行距随文字增大，保留显式行距', () => {
    const o = { tableHeaderFontSize: 24, fontSize: 12 };
    expect(tableSection({}, false).lineHeight).toBe(9.75);
    expect(cellStyle(o, true, {}).lineHeight).toBe('26pt');
    expect(cellStyle(o, false, {}).lineHeight).toBe('13pt');
    expect(cellStyle(o, false, {}, { fontSize: 24 }).lineHeight).toBe('26pt');
    expect(cellStyle({ ...o, lineHeight: 18 }, false, {}, { fontSize: 24 }).lineHeight).toBe('18pt');
    expect(cellStyle(o, false, {}, { fontSize: 24, lineHeight: 30 }).lineHeight).toBe('30pt');
  });
  it('标题只跟随自动名称，已有人工标题和旧标题均保留', () => {
    const first = columnFieldPatch({ title: '' }, 'assocSku.code', '物料编码');
    expect(first.title).toBe('物料编码');
    expect(columnFieldPatch(first, 'assocSku.name', '物料名称').title).toBe('物料名称');
    expect(columnFieldPatch({ ...first, title: '料号' }, 'assocSku.name', '物料名称')).toEqual({
      field: 'assocSku.name',
    });
    expect(columnFieldPatch({ title: '单价' }, 'price')).toEqual({ field: 'price' });
    expect(columnFieldPatch({ title: '' }, 'a.b').title).toBe('b');
  });
  it('清空属性恢复继承，未写入的边线与显式无边线可区分', () => {
    const pen = { style: 'double', width: 2, color: '#0077cc' };
    const item = { id: 'cell', type: 'table', options: { borderEdges: { left: pen, vertical: null }, fontSize: 12 } };
    const edges = effectiveEdges(item.options, 'table');
    expect(cellBorders(edges, true, false, true, true, false)).toMatchObject({
      borderLeft: '2pt double #0077cc',
      borderRight: 'none',
    });
    expect(cleanEdges({ foo: pen, top: { ...pen, color: 'url(css)' } })).toBeUndefined();
    expect(tableSection(item.options, true).fontSize).toBe(12);
    expect(item.options).not.toHaveProperty('tableHeaderFontSize');
    expect(patchItem(item, { borderEdges: undefined })).toEqual({
      id: 'cell',
      type: 'table',
      options: { fontSize: 12 },
    });
    expect(
      patchItem({ id: 'date', type: 'text', options: date }, choicePatch('dataType', 'boolean', 'datetime')).options,
    ).toEqual({
      field: 'date',
      dataType: 'boolean',
    });
  });
  it.each([
    ['count', '4'],
    ['min', '0'],
    ['max', '0.2'],
    ['sum', '0.3'],
    ['avg', '0.1'],
  ])('%s 汇总保留 0，跳过空值，使用十进制', (mode, expected) => {
    const rows = ['0.1', 0, '', 0.2].map((qty) => ({ qty }));
    expect(summaryValue({ columnId: 'qty', tableSummary: mode }, rows, t)).toBe(expected);
  });
});

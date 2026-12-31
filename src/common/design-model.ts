import {
  isTable,
  validateTemplate,
  type PageSpec,
  type PrintElement,
  type TemplateV1,
  type Variables,
  type ValueAtom,
} from './template-protocol';

// 存储和传输只用 V1。编辑、字体测量和纸面布局在同一套 pt 坐标内计算，只有这里跨越单位边界。
export type Options = Record<string, any>;
export interface Item {
  id: string;
  type: string;
  options: Options;
  region?: 'header' | 'body' | 'footer';
  gap?: number;
}
export interface Board extends Options {
  width: number;
  height: number;
  items: Item[];
  variables?: Variables;
}
export type Design = { boards: Board[] };
const n = (value: number) => Number(value.toFixed(8));
export const points = (mm: number) => (mm == null ? undefined : n((mm * 72) / 25.4));
export const millimeters = (pt: number) => (pt == null ? undefined : n((pt * 25.4) / 72));
export const levels = ['M', 'L', 'H', 'Q'];
export const defaultQrQuietZone = 0;
const weight = (v: any) => (typeof v === 'string' && /^[1-9]00$/.test(v) ? Number(v) : v);
const omitEmpty = (v: any) => (v === '' || v == null ? undefined : v);
const styleNames = {
  weight: 'fontWeight',
  align: 'textAlign',
  verticalAlign: 'textContentVerticalAlign',
  wrap: 'textContentWrap',
  trimLeft: 'leftSpaceRemoved',
  indent: 'longTextIndent',
  edges: 'borderEdges',
};
const styleKeys = [
  'fontSize',
  'lineHeight',
  'fontFamily',
  'fontStyle',
  'color',
  'backgroundColor',
  'letterSpacing',
  'textDecoration',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'borderColor',
  'borderWidth',
  'borderStyle',
  'borderRadius',
  'borderTop',
  'borderBottom',
  'borderLeft',
  'borderRight',
  ...Object.keys(styleNames),
];
const headerKeys = [
  'fontFamily',
  'fontSize',
  'lineHeight',
  'fontWeight',
  'fontStyle',
  'color',
  'backgroundColor',
  'textAlign',
  'textContentVerticalAlign',
];
const dimensions = new Set([
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'borderWidth',
  'borderRadius',
  'indent',
]);
const headerOption = (key: string) =>
  ({
    textAlign: 'tableHeaderAlign',
    textContentVerticalAlign: 'tableHeaderVerticalAlign',
    backgroundColor: 'tableHeaderBackground',
  })[key] || 'tableHeader' + key[0].toUpperCase() + key.slice(1);
function styleFields(source: Options, encode = false, header = false) {
  const out: Options = {};
  const unit = encode ? millimeters : points;
  for (const key of styleKeys) {
    const local = styleNames[key] || key;
    const option = header ? headerOption(local) : local;
    const value = source?.[encode ? option : key];
    if (value == null || value === '' || (header && !headerKeys.includes(local))) continue;
    const name = encode ? key : option;
    if (key === 'edges')
      out[name] = Object.fromEntries(
        Object.entries(value).map(([side, pen]: [string, any]) => [
          side,
          pen === null ? null : { ...pen, width: unit(pen.width) },
        ]),
      );
    else if (dimensions.has(key)) out[name] = unit(value);
    else if (key === 'weight') out[name] = encode ? weight(value) : String(value);
    else out[name] = value;
  }
  return out;
}
export const pageStyle = (s: Options) => styleFields(s);
function conversion(v: Options) {
  const format = v.date ?? v.decimals ?? v.boolean?.join(':');
  const dataType =
    v.date != null || v.dateScript ? 'datetime' : v.decimals != null ? 'number' : v.boolean ? 'boolean' : undefined;
  return {
    ...(dataType && { dataType, format }),
    ...(v.boolean && { boolean: v.boolean }),
    ...(v.dateScript && { dateScript: v.dateScript }),
    ...(v.required != null && { required: v.required }),
    ...(v.start != null && { start: v.start }),
    ...(v.length != null && { length: v.length }),
    ...(v.padStart != null && { padStart: v.padStart }),
  };
}
// 直接输入的两段文字可包含冒号或空串。只有编辑框发生修改时才重新解析分隔符。
export function booleanLabels(o: Options): [string, string] {
  if (Array.isArray(o.boolean) && o.format === o.boolean.join(':')) return o.boolean as [string, string];
  const text = String(o.format ?? '');
  const separator = text.indexOf(':');
  if (separator < 0) return [text || 'true', 'false'];
  return [text.slice(0, separator), text.slice(separator + 1)];
}
function encodeConversion(o: Options) {
  const fmt = o.format;
  return {
    ...(o.dataType === 'datetime' && { date: fmt || 'yyyy-MM-dd', dateScript: omitEmpty(o.dateScript) }),
    ...(o.dataType === 'number' && fmt != null && fmt !== '' && { decimals: Number(fmt) }),
    ...(o.dataType === 'boolean' && { boolean: booleanLabels(o) }),
    required: o.required,
    start: o.start,
    length: o.length || undefined,
    padStart: o.padStart,
  };
}
export function editAtom(part: any): Options {
  if (typeof part === 'string') return { type: 'string', value: part };
  if (part.var) return { type: 'var', var: part.var };
  if (part.system) return { type: 'system', system: part.system, ...conversion(part) };
  return { type: 'field', field: part.field, ...conversion(part) };
}
export function storeAtom(part: Options): ValueAtom {
  if (part.type === 'string') return String(part.value ?? '');
  if (part.type === 'var') return { var: part.var };
  if (part.type === 'system') return { system: part.system, ...encodeConversion(part) };
  return { field: part.field, ...encodeConversion(part) };
}

const columnProps = {
  label: 'title',
  autoLabel: 'autoTitle',
  field: 'field',
  visible: 'checked',
  fixed: 'fixed',
  rowspan: 'rowspan',
  colspan: 'colspan',
  align: 'align',
  headerAlign: 'halign',
  verticalAlign: 'vAlign',
  sort: 'tableSort',
  showTitle: 'showCodeTitle',
  format: 'tableBarcodeMode',
  formatter: 'cellFormatter',
  styler: 'cellStyler',
};
function transfer(input: Options, map: Record<string, string>, reverse = false) {
  const result: Options = {};
  for (const [a, b] of Object.entries(map)) {
    const val = input[reverse ? b : a];
    if (val != null && val !== '') result[reverse ? a : b] = val;
  }
  return result;
}
export function editColumns(input: Options[]) {
  const rows = Array.isArray(input[0]) ? input : [input];
  return rows.map((row: Options[]) =>
    row.map((col) => {
      const summary = col.summary;
      return {
        ...transfer(col, columnProps),
        ...conversion(col),
        ...(col.width != null && { width: points(col.width) }),
        ...(col.type && { tableTextType: ['qr', 'dataMatrix'].includes(col.type) ? 'qrcode' : col.type }),
        ...(col.type === 'dataMatrix' && { tableQRCodeType: 'datamatrix' }),
        ...(col.height && { tableColumnHeight: points(col.height) }),
        ...(col.level && { tableQRCodeLevel: levels.indexOf(col.level) }),
        ...(col.case && { upperCase: col.case === 'upper' ? '1' : '2' }),
        ...(summary && {
          tableSummary: summary.type,
          tableSummaryText: summary.text,
          tableSummaryNumFormat: summary.decimals,
          tableSummaryTitle: summary.showTitle,
          tableSummaryAlign: summary.align,
          tableSummaryColspan: summary.colspan,
        }),
      };
    }),
  );
}
export function storeColumns(rows: Options[][]) {
  const result = rows.map((row) =>
    row.map((c) => ({
      ...transfer(c, columnProps, true),
      ...encodeConversion(c),
      width: millimeters(c.width),
      type:
        c.tableTextType === 'qrcode'
          ? c.tableQRCodeType === 'datamatrix'
            ? 'dataMatrix'
            : 'qr'
          : omitEmpty(c.tableTextType),
      height: millimeters(c.tableColumnHeight),
      level: levels[c.tableQRCodeLevel],
      case: c.upperCase ? (String(c.upperCase) === '1' ? 'upper' : 'lower') : undefined,
      summary: c.tableSummary
        ? {
            type: c.tableSummary,
            text: c.tableSummaryText,
            showTitle: c.tableSummaryTitle,
            align: c.tableSummaryAlign,
            colspan: c.tableSummaryColspan,
            decimals: omitEmpty(c.tableSummaryNumFormat) != null ? Number(c.tableSummaryNumFormat) : undefined,
          }
        : undefined,
    })),
  );
  return result.length === 1 ? result[0] : result;
}
const shapeTypes = ['rect', 'oval', 'line', 'hline', 'vline'];
const posProps = {
  rotate: 'transform',
  zIndex: 'zIndex',
  fixed: 'fixed',
  lockRatio: 'widthHeightSync',
  linkPosition: 'coordinateSync',
  axis: 'axis',
  breakBefore: 'pageBreak',
  showOn: 'showInPage',
  hideOn: 'unShowInPage',
};
const tableProps = {
  groupBy: 'groupFields',
  lanes: 'gridColumns',
  maxRows: 'maxRows',
  direction: 'gridColumnsDirection',
  fill: 'autoCompletion',
  mergeDuplicates: 'rowsColumnsMergeClean',
  continuousSequence: 'groupSequenceContinue',
  subtotal: 'pageSubtotal',
};
const codeProps = { format: 'barcodeMode', autoWidth: 'barAutoWidth', textMode: 'barTextMode', barColor: 'barColor' };
export function editElement(e: PrintElement, fallbackWidth: number): Item {
  let type: string = e.type;
  const { value } = e;
  const o: Options = {
    left: points(e.x ?? 0),
    top: points(e.y ?? 0),
    width: points(e.width ?? e.size ?? fallbackWidth),
    height: points(e.height ?? e.size ?? (isTable(type) ? 15 : 7)),
    ...transfer(e, posProps),
    ...styleFields(e.style),
    ...transfer(e, {
      title: 'title',
      formatter: 'formatter',
      styler: 'styler',
      sample: 'testData',
      required: 'required',
      fit: 'fit',
      quietZone: 'quietZone',
    }),
  };
  if (e.case) o.upperCase = e.case === 'upper' ? '1' : '2';
  if (type === 'line') {
    const horizontal = e.x2 !== (e.x ?? 0);
    type = horizontal ? 'hline' : 'vline';
    o.borderWidth = points(e.strokeWidth ?? 0.25);
    o.width = horizontal ? points(e.x2 - (e.x ?? 0)) : o.borderWidth;
    o.height = horizontal ? o.borderWidth : points(e.y2 - (e.y ?? 0));
    if (e.color) o.borderColor = e.color;
  } else if (isTable(type)) {
    if (e.rows) o.field = e.rows;
    Object.assign(o, transfer(e, tableProps), styleFields(e.headerStyle, false, true), {
      columns: editColumns(e.columns),
      tableBodyRowHeight: points(e.rowHeight),
      tableHeaderRowHeight: points(e.headerHeight),
      gridColumnsGutter: points(e.laneGap),
      tableHeaderRepeat:
        e.repeatHeader === false ? 'none' : e.repeatHeader === 'first' ? 'first' : e.repeatHeader ? 'page' : undefined,
      tableFooterRepeat: e.totals === false ? 'no' : undefined,
    });
    if (Array.isArray(e.sample)) o.testData = JSON.stringify(e.sample);
  } else if (!shapeTypes.includes(type)) {
    const isCode = ['barcode', 'qr', 'dataMatrix'].includes(type);
    if (type === 'qr' || type === 'dataMatrix') {
      type = 'qrcode';
      if (e.type === 'dataMatrix') o.qrcodeType = 'datamatrix';
      if (e.level) o.qrCodeLevel = levels.indexOf(e.level);
    }
    if (type === 'barcode') Object.assign(o, transfer(e, codeProps), { barWidth: points(e.moduleWidth) });
    if (e.showTitle != null) o.hideTitle = !e.showTitle;
    else if (isCode) {
      o.hideTitle = true;
      o.autoHideCodeTitle = true;
    }
    if (type === 'image' || type === 'html') {
      if (e.sample != null) o[type === 'image' ? 'src' : 'content'] = e.sample;
      delete o.testData;
    }
    if (typeof value === 'string') {
      if (type === 'image') o.src = value;
      else if (type === 'html') o.content = value;
      else if (isCode || type === 'longText') o.testData = value;
      else o.title = value;
    } else if (value && 'field' in value) {
      o.field = value.field;
      Object.assign(o, conversion(value));
    } else if (value != null) {
      o.dataType = 'format';
      o.format = (Array.isArray(value) ? value : [value]).map(editAtom);
      if (e.restoreField) o.field = e.restoreField;
    }
  }
  return {
    id: e.id,
    type,
    options: o,
    ...(e.region && { region: e.region }),
    ...(e.gap != null && { gap: points(e.gap) }),
  };
}

function asRows(data: any) {
  if (typeof data !== 'string') return data;
  try {
    const rows = JSON.parse(data);
    if (Array.isArray(rows)) return rows;
  } catch {
    /* 用户可以先保存尚未编辑完成的测试数据。 */
  }
  return data;
}
export function storeElement(item: Item): PrintElement {
  const { options: o } = item;
  const type = item.type === 'qrcode' ? (o.qrcodeType === 'datamatrix' ? 'dataMatrix' : 'qr') : item.type;
  const e: Options = {
    id: item.id,
    type,
    x: millimeters(o.left ?? 0),
    y: millimeters(o.top ?? 0),
    width: millimeters(o.width),
    height: millimeters(o.height),
    ...transfer(o, posProps, true),
    region: item.region,
    gap: millimeters(item.gap),
  };
  const style = styleFields(o, true);
  if (Object.keys(style).length) e.style = style;
  Object.assign(e, transfer(o, { formatter: 'formatter', styler: 'styler' }, true));
  if (shapeTypes.includes(type)) return e as PrintElement;
  Object.assign(e, transfer(o, { title: 'title', required: 'required' }, true));
  if (isTable(type)) {
    const header = styleFields(o, true, true);
    if (Object.keys(header).length) e.headerStyle = header;
    Object.assign(e, transfer(o, tableProps, true), {
      rows: omitEmpty(o.field),
      columns: storeColumns(o.columns || []),
      sample: asRows(omitEmpty(o.testData)),
      rowHeight: millimeters(o.tableBodyRowHeight),
      headerHeight: millimeters(o.tableHeaderRowHeight),
      laneGap: millimeters(o.gridColumnsGutter),
      repeatHeader:
        o.tableHeaderRepeat === 'first' ? 'first' : o.tableHeaderRepeat ? o.tableHeaderRepeat !== 'none' : undefined,
      totals: o.tableFooterRepeat === 'no' ? false : undefined,
    });
    return e as PrintElement;
  }
  const code = ['barcode', 'qr', 'dataMatrix'].includes(type);
  if (code) e.quietZone = o.quietZone;
  if (type === 'barcode') Object.assign(e, transfer(o, codeProps, true), { moduleWidth: millimeters(o.barWidth) });
  if (type === 'qr' || type === 'dataMatrix') {
    if (o.width === o.height) {
      e.size = e.width;
      delete e.width;
      delete e.height;
    }
    if (type === 'qr') e.level = levels[o.qrCodeLevel];
  }
  if (type === 'image') e.fit = omitEmpty(o.fit);
  if (['text', 'customText', 'longText', 'html'].includes(type) && o.upperCase)
    e.case = String(o.upperCase) === '1' ? 'upper' : 'lower';
  if (o.hideTitle != null && (!code || !o.hideTitle || !o.autoHideCodeTitle)) e.showTitle = !o.hideTitle;
  const parts =
    o.dataType === 'format' && o.format ? (typeof o.format === 'string' ? JSON.parse(o.format) : o.format) : [];
  const sample = type === 'image' ? o.src : type === 'html' ? o.content : o.testData;
  if (parts.length) {
    e.value =
      parts.length === 1 && ['var', 'system'].includes(parts[0].type) ? storeAtom(parts[0]) : parts.map(storeAtom);
    e.restoreField = omitEmpty(o.field);
    e.sample = omitEmpty(sample);
  } else if (o.field) {
    e.value = { field: o.field, ...encodeConversion(o) };
    delete e.value.required;
    e.sample = omitEmpty(sample);
  } else if (code || type === 'longText') e.value = o.testData ?? o.title ?? '';
  else if (type === 'image') e.value = o.src ?? '';
  else if (type === 'html') e.value = o.content ?? o.title ?? '';
  else {
    e.value = o.title ?? '';
    delete e.title;
    e.sample = omitEmpty(sample);
  }
  return e as PrintElement;
}

const pageKeys = { guides: 'pageGuides', paperSize: 'paperType', padTo: 'panelPaperRule', rotate: 'rotate' };
const limits = ['first', 'odd', 'even', 'last'];
function openPage(p: PageSpec, index: number, variables?: Variables): Board {
  const number = p.pageNumber || {};
  const board: Board = {
    index,
    name: p.name ?? String(index + 1),
    width: p.width,
    height: p.height,
    items: [],
    variables,
    ...transfer(p, pageKeys),
    leftOffset: points(p.offset?.x),
    topOffset: points(p.offset?.y),
    paperNumberDisabled: number.enabled == null ? undefined : !number.enabled,
    paperNumberContinue: number.continuous,
    paperNumberFormat: number.format,
    paperNumberTop: points(number.y),
    paperNumberLeft: points(number.x),
    paperHeader: points(p.headerEnd),
    paperFooter: points(p.footerStart),
    panelPageRule: p.paginate === false ? 'none' : undefined,
    orient: p.orientation,
    layout: p.layout,
    watermark: p.watermark,
    textStyle: p.textStyle,
    fontFamily: p.textStyle?.fontFamily,
  };
  for (const key of limits) board[key + 'PaperFooter'] = points(p.footerLimits?.[key]);
  if (p.elements) board.items = p.elements.map((e) => editElement(e, p.width));
  else {
    board.flow = true;
    board.margin = points(p.margin ?? 0);
    board.paperHeader = points((p.margin ?? 0) + (p.header?.height ?? 0));
    board.paperFooter = points(p.height - (p.margin ?? 0) - (p.footer?.height ?? 0));
    let cursor = board.paperHeader;
    for (const region of ['header', 'body', 'footer'] as const) {
      const items = region === 'body' ? p.body : p[region]?.elements;
      for (const e of items || []) {
        const item = editElement(e, p.width - 2 * (p.margin ?? 0));
        item.region = region;
        item.options.left += board.margin;
        if (region === 'body') {
          item.options.top = cursor + (item.gap ?? item.options.top);
          cursor = item.options.top + item.options.height;
        } else item.options.top += region === 'header' ? board.margin : board.paperFooter;
        board.items.push(item);
      }
    }
  }
  return board;
}

// 正文按设计位置自上而下。数组顺序仍然供图层、选择和撤销使用，不能对原数组排序。
export function flowOrder(items: Item[]) {
  return [
    ...items.filter((item) => item.region === 'header'),
    ...items.filter((item) => item.region === 'body').sort((a, b) => a.options.top - b.options.top),
    ...items.filter((item) => item.region === 'footer'),
  ];
}

// 正文可以自然延伸到多页。只在用户移动元素或分隔线时重新分区，避免重开时将续页正文误认成页脚。
export function placeFlow(board: Board, previous?: Board): Board {
  if (!board.flow) return board;
  const margin = board.margin ?? 0;
  const top = Math.max(margin, board.paperHeader ?? margin);
  const bottom = Math.min(points(board.height) - margin, board.paperFooter ?? points(board.height) - margin);
  const before = new Map(previous?.items?.map((item) => [item.id, item]));
  const marginChange = previous?.flow ? margin - (previous.margin ?? 0) : 0;
  const resized = previous?.flow && (previous.height !== board.height || marginChange !== 0);
  const movedGuide =
    previous?.flow &&
    !resized &&
    (previous.paperHeader !== board.paperHeader || previous.paperFooter !== board.paperFooter);
  const items = board.items.map((item) => {
    const old = before.get(item.id);
    const o = item.options;
    let y = o.top;
    let region = item.region;
    if (!region || (previous && (!old || old.options.top !== y)) || movedGuide) {
      region = y < top ? 'header' : y >= bottom ? 'footer' : 'body';
    } else if (resized) {
      if (region === 'header') y += marginChange;
      if (region === 'footer') y += bottom - previous.paperFooter;
      if (region === 'body') y += top - previous.paperHeader;
    }
    const full = previous?.flow && Math.abs(o.width - points(previous.width) + 2 * (previous.margin || 0)) < 0.00001;
    return {
      ...item,
      region,
      options: { ...o, top: y, left: o.left + marginChange, width: full ? points(board.width) - 2 * margin : o.width },
    };
  });
  let cursor = top;
  for (const item of flowOrder(items)) {
    if (item.region !== 'body') continue;
    item.gap = Math.max(0, item.options.top - cursor);
    item.options.top = cursor + item.gap;
    cursor = item.options.top + item.options.height;
  }
  return { ...board, margin, paperHeader: top, paperFooter: bottom, items };
}

function savePage(b: Board, index: number): PageSpec {
  b = placeFlow(b);
  const p: PageSpec = { width: Number(b.width), height: Number(b.height), ...transfer(b, pageKeys, true) };
  if (b.name != null && String(b.name) !== String(index + 1)) p.name = String(b.name);
  if (b.leftOffset || b.topOffset) p.offset = { x: millimeters(b.leftOffset ?? 0), y: millimeters(b.topOffset ?? 0) };
  const pageNumber = {
    enabled: b.paperNumberDisabled == null ? undefined : !b.paperNumberDisabled,
    continuous: b.paperNumberContinue,
    x: millimeters(b.paperNumberLeft),
    y: millimeters(b.paperNumberTop),
    format: omitEmpty(b.paperNumberFormat),
  };
  if (Object.values(pageNumber).some((v) => v != null)) p.pageNumber = pageNumber;
  if (b.textStyle || b.fontFamily) p.textStyle = { ...b.textStyle, fontFamily: b.fontFamily };
  if (b.watermark) p.watermark = b.watermark;
  if (b.orient) p.orientation = b.orient;
  if (b.panelPageRule === 'none') p.paginate = false;
  for (const key of limits)
    if (b[key + 'PaperFooter'] != null) (p.footerLimits ??= {})[key] = millimeters(b[key + 'PaperFooter']);
  if (!b.flow) {
    p.headerEnd = millimeters(b.paperHeader);
    p.footerStart = b.paperFooter == null ? undefined : Math.min(p.height, millimeters(b.paperFooter));
    p.layout = b.layout;
    p.elements = b.items.map(storeElement);
  } else {
    const margin = b.margin ?? 0;
    p.margin = millimeters(margin);
    p.header = { height: Math.max(0, millimeters(b.paperHeader - margin)), elements: [] };
    p.footer = { height: Math.max(0, n(p.height - millimeters(b.paperFooter + margin))), elements: [] };
    p.body = [];
    let cursor = b.paperHeader;
    for (const item of flowOrder(b.items)) {
      const e = storeElement(item);
      const o = item.options;
      const region = item.region;
      delete e.region;
      e.x = millimeters(o.left - margin);
      if (region === 'body') {
        e.gap = millimeters(Math.max(0, o.top - cursor));
        delete e.y;
        cursor = o.top + o.height;
        p.body.push(e);
      } else {
        e.y = millimeters(o.top - (region === 'footer' ? b.paperFooter : margin));
        p[region].elements.push(e);
      }
    }
  }
  return p;
}

export function openDesign(input: unknown): Design {
  const spec = validateTemplate(input);
  return { boards: spec.pages.map((p, i) => openPage(p, i, spec.variables)) };
}
export function saveDesign({ boards }: Design): TemplateV1 {
  const variables = boards[0]?.variables;
  const output = {
    schemaVersion: 1,
    ...(variables && Object.keys(variables).length && { variables }),
    pages: boards.map(savePage),
  };
  return JSON.parse(JSON.stringify(output));
}
export const singlePage = (page: Board) => saveDesign({ boards: [page] });

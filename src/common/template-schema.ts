// V1 的结构契约。定义同时供浏览器、服务端和可下载的 JSON Schema 使用，校验时不动态编译代码。
type Rule = {
  type?: string;
  properties?: Record<string, Rule>;
  propertyNames?: Rule;
  required?: string[];
  additionalProperties?: boolean | Rule;
  items?: Rule;
  oneOf?: Rule[];
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  $ref?: string;
};
const ref = (name: string): Rule => ({ $ref: '#/definitions/' + name });
const obj = (properties: Record<string, Rule>, required: string[] = []): Rule => ({
  type: 'object',
  properties,
  additionalProperties: false,
  ...(required.length ? { required } : {}),
});
const list = (items: Rule, minItems = 0, maxItems = 10000): Rule => ({ type: 'array', items, minItems, maxItems });
const either = (...oneOf: Rule[]): Rule => ({ oneOf });
const choices = (...values: (number | string | boolean)[]): Rule => ({ enum: values });
const number = (minimum = -100000, maximum = 100000): Rule => ({ type: 'number', minimum, maximum });
const integer = (minimum = 1, maximum = 65536): Rule => ({ type: 'integer', minimum, maximum });
const positive = number(0.000001);
const nonNegative = number(0);
const text: Rule = { type: 'string' };
const bool: Rule = { type: 'boolean' };
const identifier: Rule = { type: 'string', pattern: '^[a-zA-Z_][a-zA-Z0-9_-]{0,95}$' };
const field: Rule = {
  type: 'string',
  minLength: 1,
  maxLength: 512,
  pattern: '^(?!(?:.*\\.)?(?:constructor|prototype|__proto__)(?:\\.|$))[^.$\\s][^.\\s]*(?:\\.[^.$\\s][^.\\s]*)*$',
};
const color: Rule = { type: 'string', pattern: '^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]+|(?:rgba?|hsla?)\\([\\d.,%\\s]+\\))$' };
const font: Rule = { type: 'string', minLength: 1, maxLength: 512, pattern: '^[^;{}()<>\\\\\\n\\r]+$' };
const script: Rule = { type: 'string', maxLength: 65536 };
const align = choices('left', 'center', 'right', 'justify');
const vertical = choices('top', 'middle', 'bottom');
const lineStyle = choices('solid', 'dotted', 'dashed', 'double');
const level = choices('L', 'M', 'Q', 'H');
export const barcodeFormats = [
  'CODE128',
  'CODE128A',
  'CODE128B',
  'CODE128C',
  'CODE39',
  'CODE93',
  'CODE93FullASCII',
  'EAN13',
  'EAN8',
  'EAN5',
  'EAN2',
  'UPC',
  'UPCE',
  'ITF',
  'ITF14',
  'MSI',
  'MSI10',
  'MSI11',
  'MSI1010',
  'MSI1110',
  'pharmacode',
  'codabar',
] as const;
const barFormat = choices(...barcodeFormats, 'Codabar');
const conversion = {
  date: text,
  dateScript: script,
  decimals: integer(0, 12),
  boolean: list(text, 2, 2),
  start: integer(-65536),
  length: integer(),
  padStart: integer(),
  required: bool,
};
const system = choices('printPage', 'printUserName', 'systemPrintedBy', 'systemPrintedAt', 'pageNo', 'pageCount');
const edges: Record<string, Rule> = {};
for (const key of ['left', 'top', 'right', 'bottom', 'vertical', 'horizontal', 'header'])
  edges[key] = either(ref('pen'), { type: 'null' });
const typography = {
  fontFamily: font,
  fontSize: positive,
  lineHeight: positive,
  weight: choices('bold', 'normal', 'lighter', 'bolder', 100, 200, 300, 400, 500, 600, 700, 800, 900),
  fontStyle: choices('normal', 'italic', 'oblique'),
  textDecoration: choices('none', 'underline', 'line-through'),
  color,
  backgroundColor: color,
  align,
  verticalAlign: vertical,
  letterSpacing: number(),
  wrap: choices('wrap', 'nowrap', 'clip', 'ellipsis'),
  indent: number(),
  trimLeft: bool,
};
const base = {
  id: identifier,
  x: number(),
  y: number(),
  width: positive,
  height: positive,
  rotate: number(),
  zIndex: integer(-100000),
  style: ref('style'),
  fixed: bool,
  lockRatio: bool,
  linkPosition: bool,
  axis: choices('x', 'y'),
  breakBefore: bool,
  showOn: choices('all', 'none', 'first', 'last', 'odd', 'even'),
  hideOn: choices('first', 'last', 'odd', 'even'),
  region: choices('header', 'footer', 'body'),
  gap: nonNegative,
};
const hooks = { formatter: script, styler: script };
const content = {
  title: text,
  value: ref('value'),
  showTitle: bool,
  sample: either(text, number(-Number.MAX_VALUE, Number.MAX_VALUE), bool),
  required: bool,
  restoreField: field,
  ...hooks,
};
const table = {
  title: text,
  rows: field,
  required: bool,
  columns: either(list(ref('column'), 1, 512), list(list(ref('column'), 1, 512), 1, 64)),
  sample: either(text, list({ type: 'object' })),
  headerStyle: ref('headerStyle'),
  rowHeight: positive,
  headerHeight: positive,
  repeatHeader: choices(true, false, 'first'),
  subtotal: bool,
  totals: bool,
  fill: bool,
  maxRows: integer(),
  groupBy: list(field, 0, 128),
  lanes: integer(1, 64),
  laneGap: nonNegative,
  direction: choices('horizontal', 'vertical'),
  mergeDuplicates: bool,
  continuousSequence: bool,
  ...hooks,
};
const elementVariant = (kinds: string[], params: Record<string, Rule> = {}, required: string[] = []) =>
  obj({ ...base, type: choices(...kinds), ...params }, ['id', 'type', ...required]);
const paper = {
  width: positive,
  height: positive,
  name: text,
  offset: obj({ x: number(), y: number() }),
  paperSize: text,
  pageNumber: obj({ enabled: bool, continuous: bool, x: number(), y: number(), format: text }),
  textStyle: ref('style'),
  watermark: ref('watermark'),
  orientation: choices('portrait', 'landscape'),
  rotate: number(),
  padTo: choices('odd', 'even'),
  guides: bool,
  paginate: bool,
  footerLimits: obj({ first: nonNegative, odd: nonNegative, even: nonNegative, last: nonNegative }),
};
const defs: Record<string, Rule> = {
  pen: obj({ width: positive, style: lineStyle, color }, ['width', 'style', 'color']),
  style: obj({
    ...typography,
    edges: obj(edges),
    borderColor: color,
    borderWidth: nonNegative,
    borderStyle: choices('none', 'solid', 'dashed', 'dotted', 'double'),
    borderRadius: nonNegative,
    borderLeft: bool,
    borderTop: bool,
    borderRight: bool,
    borderBottom: bool,
    paddingLeft: nonNegative,
    paddingRight: nonNegative,
    paddingTop: nonNegative,
    paddingBottom: nonNegative,
  }),
  headerStyle: obj({
    fontFamily: font,
    fontSize: positive,
    lineHeight: positive,
    weight: typography.weight,
    fontStyle: typography.fontStyle,
    color,
    backgroundColor: color,
    align,
    verticalAlign: vertical,
  }),
  atom: either(
    text,
    obj({ field, ...conversion }, ['field']),
    obj({ system, ...conversion }, ['system']),
    obj({ var: identifier }, ['var']),
  ),
  value: either(ref('atom'), list(ref('atom'), 1, 1024)),
  column: obj({
    label: text,
    field,
    autoLabel: text,
    type: choices('text', 'sequence', 'image', 'qr', 'dataMatrix', 'barcode'),
    width: positive,
    height: positive,
    visible: bool,
    fixed: bool,
    rowspan: integer(1, 64),
    colspan: integer(1, 512),
    align,
    headerAlign: align,
    verticalAlign: vertical,
    sort: choices('asc', 'desc'),
    ...conversion,
    format: barFormat,
    level,
    showTitle: bool,
    formatter: script,
    styler: script,
    summary: obj(
      {
        type: choices('count', 'sum', 'avg', 'min', 'max', 'text'),
        text,
        align,
        decimals: integer(0, 6),
        showTitle: bool,
        colspan: integer(1, 512),
      },
      ['type'],
    ),
    case: choices('upper', 'lower'),
  }),
  element: either(
    elementVariant(['text', 'customText', 'longText', 'html'], { ...content, case: choices('upper', 'lower') }),
    elementVariant(['image'], {
      ...content,
      sample: text,
      fit: choices('contain', 'cover', 'fill', 'none', 'scale-down'),
    }),
    elementVariant(['qr'], { ...content, size: positive, level, quietZone: integer(0, 32) }),
    elementVariant(['dataMatrix'], { ...content, size: positive, quietZone: integer(0, 32) }),
    elementVariant(['barcode'], {
      ...content,
      format: barFormat,
      textMode: choices('svg', 'text'),
      autoWidth: bool,
      moduleWidth: nonNegative,
      barColor: color,
      quietZone: integer(0, 64),
    }),
    elementVariant(['line'], { ...hooks, x2: number(), y2: number(), strokeWidth: positive, color }, ['x2', 'y2']),
    elementVariant(['rect', 'oval', 'hline', 'vline'], hooks),
    elementVariant(['table', 'emptyTable'], table, ['columns']),
  ),
  watermark: obj({
    content: text,
    color,
    fontFamily: font,
    fontSize: positive,
    timestamp: bool,
    format: text,
    width: positive,
    height: positive,
    rotate: number(),
    zIndex: integer(-100000),
  }),
  band: obj({ height: nonNegative, elements: list(ref('element')) }, ['height', 'elements']),
  page: either(
    obj(
      {
        ...paper,
        elements: list(ref('element')),
        headerEnd: nonNegative,
        footerStart: nonNegative,
        layout: obj({ direction: choices('row', 'column'), rowGap: nonNegative, columnGap: nonNegative }, [
          'direction',
        ]),
      },
      ['width', 'height', 'elements'],
    ),
    obj({ ...paper, margin: nonNegative, header: ref('band'), body: list(ref('element')), footer: ref('band') }, [
      'width',
      'height',
      'body',
    ]),
  ),
};
export const templateSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: '打印模板 V1',
  ...obj(
    {
      schemaVersion: choices(1),
      variables: { type: 'object', additionalProperties: ref('value'), propertyNames: identifier },
      pages: list(ref('page'), 1, 512),
    },
    ['schemaVersion', 'pages'],
  ),
  definitions: defs,
};

export class TemplateError extends Error {
  constructor(
    public path: string,
    public reason = 'Template.Invalid',
  ) {
    super(path + ' · ' + reason);
  }
}
const own = (v: any, k: string) => Object.prototype.hasOwnProperty.call(v, k);
const patterns = new Map<string, RegExp>();
function patternTest(pattern: string, s: string) {
  if (!patterns.has(pattern)) patterns.set(pattern, new RegExp(pattern));
  return patterns.get(pattern).test(s);
}
function matchesType(type: string, value: any) {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return Number.isSafeInteger(value);
  if (type === 'number') return Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
}
// 这里的互斥分支均由类型或判别字段区分。按实际输入选取分支，避免大批量标签重复遍历。
function check(rule: Rule, v: any, at: string) {
  if (rule.$ref) return check(defs[rule.$ref.slice(14)], v, at);
  if (rule.oneOf) {
    const r = rule.oneOf.find((part) => {
      const candidate = part.$ref ? defs[part.$ref.slice(14)] : part;
      if (candidate.type && !matchesType(candidate.type, v)) return false;
      if (candidate.oneOf) return !Array.isArray(v);
      if (candidate.properties?.type?.enum) return candidate.properties.type.enum.includes(v.type);
      if (candidate.items?.type === 'array') return Array.isArray(v[0]);
      if (candidate.items?.$ref && Array.isArray(v[0])) return false;
      return !candidate.required || candidate.required.every((k) => own(v, k));
    });
    if (!r) throw new TemplateError(at);
    return check(r, v, at);
  }
  if (rule.enum && !rule.enum.includes(v)) throw new TemplateError(at);
  if (rule.type && !matchesType(rule.type, v)) throw new TemplateError(at);
  if (typeof v === 'number' && (v < rule.minimum || v > rule.maximum)) throw new TemplateError(at);
  if (
    typeof v === 'string' &&
    (v.length < rule.minLength || v.length > rule.maxLength || (rule.pattern && !patternTest(rule.pattern, v)))
  )
    throw new TemplateError(at);
  if (rule.items) {
    if (v.length < rule.minItems || v.length > rule.maxItems) throw new TemplateError(at);
    v.forEach((child: any, index: number) => check(rule.items, child, at + '[' + index + ']'));
  }
  if (rule.type === 'object') {
    for (const key of rule.required || []) if (!own(v, key)) throw new TemplateError(at + '.' + key);
    for (const key of Object.keys(v)) {
      if (rule.propertyNames) check(rule.propertyNames, key, at + '.' + key);
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new TemplateError(at);
      const prop = rule.properties && own(rule.properties, key) ? rule.properties[key] : rule.additionalProperties;
      if (prop === false) throw new TemplateError(at + '.' + key, 'Template.Unknown');
      if (prop && typeof prop === 'object') check(prop, v[key], at + '.' + key);
    }
  }
}
export function checkStructure(v: any) {
  if (v?.schemaVersion !== 1) throw new TemplateError('schemaVersion', 'Template.Version');
  check(templateSchema, v, '$');
}

export const checkExpression = (value: unknown) => check(defs.value, value, 'value');
export const checkColumns = (value: unknown) => check(table.columns, value, 'columns');

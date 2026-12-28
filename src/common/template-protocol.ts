import { columnPlan } from './column-grid';
import { checkStructure, TemplateError } from './template-schema';

export type ValueAtom =
  | string
  | { var: string }
  | ((
      | { field: string }
      | { system: 'printPage' | 'printUserName' | 'systemPrintedBy' | 'systemPrintedAt' | 'pageNo' | 'pageCount' }
    ) & {
      date?: string;
      dateScript?: string;
      decimals?: number;
      boolean?: [string, string];
      start?: number;
      length?: number;
      padStart?: number;
      required?: boolean;
    });
export type Value = ValueAtom | ValueAtom[];
export type Variables = Record<string, Value>;
export type PrintElement = {
  id: string;
  type:
    | 'text'
    | 'longText'
    | 'customText'
    | 'html'
    | 'image'
    | 'qr'
    | 'dataMatrix'
    | 'barcode'
    | 'line'
    | 'hline'
    | 'vline'
    | 'rect'
    | 'oval'
    | 'table'
    | 'emptyTable';
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  value?: Value;
  [key: string]: any;
};
export type PageSpec = {
  width: number;
  height: number;
  elements?: PrintElement[];
  body?: PrintElement[];
  header?: { height: number; elements: PrintElement[] };
  footer?: { height: number; elements: PrintElement[] };
  [key: string]: any;
};
export type TemplateV1 = { schemaVersion: 1; variables?: Variables; pages: PageSpec[] };
export const pageElements = (page: PageSpec) =>
  page.elements ?? [...(page.header?.elements || []), ...page.body, ...(page.footer?.elements || [])];
// 历史库存中可能同时存在旧版和损坏的手工导入。单条异常不能阻断同类型其他模板。
export function isV1(source: unknown): source is TemplateV1 {
  try {
    validateTemplate(source);
    return true;
  } catch (error) {
    if (error instanceof TemplateError) return false;
    throw error;
  }
}
export const isTable = (type: string) => type === 'table' || type === 'emptyTable';
export const isPageCounter = (name: string) => name === 'pageNo' || name === 'pageCount';

export function pageFormatError(format: unknown) {
  if (format == null || format === '') return;
  if (typeof format !== 'string') return 'Provide a page number format as text';
  const literal = format.replace('${paperNo}', '').replace('${paperCount}', '');
  if (/[${}\x60\\]/.test(literal) || /paperNo|paperCount/.test(literal)) return 'Page format variables';
}

// 检查依赖图时只做一次深度优先遍历，不展开重复引用。限制深度及总展开量，防止指数膨胀。
export function validateTemplate(input: unknown): TemplateV1 {
  checkStructure(input);
  const spec = input as TemplateV1;
  const vars = spec.variables || {};
  const visited = new Map<string, { size: number; count: number; counter: boolean; depth: number }>();
  const active = new Set<string>();
  function scan(value: Value | undefined, at: string, depth = 0) {
    let size = 0,
      count = 0,
      counter = false,
      levels = 0;
    if (depth > 32) throw new TemplateError(at, 'Template.VariableLimit');
    for (const part of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      if (typeof part === 'string') {
        size += part.length;
        count++;
        continue;
      }
      if ('var' in part) {
        const name = part.var;
        if (!Object.prototype.hasOwnProperty.call(vars, name) || active.has(name))
          throw new TemplateError(at + ' → ' + name, 'Template.Variable');
        if (!visited.has(name)) {
          active.add(name);
          visited.set(name, scan(vars[name], 'variables.' + name, depth + 1));
          active.delete(name);
        }
        const ref = visited.get(name);
        size += ref.size;
        count += ref.count;
        counter ||= ref.counter;
        levels = Math.max(levels, ref.depth + 1);
      } else {
        if (
          [part.date != null || part.dateScript != null, part.decimals != null, part.boolean != null].filter(Boolean)
            .length > 1
        )
          throw new TemplateError(at, 'Template.Conversion');
        if ('system' in part && isPageCounter(part.system)) {
          if (Object.keys(part).length > 1) throw new TemplateError(at, 'Template.Counter');
          counter = true;
        }
        size += part.padStart || 0;
        count++;
      }
    }
    if (levels > 32 || size > 8 * 1024 * 1024 || count > 8192) throw new TemplateError(at, 'Template.VariableLimit');
    return { size, count, counter, depth: levels };
  }
  for (const name of Object.keys(vars)) scan({ var: name }, 'variables.' + name);
  const seen = new Set<string>();
  for (const [p, page] of spec.pages.entries()) {
    const at = 'pages[' + p + ']';
    const issue = pageFormatError(page.pageNumber?.format);
    if (issue) throw new TemplateError(at + '.pageNumber.format', issue);
    const margin = page.margin ?? 0;
    const top = page.headerEnd ?? margin + (page.header?.height ?? 0);
    const end = page.footerStart ?? page.height - margin - (page.footer?.height ?? 0);
    if (
      margin * 2 >= page.width ||
      top >= end ||
      end > page.height ||
      Object.values<number>(page.footerLimits || {}).some((v) => v <= top || v > page.height)
    )
      throw new TemplateError(at, 'Template.Region');
    for (const el of pageElements(page)) {
      const where = at + '.' + el.id;
      if (seen.has(el.id)) throw new TemplateError(where, 'Template.Duplicate');
      seen.add(el.id);
      const flow = page.body?.includes(el);
      if (el.type === 'line') {
        const dx = el.x2 - (el.x ?? 0),
          dy = el.y2 - (el.y ?? 0);
        if (!dx === !dy || dx < 0 || dy < 0) throw new TemplateError(where, 'Template.Line');
      } else if (!flow && !(el.width && el.height) && !el.size) throw new TemplateError(where, 'Template.Geometry');
      if (el.size && (el.width != null || el.height != null)) throw new TemplateError(where, 'Template.Geometry');
      if (
        el.value !== undefined &&
        scan(el.value, where).counter &&
        (!['text', 'customText', 'html'].includes(el.type) || el.formatter || el.styler)
      )
        throw new TemplateError(where, 'Template.Counter');
      if (isTable(el.type)) {
        const rows = Array.isArray(el.columns[0]) ? el.columns : [el.columns];
        const { leaves } = columnPlan<Record<string, any>>(
          rows.map((row) => row.filter((c) => c.visible !== false)),
          where + '.columns',
        );
        if (((el.lanes || 1) - 1) * (el.laneGap ?? 0) >= (el.width ?? page.width - 2 * margin))
          throw new TemplateError(where + '.laneGap', 'Template.Columns');
        const columns = el.columns.flat();
        if (
          !columns.some((col: any) => col.visible !== false) ||
          columns.filter((col: any) => col.sort && col.visible !== false).length > 1
        )
          throw new TemplateError(where, 'Template.Columns');
        if (el.groupBy?.some((key: string) => !leaves.some((c) => c.type !== 'sequence' && c.field === key)))
          throw new TemplateError(where + '.groupBy', 'Template.Columns');
        for (const c of columns) {
          if (c.field) scan(c, where);
        }
      }
    }
  }
  return spec;
}

// 依赖只来自实际引用的变量和可见列。系统值由打印上下文注入，物理页码在分页完成后填充。
export function templateDependencies(input: unknown, extraFields: string[] = []) {
  const spec = validateTemplate(input);
  const fields = new Set<string>(),
    required = new Set<string>();
  const seen = new Set<string>();
  function add(key: string, mandatory = false) {
    if (!key) return;
    fields.add(key);
    if (mandatory) required.add(key);
  }
  function visit(v: Value, mandatory = false) {
    for (const item of Array.isArray(v) ? v : [v]) {
      if (typeof item === 'string') continue;
      if ('var' in item) {
        const key = item.var + '/' + mandatory;
        if (!seen.has(key)) {
          seen.add(key);
          visit(spec.variables[item.var], mandatory);
        }
      } else if ('field' in item) add(item.field, item.required ?? mandatory);
      else if (!isPageCounter(item.system)) add(item.system, item.required ?? mandatory);
    }
  }
  for (const page of spec.pages)
    for (const e of pageElements(page)) {
      if (isTable(e.type) && e.rows) {
        add(e.rows, e.required);
        for (const col of e.columns.flat())
          if (col.visible !== false && col.field && col.type !== 'sequence')
            add(e.rows + '.' + col.field, col.required);
      }
      if (e.value != null) visit(e.value, e.required);
    }
  for (const key of extraFields) add(key);
  return { templateFields: [...fields], requiredFields: [...required] };
}

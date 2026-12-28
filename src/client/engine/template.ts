import Decimal from 'decimal.js';
import type { TableDefinition } from './table-pages';
import type { MatrixGraphic } from './matrix-derive';
import { cleanEdges, defaultElementFont, isColor, safeFont } from './paper-style';
import { formatDateValue } from './date-derive';
import { sortDetailRows } from './detail-sort-derive';
import { readFormatParts } from '../../common/resolve';
import { type Board, booleanLabels, editAtom, openDesign, pageStyle, saveDesign } from '../../common/design-model';
import { isPageCounter, templateDependencies, validateTemplate } from '../../common/template-protocol';
import { TemplateError } from '../../common/template-schema';
import { pageFormatError, panelOffset } from './page-derive';
import { boundTextTitle } from './text-derive';

const elementTypes = new Set([
  'text',
  'longText',
  'image',
  'html',
  'table',
  'barcode',
  'qrcode',
  'hline',
  'vline',
  'rect',
  'oval',
]);
const codeTypes = new Set(['barcode', 'qrcode']);
const tableCellTypes = new Set(['text', 'barcode', 'qrcode', 'image', 'sequence']);
const tableSummaryTypes = new Set(['count', 'sum', 'avg', 'min', 'max', 'text']);
const typeAliases = { customText: 'text', emptyTable: 'table' };
const textAlignment = ['left', 'center', 'right', 'justify'];
const verticalAlignment = ['top', 'middle', 'bottom'];
const fontWeights = [
  'normal',
  'bold',
  'bolder',
  'lighter',
  '100',
  '200',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
];
const tableBorders = ['border', 'noBorder'];
const tableRowBorders = [
  ...tableBorders,
  'leftBorder',
  'rightBorder',
  'leftRightBorder',
  'topBorder',
  'bottomBorder',
  'topBottomBorder',
];
type Translate = (key: string) => string;
export type CanvasSample = { value?: string; src?: string; table?: TableDefinition; rows?: Record<string, string>[] };
function engine(t: Translate, business = false, designOnly = false) {
  const scriptStyleProperties = new Set([
    'color',
    'backgroundColor',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'letterSpacing',
    'lineHeight',
    'textAlign',
    'textDecoration',
    'borderWidth',
    'borderStyle',
    'borderColor',
    'borderRadius',
  ]);
  const styleLengths = new Set(['fontSize', 'letterSpacing', 'lineHeight', 'borderWidth', 'borderRadius']);

  const numericOptions = [
    'left',
    'top',
    'width',
    'height',
    'fontSize',
    'lineHeight',
    'letterSpacing',
    'borderWidth',
    'borderRadius',
    'zIndex',
    'transform',
    'qrCodeLevel',
    'barWidth',
    'paddingLeft',
    'paddingRight',
    'paddingTop',
    'paddingBottom',
    'longTextIndent',
    'tableHeaderRowHeight',
    'tableHeaderFontSize',
    'tableHeaderLineHeight',
    'tableBodyRowHeight',
    'gridColumnsGutter',
    'quietZone',
    'lHeight',
  ];
  const booleanOptions = [
    'hideTitle',
    'barAutoWidth',
    'pageBreak',
    'fixed',
    'borderTop',
    'borderBottom',
    'borderLeft',
    'borderRight',
    'leftSpaceRemoved',
    'autoCompletion',
    'rowsColumnsMergeClean',
    'groupSequenceContinue',
  ];
  const choices = {
    textAlign: textAlignment,
    textContentVerticalAlign: verticalAlignment,
    textContentWrap: ['nowrap', 'clip', 'ellipsis'],
    fontWeight: fontWeights,
    fontStyle: ['normal', 'italic', 'oblique'],
    textDecoration: ['none', 'underline', 'line-through'],
    borderStyle: ['none', 'solid', 'dashed', 'dotted', 'double'],
    barTextMode: ['svg', 'text'],
    fit: ['contain', 'cover', 'fill', 'none', 'scale-down'],
    showInPage: ['none', 'all', 'first', 'last', 'odd', 'even'],
    unShowInPage: ['first', 'last', 'odd', 'even'],
    tableBorder: tableBorders,
    tableHeaderBorder: tableRowBorders,
    tableHeaderCellBorder: tableBorders,
    tableBodyRowBorder: tableRowBorders,
    tableBodyCellBorder: tableBorders,
    tableFooterBorder: tableRowBorders,
    tableFooterCellBorder: tableBorders,
    tableHeaderRepeat: ['page', 'first', 'none'],
    tableFooterRepeat: ['no', 'page', 'last'],
    tableHeaderFontWeight: fontWeights,
    tableHeaderFontStyle: ['normal', 'italic', 'oblique'],
    tableHeaderAlign: textAlignment,
    tableHeaderVerticalAlign: verticalAlignment,
    gridColumnsDirection: ['horizontal', 'vertical'],
    upperCase: ['1', '2'],
  };

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function parseJSON(text, label) {
    try {
      return JSON.parse(text.trim());
    } catch {
      throw new Error(`${label} ${t('Invalid JSON Check quotation marks, commas and brackets')}`);
    }
  }

  function optionalNumber(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  }

  function positiveInteger(value) {
    const number = optionalNumber(value);
    return Number.isSafeInteger(number) && number > 0 ? number : undefined;
  }

  const elementField = (element: any) => element.options.field;
  function parseTemplate(input: string) {
    const source = parseJSON(input, t('Template'));
    try {
      return { template: openDesign(source), source };
    } catch (error) {
      if (error instanceof TemplateError) throw new Error(error.path + ' · ' + t(error.reason));
      throw error;
    }
  }

  function serializeTemplate(source: unknown) {
    return JSON.stringify(validateTemplate(source));
  }

  function parsePrintRows(input) {
    const data = parseJSON(input, t('Sample data'));
    const rows = Array.isArray(data) ? data : [data];
    if (!rows.every(isRecord)) throw new Error(t('Enter an object or an array of objects'));
    return rows;
  }

  function parsePrintData(input) {
    const [first] = parsePrintRows(input);
    if (!first) throw new Error(t('No sample record to preview'));
    return first;
  }

  function formatParts(options) {
    try {
      return readFormatParts(options);
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new Error(`${t('Field expression')} ${t('Invalid JSON Check quotation marks, commas and brackets')}`);
      throw new Error(t('Use field or string entries in field expressions'));
    }
  }

  function describeTemplate(template) {
    const spec = template.boards ? saveDesign(template) : template;
    const { width, height } = spec.pages[0];
    const { templateFields: fields } = templateDependencies(spec);
    return {
      width,
      height,
      elementCount: openDesign(spec).boards.reduce((total, p) => total + p.items.length, 0),
      fields,
    };
  }

  function readField(data, field) {
    if (typeof field !== 'string' || !field) return undefined;
    if (Object.prototype.hasOwnProperty.call(data, field)) return data[field];
    return field
      .split('.')
      .reduce(
        (node, key) =>
          node != null && typeof node === 'object' && Object.prototype.hasOwnProperty.call(node, key)
            ? node[key]
            : undefined,
        data,
      );
  }

  function textValue(value) {
    if (value == null) return '';
    if (!['string', 'number', 'boolean'].includes(typeof value))
      throw new Error(t('Field values must be text, numbers or booleans'));
    return String(value);
  }

  async function formatValue(value, spec) {
    if (spec.dataType === 'datetime')
      return formatDateValue(value, designOnly ? { ...spec, dateScript: undefined } : spec, t);
    if (spec.dataType === 'number' && value !== '' && value != null && spec.format != null && spec.format !== '') {
      const precision = Number(spec.format);
      if (!Number.isInteger(precision) || precision < 0 || precision > 12 || !Number.isFinite(Number(value)))
        throw new Error(t('Column.InvalidNumber'));
      return new Decimal(String(value).trim()).toFixed(precision);
    }
    if (spec.dataType === 'boolean') {
      const [on, off] = booleanLabels(spec);
      return [true, 1, 'true', '1'].includes(value) ? on : off;
    }
    return textValue(value);
  }

  function sliceText(value: string, part: any) {
    const start = part.start ?? 0,
      length = part.length ?? 0;
    if (![start, length, part.padStart ?? 0].every((n) => Number.isSafeInteger(n) && Math.abs(n) <= 65536))
      throw new Error(t('截取长度或起始位置无效'));
    if (!start && !length && !part.padStart) return value;
    const chars = Array.from(value);
    const tail = chars.slice(start);
    const piece = (length > 0 ? tail.slice(0, length) : tail).join('');
    return part.padStart ? '0'.repeat(Math.max(0, part.padStart - Array.from(piece).length)) + piece : piece;
  }

  // 变量按记录和画板缓存。页码仅保留计数标记，排完全部纸页后写入独立文本节点。
  function expressionReader(inputData, variables, samples) {
    type Segment = string | { system: string };
    const memo = new Map<string, Segment[]>();
    const active = new Set<string>();
    async function evaluate(parts: any[]): Promise<Segment[]> {
      const values: Segment[] = [];
      let size = 0;
      for (const part of parts) {
        if (part.type === 'var') {
          const name = part.var;
          if (active.has(name) || !Object.prototype.hasOwnProperty.call(variables ?? {}, name))
            throw new Error(t('Template.Variable'));
          if (!memo.has(name)) {
            active.add(name);
            const raw = variables[name];
            memo.set(name, await evaluate((Array.isArray(raw) ? raw : [raw]).map(editAtom)));
            active.delete(name);
          }
          for (const segment of memo.get(name)) {
            values.push(segment);
            size += typeof segment === 'string' ? segment.length : 1;
          }
        } else if (part.type === 'system' && isPageCounter(part.system)) {
          values.push({ system: part.system });
        } else {
          const input = readField(samples ?? inputData, part.type === 'system' ? part.system : part.field);
          const value =
            part.type === 'string' ? textValue(part.value) : sliceText(await formatValue(input ?? '', part), part);
          values.push(value);
          size += value.length;
        }
        if (size > 8 * 1024 * 1024 || values.length > 8192) throw new Error(t('Template.VariableLimit'));
      }
      return values;
    }
    return evaluate;
  }

  function safeElementOptions(original) {
    const options: Record<string, any> = {};
    for (const name of numericOptions) {
      const value = optionalNumber(original[name]);
      if (value !== undefined) options[name] = value;
    }
    for (const name of booleanOptions) {
      if (typeof original[name] === 'boolean') options[name] = original[name];
    }
    for (const [name, allowed] of Object.entries(choices)) {
      if (original[name] != null && allowed.includes(String(original[name]))) options[name] = String(original[name]);
    }
    for (const name of [
      'color',
      'backgroundColor',
      'borderColor',
      'barColor',
      'tableHeaderBackground',
      'tableHeaderColor',
    ]) {
      if (isColor(original[name])) options[name] = original[name];
    }
    for (const key of ['fontFamily', 'tableHeaderFontFamily'])
      if (safeFont(original[key])) options[key] = original[key];
    if (original.borderEdges) options.borderEdges = cleanEdges(original.borderEdges);
    if (typeof original.barcodeMode === 'string' && /^[A-Z0-9_]+$/i.test(original.barcodeMode)) {
      options.barcodeMode = original.barcodeMode;
    }
    for (const name of ['maxRows', 'gridColumns']) {
      const value = positiveInteger(original[name]);
      if (value !== undefined) options[name] = value;
    }
    return { left: 0, top: 0, ...options } as Record<string, any>;
  }

  function isRasterImageSource(value) {
    return typeof value === 'string' && /^data:image\/(?:png|jpeg|gif|webp|bmp);base64,[\da-z+/]+={0,2}$/i.test(value);
  }

  function imageSource(value) {
    if (value == null || value === '') return '';
    if (!isRasterImageSource(value)) throw new Error(t('Embed a PNG, JPEG, GIF, WebP or BMP image'));
    return value;
  }

  const hookSource = (element: any, key: string) => element.options[key];

  async function executeHook(source, name, parameters, args) {
    if (designOnly || source == null || (typeof source === 'string' && !source.trim())) return null;
    if (typeof source !== 'string') throw new Error(`${name} ${t('Expected source code as text')}`);
    try {
      const { runLabelFunction } = await import('./label-functions');
      return await runLabelFunction(source, parameters, args, t);
    } catch (error) {
      throw new Error(`${name} · ${error?.message || String(error)}`);
    }
  }

  function applyScriptStyle(options, source) {
    if (!isRecord(source)) return;
    const candidates = {};
    for (const [name, value] of Object.entries(source)) {
      const key = name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      if (!scriptStyleProperties.has(key)) continue;
      const length = styleLengths.has(key) && typeof value === 'string' && /^(-?\d+(?:\.\d+)?)\s*(px|pt)$/.exec(value);
      candidates[key] = length ? Number(length[1]) * (length[2] === 'px' ? 0.75 : 1) : value;
    }
    const { left: _left, top: _top, ...styles } = safeElementOptions(candidates);
    Object.assign(options, styles);
  }

  async function evaluateElementHooks(element, type, title, value, inputData, options) {
    const rawOptions = element.options;

    const metadataOnly = type === 'image' || type === 'html';
    const formatter = await executeHook(
      hookSource(element, 'formatter'),
      t('Formatter'),
      metadataOnly ? ['value', 'options', 'templateData'] : ['title', 'value', 'options', 'templateData', 'target'],
      metadataOnly ? [value, rawOptions, inputData] : [title, value, rawOptions, inputData, null],
    );
    applyScriptStyle(options, formatter?.css);

    const styler = await executeHook(
      hookSource(element, 'styler'),
      t('Style function'),
      ['value', 'options', 'target', 'templateData'],
      [value, rawOptions, null, inputData],
    );
    applyScriptStyle(options, styler?.css);
    applyScriptStyle(options, styler?.value);
    return formatter ? formatter.value : value;
  }

  function tableRows(element, data) {
    const { testData } = element.options;
    const field = elementField(element);
    const rows = readField(data, field);
    // 实际业务的关联明细为空时不可输出模板自带的演示行，设计器仍可使用示例试排。
    if (business && field) return rows ?? [];
    return (
      rows ??
      (typeof testData === 'string' && testData.trim() ? parseJSON(testData, t('Table sample')) : testData || [])
    );
  }

  async function prepareTable(element, options, rows, renderedData, key) {
    const original = element.options;
    const columnRows = original.columns;
    if (
      !Array.isArray(columnRows) ||
      !columnRows.length ||
      columnRows.some((row) => !Array.isArray(row) || row.some((column) => !isRecord(column)))
    ) {
      throw new Error(t('Provide table column objects in a two-dimensional array'));
    }

    const fieldBindings = [];
    const summaryTexts: Record<string, string> = {};
    const columns = columnRows.map((row, rowIndex) =>
      row.map((column, index) => {
        const columnId = `c_${rowIndex}_${index}`;
        const cellType = tableCellTypes.has(column.tableTextType) ? column.tableTextType : 'text';
        const matrix = cellType === 'qrcode' && column.tableQRCodeType === 'datamatrix';
        const summaryPlaces = optionalNumber(column.tableSummaryNumFormat);
        const upperCaseMode = optionalNumber(column.upperCase);
        const columnWidth = optionalNumber(column.width);
        const showCodeTitle = column.showCodeTitle === true;
        if (column.tableSummary === 'text') summaryTexts[columnId] = textValue(column.tableSummaryText);
        if (column.checked !== false && column.checked !== 0)
          fieldBindings.push({ columnId, column, field: column.field, cellType, showCodeTitle });
        return {
          title: textValue(column.title),
          field: cellType === 'sequence' || (typeof column.field === 'string' && column.field) ? columnId : undefined,
          columnId,
          width: columnWidth > 0 ? columnWidth : 100,
          rowspan: positiveInteger(column.rowspan),
          colspan: positiveInteger(column.colspan),
          checked: column.checked !== false && column.checked !== 0,
          fixed: column.fixed === true,
          align: textAlignment.includes(column.align) ? column.align : undefined,
          halign: textAlignment.includes(column.halign) ? column.halign : undefined,
          vAlign: verticalAlignment.includes(column.vAlign) ? column.vAlign : undefined,
          tableTextType: cellType,
          tableQRCodeType: matrix ? 'datamatrix' : 'qrcode',
          tableColumnHeight: optionalNumber(column.tableColumnHeight),
          tableBarcodeMode:
            typeof column.tableBarcodeMode === 'string' && /^[a-z0-9_]+$/i.test(column.tableBarcodeMode)
              ? column.tableBarcodeMode
              : undefined,
          tableQRCodeLevel: [0, 1, 2, 3].includes(Number(column.tableQRCodeLevel))
            ? Number(column.tableQRCodeLevel)
            : undefined,
          showCodeTitle,
          tableSummary: tableSummaryTypes.has(column.tableSummary) ? column.tableSummary : undefined,
          tableSummaryText: textValue(column.tableSummaryText),
          tableSummaryTitle: column.tableSummaryTitle !== false,
          tableSummaryAlign: textAlignment.includes(column.tableSummaryAlign) ? column.tableSummaryAlign : undefined,
          tableSummaryColspan: positiveInteger(column.tableSummaryColspan),
          tableSummaryNumFormat:
            Number.isInteger(summaryPlaces) && summaryPlaces >= 0 && summaryPlaces <= 6
              ? String(summaryPlaces)
              : undefined,
          upperCase:
            Number.isInteger(upperCaseMode) && upperCaseMode >= 0 && upperCaseMode <= 7
              ? String(upperCaseMode)
              : undefined,
        };
      }),
    );

    if (!Array.isArray(rows) || !rows.every(isRecord)) throw new Error(t('Table data must be an array of objects'));
    const rawRows = [];
    const styles = [];
    const matrices: Record<string, MatrixGraphic>[] = [];
    renderedData[key] = [];
    let lastYield = performance.now();
    // 先执行整表函数，再按列原始值排序，序号、单元格函数、分页和小计共用打印顺序。
    const orderedRows = sortDetailRows(rows, columnRows, readField);
    // 分组键使用单元格最终显示值。先生成数据列，分组完成后按打印位置计算序号，函数只执行一次。
    const groupFields = (original.groupFields || [])
      .map((field: string) => fieldBindings.find((b) => b.field === field && b.cellType !== 'sequence')?.columnId)
      .filter(Boolean);
    const groups = new Map<string, number[]>();
    const sequences = fieldBindings.filter((b) => b.cellType === 'sequence');
    const values = fieldBindings.filter((b) => b.cellType !== 'sequence');
    async function computeCell(index: number, { column, columnId, field, cellType }, sequence?: number) {
      const row = orderedRows[index];
      const cells = renderedData[key][index],
        originals = rawRows[index],
        cellStyles = styles[index];
      try {
        const raw = cellType === 'sequence' ? sequence : readField(row, field);
        if (tableSummaryTypes.has(column.tableSummary)) {
          if (
            ['sum', 'avg', 'min', 'max'].includes(column.tableSummary) &&
            raw != null &&
            String(raw).trim() !== '' &&
            (!['string', 'number'].includes(typeof raw) || !Number.isFinite(Number(raw)))
          )
            throw new Error(t('Column.InvalidNumber'));
          originals[columnId] = raw;
        }
        let display =
          column.dataType && cellType !== 'sequence' && cellType !== 'image' ? await formatValue(raw, column) : raw;
        if (
          cellType !== 'sequence' &&
          cellType !== 'image' &&
          (column.start != null || column.length || column.padStart)
        )
          display = sliceText(textValue(display), column);
        if (column.cellFormatter || column.cellStyler) {
          const names = ['value', 'row', 'index', 'display', 'target'];
          const style = {};
          const formatter = await executeHook(column.cellFormatter, t('Column.Formatter'), names, [
            raw,
            row,
            index,
            display,
            null,
          ]);
          if (formatter) {
            display = formatter.value;
            applyScriptStyle(style, formatter.css);
          }
          const styler = await executeHook(column.cellStyler, t('Column.Styler'), names, [
            raw,
            row,
            index,
            display,
            null,
          ]);
          applyScriptStyle(style, styler?.css);
          applyScriptStyle(style, styler?.value);
          if (Object.keys(style).length) cellStyles[columnId] = style;
        }
        const value = changeCase(textValue(display), column.upperCase);
        if (cellType === 'image') cells[columnId] = imageSource(value);
        else if (cellType === 'qrcode' && column.tableQRCodeType === 'datamatrix') {
          const { encodeMatrix } = await import('./matrix-derive');
          (matrices[index] ??= {})[columnId] = encodeMatrix(value, t);
          cells[columnId] = value;
        } else if (codeTypes.has(cellType)) {
          if (!value.trim()) throw new Error(t('Print.MissingCode'));
          cells[columnId] = value;
        } else cells[columnId] = value;
      } catch (error) {
        throw new Error(
          `${t('Print.DetailRow')} ${index + 1} · ${column.title || field || columnId} · ${error.message}`,
        );
      }
    }
    for (let index = 0; index < orderedRows.length; index++) {
      if (index > 0 && performance.now() - lastYield >= 16) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
      const cells = {};
      renderedData[key].push(cells);
      rawRows.push({});
      styles.push({});
      for (const binding of values) await computeCell(index, binding);
      const id = JSON.stringify(groupFields.map((k: string) => cells[k]));
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(index);
    }
    const order: number[] = [];
    for (const rows of groups.values()) {
      for (const [n, index] of rows.entries()) {
        const sequence = original.groupSequenceContinue ? order.length + 1 : n + 1;
        order.push(index);
        for (const binding of sequences) await computeCell(index, binding, sequence);
      }
    }
    return {
      type: 'table',
      columns,
      groupFields,
      tableData: {
        order,
        rawRows,
        styles,
        matrices,
        summaryTexts,
        subtotal: original.pageSubtotal ?? original.tableFooterRepeat === 'page',
      },
      options: { ...options, field: key },
    };
  }

  // 空样例下，拼接片段可以引用同画板上单字段的测试值。不要从已被拼接接管的旧绑定取值。
  function panelSamples(elements) {
    const values = Object.create(null);
    for (const element of elements) {
      const o = element.options;
      const field = elementField(element);
      if (!field || o.testData == null || o.testData === '' || o.dataType === 'format') continue;
      const type = element.type;
      if (!['text', 'customText', 'longText'].includes(type)) continue;
      if (!Object.prototype.hasOwnProperty.call(values, field)) values[field] = o.testData;
      // 同一个字段有不同测试值时不猜测，留给用户填写样例数据。
      else if (values[field] !== o.testData) values[field] = undefined;
    }
    return values;
  }

  function changeCase(s: string, mode: any) {
    return String(mode) === '1' ? s.toUpperCase() : String(mode) === '2' ? s.toLowerCase() : s;
  }

  async function prepareElement(element, inputData, renderedData, key, samples, evaluate) {
    const original = element.options;
    const rawType = element.type;
    const type = Object.prototype.hasOwnProperty.call(typeAliases, rawType) ? typeAliases[rawType] : rawType;
    if (!elementTypes.has(type)) throw new Error(t('Unsupported element type') + ' ' + String(type));
    const options = safeElementOptions(original);
    const field = elementField(element);
    const title = textValue(original.title);
    if (type === 'table') {
      const rows = await evaluateElementHooks(element, type, title, tableRows(element, inputData), inputData, options);
      return prepareTable(
        element,
        options,
        designOnly && Array.isArray(rows) ? rows.slice(0, Math.min(original.gridColumns || 1, 64)) : rows,
        renderedData,
        key,
      );
    }
    const parts = formatParts(original);
    let segments;
    async function valueForField(fallback, sample?: unknown) {
      if (parts.length) {
        const result = await evaluate(parts);
        if (result.some((v) => typeof v !== 'string')) segments = result;
        return result.map((v) => (typeof v === 'string' ? v : '1')).join('');
      }
      if (!field) return fallback ?? '';
      const value = (samples ? sample : readField(inputData, field)) ?? '';
      const display = !original.dataType || original.dataType === 'format' ? value : await formatValue(value, original);
      return original.start != null || original.length || original.padStart
        ? sliceText(textValue(display), original)
        : display;
    }
    if (type === 'image') {
      const value = await valueForField(original.src, original.src);
      options.src = imageSource(await evaluateElementHooks(element, type, title, value, inputData, options));
      return { type, options };
    }
    const code = codeTypes.has(type);
    if (!['text', 'longText', 'html'].includes(type) && !code) {
      if (original.styler || original.formatter)
        await evaluateElementHooks(element, type, title, '', inputData, options);
      return { type, options };
    }
    const fallback =
      type === 'html'
        ? (original.content ?? title)
        : code || type === 'longText'
          ? (original.testData ?? title)
          : title;
    const input = await valueForField(fallback, type === 'html' ? original.content : original.testData);
    const value = changeCase(
      textValue(await evaluateElementHooks(element, type, title, input, inputData, options)),
      original.upperCase,
    );
    if (segments) segments = segments.map((s) => (typeof s === 'string' ? changeCase(s, original.upperCase) : s));
    const bound = field || parts.length || code;
    const showTitle = bound && !options.hideTitle && type !== 'html' && !code;
    options.title = showTitle ? boundTextTitle(title) : title;
    if (bound) {
      options.field = key;
      renderedData[key] = value;
    } else options.title = value;
    const prefix = showTitle && options.title ? options.title + '：' : '';
    if (code) {
      if (!designOnly && type === 'qrcode' && original.qrcodeType === 'datamatrix') {
        const { encodeMatrix } = await import('./matrix-derive');
        options.qrcodeType = 'datamatrix';
        return { type, options, value, matrix: encodeMatrix(value, t, original.quietZone) };
      }
    }
    return { type, options, value: prefix + value, segments: segments && [prefix, ...segments] };
  }

  function safePaperNumberFormat(value) {
    if (value == null || value === '') return undefined;
    const issue = pageFormatError(value);
    if (issue) throw new Error(t(issue));
    return value;
  }

  async function preparePreview(design, data) {
    const printData: Record<string, any> = {};
    const boards = [];
    for (const [panelIndex, panel] of design.boards.entries()) {
      const items = [];
      const samples = !business && !Object.keys(data).length ? panelSamples(panel.items) : undefined;
      const evaluate = expressionReader(data, panel.variables, samples);
      const defaults = pageStyle(panel.textStyle);
      for (const [index, element] of panel.items.entries()) {
        try {
          const item = { ...element, options: { ...defaults, ...element.options } };
          const prepared = await prepareElement(
            item,
            data,
            printData,
            'preview_' + panelIndex + '_' + index,
            samples,
            evaluate,
          );
          const { options, type } = prepared;
          if (!options.fontFamily) {
            if (type === 'text' || type === 'longText' || type === 'html')
              options.fontFamily = defaultElementFont(type, panel.fontFamily);
            else if (safeFont(panel.fontFamily)) options.fontFamily = panel.fontFamily;
          }
          items.push({ ...prepared, id: element.id, region: element.region, gap: element.gap });
        } catch (error) {
          throw new Error(
            t('Panel') + ' ' + (panelIndex + 1) + ' · ' + t('Element') + ' ' + (index + 1) + ' · ' + error.message,
          );
        }
      }
      const { x, y } = panelOffset(panel);
      const { variables: _variables, items: _items, ...paper } = panel;
      boards.push({
        ...paper,
        leftOffset: x,
        topOffset: y,
        paperNumberFormat: safePaperNumberFormat(panel.paperNumberFormat),
        items,
      });
    }
    return { template: { boards }, data: printData };
  }
  // 画布显示样例的第一条记录。不加载用户脚本，表格每栏仅取一行，单个未完成的组件不影响其他组件。
  async function canvasSamples(board: Board, text: string) {
    const samples = new Map<string, CanvasSample>();
    if (!text) return samples;
    let data: Record<string, unknown>;
    try {
      data = parsePrintData(text);
    } catch {
      return samples;
    }
    const evaluate = expressionReader(data, board.variables, undefined);
    for (const element of board.items) {
      const o = element.options;
      if (!o.field && o.dataType !== 'format' && !o.columns) continue;
      const output: Record<string, any> = {};
      try {
        const item = await prepareElement(
          { ...element, options: { ...pageStyle(board.textStyle), ...o } },
          data,
          output,
          'sample',
          undefined,
          evaluate,
        );
        samples.set(element.id, {
          value: 'value' in item ? item.value : undefined,
          src: item.options.src,
          ...(o.columns && { table: item as TableDefinition, rows: output.sample }),
        });
      } catch {
        /* 尚未完成的绑定仍然显示字段结构。 */
      }
    }
    return samples;
  }
  return {
    parseTemplate,
    serializeTemplate,
    parsePrintRows,
    parsePrintData,
    preparePreview,
    describeTemplate,
    canvasSamples,
  };
}
const passthrough = (key: string) => key;
const defaultEngine = engine(passthrough);
export const canvasSamples = engine(passthrough, false, true).canvasSamples;
export const { serializeTemplate, describeTemplate } = defaultEngine;
export const parseTemplate = (text: string, t?: Translate) => (t ? engine(t) : defaultEngine).parseTemplate(text);
export const parsePrintRows = (text: string, t?: Translate) => (t ? engine(t) : defaultEngine).parsePrintRows(text);
export const parsePrintData = (text: string, t?: Translate) => (t ? engine(t) : defaultEngine).parsePrintData(text);
export const preparePreview = (template: any, data: any, t?: Translate, business = false) =>
  (t || business ? engine(t ?? passthrough, business) : defaultEngine).preparePreview(template, data);

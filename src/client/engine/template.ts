import { readFormatParts } from '../../common/resolve';
import { panelOffset } from './page-derive';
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
function engine(t: Translate, business = false) {
  const defaultTableColumns = [
    [
      { title: t('Row'), field: 'id' },
      { title: t('Name'), field: 'name' },
      { title: t('Gender'), field: 'gender' },
      { title: t('Quantity'), field: 'count' },
      { title: t('Amount'), field: 'amount' },
    ],
  ];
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
    'tableBodyRowHeight',
    'gridColumnsGutter',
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
    unShowInPage: ['first', 'last'],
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
    gridColumnsDirection: ['horizontal'],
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

  function elementId(element) {
    return typeof element.tid === 'string' ? element.tid.replace(/^defaultModule\./, '') : '';
  }

  function elementField(element) {
    return element.options.field || element.printElementType?.field || (elementId(element) === 'table' ? 'table' : '');
  }

  function parseTemplate(input) {
    const source = parseJSON(input, t('Template'));
    const wrapped =
      isRecord(source) && !Array.isArray(source.panels) && Object.prototype.hasOwnProperty.call(source, 'template');
    const template = wrapped
      ? typeof source.template === 'string'
        ? parseJSON(source.template, t('Template contents'))
        : source.template
      : source;

    if (!isRecord(template) || !Array.isArray(template.panels) || template.panels.length === 0) {
      throw new Error(t('Provide at least one panel in panels'));
    }

    template.panels.forEach((panel, index) => {
      const label = `${t('Panel')} ${index + 1}`;
      if (!isRecord(panel) || !Array.isArray(panel.printElements)) {
        throw new Error(`${label} ${t('Missing printElements array')}`);
      }
      if (!(optionalNumber(panel.width) > 0 && optionalNumber(panel.height) > 0)) {
        throw new Error(`${label} ${t('Width and height must be positive millimetre values')}`);
      }
      for (const element of panel.printElements) {
        if (!isRecord(element) || !isRecord(element.options))
          throw new Error(`${label} ${t('Missing element options')}`);
      }
    });

    return { template, wrapped, source };
  }

  function serializeTemplate(source) {
    return JSON.stringify(source, null, ' ').replace(/,\n */g, ', ').replace(/\n */g, '');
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
    const fields = new Set<string>();
    let elementCount = 0;
    for (const panel of template.panels) {
      elementCount += panel.printElements.length;
      for (const element of panel.printElements) {
        const { options } = element;
        const parts = formatParts(options);
        if (parts.length) {
          for (const part of parts) {
            if (part.type === 'field' && typeof part.field === 'string' && part.field) fields.add(part.field);
          }
        } else {
          const field = elementField(element);
          if (typeof field === 'string' && field) fields.add(field);
        }
      }
    }
    const { width, height } = template.panels[0];
    return { width: Number(width), height: Number(height), elementCount, fields: [...fields] };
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

  // 日期周码采用周四所在年份。厂商扩展字符与发布包 1.2.2 的周码、年月日字母表保持一致。
  function dateText(value, format) {
    if (value == null || value === '') return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const pattern = format || 'yyyy-MM-dd';
    if (typeof pattern !== 'string') throw new Error(t('Unsupported date format'));
    const day = date.getDate();
    const month = date.getMonth() + 1;
    const weekday = date.getDay() || 7;
    const thursday = new Date(Date.UTC(date.getFullYear(), month - 1, day + 4 - weekday));
    const weekYear = thursday.getUTCFullYear();
    const year = pattern.includes('w') ? weekYear : date.getFullYear();
    const week = Math.ceil(((thursday.getTime() - Date.UTC(weekYear, 0, 1)) / 86_400_000 + 1) / 7);
    const encode = (chars: string) => (day < 10 ? String(day) : chars[day - 10]);
    const tokens = {
      yyyy: year,
      yy: String(year).slice(-2),
      y: year % 10,
      M: month,
      d: day,
      H: date.getHours(),
      m: date.getMinutes(),
      s: date.getSeconds(),
      E: '日一二三四五六'[date.getDay()],
      e: weekday,
      w: week,
      q: Math.ceil(month / 3),
      N: String.fromCharCode(65 + ((((year - 2011) % 26) + 26) % 26)),
      X: month.toString(16).toUpperCase(),
      x: 'ABCDEFGHIJKL'[month - 1],
      n: 'ABCDEFGHJKLM'[month - 1],
      P: encode('ABCDEFGHIJKLMNOPQRSTUV'),
      p: encode('ABCDEFGHJKLMNPRSTVWXYZ'),
      v: encode('ABCDEFGHJKLMNPQRSTWXYZ'),
    };
    return pattern.replace(/yyyy|yy|MM|dd|HH|mm|ss|ww|[yMdHmsEewqNXxnPpv]/g, (token) =>
      token.length === 2 && token !== 'yy' ? String(tokens[token[0]]).padStart(2, '0') : String(tokens[token]),
    );
  }

  function formatValue(value, spec) {
    if (spec.dataType === 'datetime') return dateText(value, spec.format);
    if (spec.dataType === 'boolean' && spec.format) {
      const [on, off] = textValue(spec.format).split(':');
      if (on && off) return [true, 1, 'true', '1'].includes(value) ? on : off;
    }
    return textValue(value);
  }

  function formattedPart(part, data) {
    if (part.type === 'string') return textValue(part.value);
    const input = readField(data, part.field);
    const value = formatValue(input ?? '', part);
    if (part.dataType === 'boolean' && String(part.format).split(':').slice(0, 2).filter(Boolean).length === 2)
      return value;
    const start = Number(part.start) || 0;
    const length = Number(part.length) || 0;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || length > 65536)
      throw new Error(t('截取长度或起始位置无效'));
    // 起点从 0 开始，允许负数从尾部取；指定正长度后才截断并在左侧补零。
    return length > 0 ? value.slice(start, start + length).padStart(length, '0') : value.slice(start);
  }

  function escapeHTML(value) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isColor(value) {
    return (
      typeof value === 'string' && /^(?:#[\da-f]{3,8}|[a-z]+|rgba?\([\d.,%\s]+\)|hsla?\([\d.,%\s]+\))$/i.test(value)
    );
  }

  function safeFont(value) {
    return typeof value === 'string' && /^[\p{L}\p{N}, '"-]+$/u.test(value) ? value : undefined;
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
    for (const name of ['color', 'backgroundColor', 'borderColor', 'barColor', 'tableHeaderBackground']) {
      if (isColor(original[name])) options[name] = original[name];
    }
    if (safeFont(original.fontFamily)) options.fontFamily = original.fontFamily;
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

  function hookSource(element, key) {
    return Object.prototype.hasOwnProperty.call(element.options, key)
      ? element.options[key]
      : element.printElementType?.[key];
  }

  async function executeHook(source, name, parameters, args) {
    if (source == null || (typeof source === 'string' && !source.trim())) return null;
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

  function prepareTable(element, options, rows, renderedData, key) {
    const { options: original, printElementType } = element;
    const defaultColumns = elementId(element) === 'table' ? defaultTableColumns : [[{}, {}]];
    const columnRows = original.columns ?? printElementType?.columns ?? defaultColumns;
    if (
      !Array.isArray(columnRows) ||
      !columnRows.length ||
      columnRows.some((row) => !Array.isArray(row) || row.some((column) => !isRecord(column)))
    ) {
      throw new Error(t('Provide table column objects in a two-dimensional array'));
    }

    const fieldBindings = [];
    const columns = columnRows.map((row, rowIndex) =>
      row.map((column, index) => {
        const columnId = `c_${rowIndex}_${index}`;
        const cellType = tableCellTypes.has(column.tableTextType) ? column.tableTextType : 'text';
        const summaryPlaces = optionalNumber(column.tableSummaryNumFormat);
        const upperCaseMode = optionalNumber(column.upperCase);
        const columnWidth = optionalNumber(column.width);
        const showCodeTitle = column.showCodeTitle === true;
        fieldBindings.push({ columnId, field: column.field, cellType, showCodeTitle });
        return {
          title: escapeHTML(textValue(column.title)),
          field: typeof column.field === 'string' && column.field ? columnId : undefined,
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
          tableColumnHeight: positiveInteger(column.tableColumnHeight),
          tableBarcodeMode:
            typeof column.tableBarcodeMode === 'string' && /^[a-z0-9_]+$/i.test(column.tableBarcodeMode)
              ? column.tableBarcodeMode
              : undefined,
          tableQRCodeLevel: [0, 1, 2, 3].includes(Number(column.tableQRCodeLevel))
            ? Number(column.tableQRCodeLevel)
            : undefined,
          showCodeTitle,
          tableSummary: tableSummaryTypes.has(column.tableSummary) ? column.tableSummary : undefined,
          tableSummaryText: escapeHTML(textValue(column.tableSummaryText)),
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
    renderedData[key] = rows.map((row) =>
      Object.fromEntries(
        fieldBindings.map((binding) => {
          const value = textValue(readField(row, binding.field));
          if (binding.cellType === 'image') return [binding.columnId, imageSource(value)];
          if (codeTypes.has(binding.cellType)) {
            if (binding.showCodeTitle && /[<&]/.test(value))
              throw new Error(t('When showing code text, remove < and & from the value'));
            return [binding.columnId, value];
          }
          return [binding.columnId, escapeHTML(value)];
        }),
      ),
    );
    const grouping = original.groupFields ?? printElementType?.groupFields;
    const groupFields = Array.isArray(grouping)
      ? grouping.map((field) => fieldBindings.find((binding) => binding.field === field)?.columnId).filter(Boolean)
      : undefined;
    return {
      printElementType: { type: 'table', columns, groupFields, editable: false },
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
      const type = element.printElementType?.type || elementId(element);
      if (!['text', 'customText', 'longText'].includes(type) || codeTypes.has(o.textType)) continue;
      if (!Object.prototype.hasOwnProperty.call(values, field)) values[field] = o.testData;
      // 同一个字段有不同测试值时不猜测，留给用户填写样例数据。
      else if (values[field] !== o.testData) values[field] = undefined;
    }
    return values;
  }

  async function prepareElement(element, inputData, renderedData, key, samples) {
    const original = element.options;
    const elementType = element.printElementType || {};
    const rawType = elementType.type || elementId(element);
    const type = Object.prototype.hasOwnProperty.call(typeAliases, rawType) ? typeAliases[rawType] : rawType;
    if (!elementTypes.has(type)) throw new Error(`${t('Unsupported element type')} ${type || t('unknown')}`);
    const options = safeElementOptions(original);
    const field = elementField(element);
    const title = textValue(original.title ?? elementType.title);
    if (type === 'table') {
      const rows = await evaluateElementHooks(element, type, title, tableRows(element, inputData), inputData, options);
      return prepareTable(element, options, rows, renderedData, key);
    }
    const parts = formatParts(original);
    function valueForField(fallback, sample?: unknown) {
      if (parts.length) return parts.map((part) => formattedPart(part, samples ?? inputData)).join('');
      if (!field) return fallback ?? '';
      const input = readField(inputData, field);
      // 只在完全没有样例数据的试印中使用测试值，不能与业务数据混用。
      const value = (samples ? sample : input) ?? '';
      return !original.dataType || original.dataType === 'format' ? value : formatValue(value, original);
    }
    if (type === 'image') {
      const value = valueForField(original.src ?? elementType.data);
      options.src = imageSource(await evaluateElementHooks(element, type, title, value, inputData, options));
      return { printElementType: { type }, options };
    }
    if (type === 'html') {
      const value = valueForField(original.content ?? original.title);
      const content = escapeHTML(
        textValue(await evaluateElementHooks(element, type, title, value, inputData, options)),
      );
      options.content = `<div style="white-space: pre-wrap;">${content}</div>`;
      return { printElementType: { type }, options };
    }
    const subtype = codeTypes.has(type) ? type : original.textType || 'text';
    if (type !== 'text' && type !== 'longText' && !codeTypes.has(type)) return { printElementType: { type }, options };
    if (subtype !== 'text' && !codeTypes.has(subtype)) throw new Error(`${t('Unsupported text type')} ${subtype}`);
    options.textType = subtype;
    options.title = escapeHTML(title);

    const bound = field || parts.length || codeTypes.has(subtype);
    const fallback =
      codeTypes.has(subtype) || type === 'longText' ? (original.testData ?? elementType.data ?? title) : title;
    const input = valueForField(fallback, original.testData);
    const value = textValue(await evaluateElementHooks(element, type, title, input, inputData, options));

    if (bound) {
      options.field = key;
      if (codeTypes.has(subtype)) {
        if (!options.hideTitle && /[<&]/.test(value))
          throw new Error(t('When showing code text, remove < and & from the value'));
        renderedData[key] = value;
      } else {
        if (!options.hideTitle) options.title = escapeHTML(boundTextTitle(title));
        renderedData[key] = escapeHTML(value);
      }
    } else {
      options.title = escapeHTML(value);
    }

    return { printElementType: { type: type === 'longText' ? type : 'text', title: options.title }, options };
  }

  function safeWatermarkOptions(original) {
    if (!isRecord(original)) return undefined;
    const { content, fillStyle, fontSize, fontFamily, timestamp, format } = original;
    const options: Record<string, any> = {};
    if (typeof content === 'string') options.content = content;
    if (isColor(fillStyle)) options.fillStyle = fillStyle;
    if (typeof fontSize === 'string' && /^\d+(?:\.\d+)?px$/.test(fontSize)) options.fontSize = fontSize;
    if (safeFont(fontFamily)) options.fontFamily = fontFamily;
    if (typeof timestamp === 'boolean') options.timestamp = timestamp;
    if (typeof format === 'string' && /^[YMDHhms:\s-]+$/.test(format)) options.format = format;
    for (const name of ['width', 'height']) {
      const dimension = positiveInteger(original[name]);
      if (dimension <= 800) options[name] = dimension;
    }
    for (const name of ['rotate', 'zIndex']) {
      const value = optionalNumber(original[name]);
      if (value !== undefined) options[name] = value;
    }
    return options;
  }

  function safePanelLayout(original) {
    if (!isRecord(original) || !['row', 'column'].includes(original.layoutType)) return undefined;
    return {
      layoutType: original.layoutType,
      layoutRowGap: optionalNumber(original.layoutRowGap),
      layoutColumnGap: optionalNumber(original.layoutColumnGap),
    };
  }

  function safePaperNumberFormat(value) {
    if (value == null || value === '') return undefined;
    if (typeof value !== 'string') throw new Error(t('Provide a page number format as text'));
    const literal = value.replace('${paperNo}', '').replace('${paperCount}', '');
    if (/[${}`\\]/.test(literal) || /paperNo|paperCount/.test(literal)) {
      throw new Error(t('Page format variables'));
    }
    return escapeHTML(value);
  }

  async function preparePreview(template, data) {
    const printData: Record<string, any> = {};
    const panels = [];
    for (const [panelIndex, panel] of template.panels.entries()) {
      const printElements = [];
      const samples = !business && !Object.keys(data).length ? panelSamples(panel.printElements) : undefined;
      for (const [index, element] of panel.printElements.entries()) {
        try {
          printElements.push(await prepareElement(element, data, printData, `preview_${panelIndex}_${index}`, samples));
        } catch (error) {
          throw new Error(`${t('Panel')} ${panelIndex + 1} · ${t('Element')} ${index + 1} · ${error.message}`);
        }
      }
      const { x, y } = panelOffset(panel);
      panels.push({
        name: panelIndex + 1,
        index: panelIndex,
        width: Number(panel.width),
        height: Number(panel.height),
        paperType: /^(?:A[0-9]|B[0-9]|Letter|Legal)$/.test(panel.paperType) ? panel.paperType : undefined,
        paperHeader: optionalNumber(panel.paperHeader),
        paperFooter: optionalNumber(panel.paperFooter),
        firstPaperFooter: optionalNumber(panel.firstPaperFooter),
        evenPaperFooter: optionalNumber(panel.evenPaperFooter),
        oddPaperFooter: optionalNumber(panel.oddPaperFooter),
        lastPaperFooter: optionalNumber(panel.lastPaperFooter),
        paperNumberDisabled: panel.paperNumberDisabled === true,
        paperNumberContinue: panel.paperNumberContinue !== false,
        paperNumberTop: optionalNumber(panel.paperNumberTop),
        paperNumberLeft: optionalNumber(panel.paperNumberLeft),
        paperNumberFormat: safePaperNumberFormat(panel.paperNumberFormat),
        leftOffset: x,
        topOffset: y,
        fontFamily: safeFont(panel.fontFamily),
        orient: [1, 2].includes(Number(panel.orient)) ? Number(panel.orient) : undefined,
        rotate: optionalNumber(panel.rotate),
        panelPaperRule: ['odd', 'even'].includes(panel.panelPaperRule) ? panel.panelPaperRule : undefined,
        panelPageRule: panel.panelPageRule === 'none' ? 'none' : undefined,
        panelLayoutOptions: safePanelLayout(panel.panelLayoutOptions),
        watermarkOptions: safeWatermarkOptions(panel.watermarkOptions),
        printElements,
      });
    }
    return { template: { panels }, data: printData };
  }
  return { parseTemplate, serializeTemplate, parsePrintRows, parsePrintData, preparePreview, describeTemplate };
}
const passthrough = (key: string) => key;
const defaultEngine = engine(passthrough);
export const { serializeTemplate, describeTemplate } = defaultEngine;
export const parseTemplate = (text: string, t?: Translate) => (t ? engine(t) : defaultEngine).parseTemplate(text);
export const parsePrintRows = (text: string, t?: Translate) => (t ? engine(t) : defaultEngine).parsePrintRows(text);
export const parsePrintData = (text: string, t?: Translate) => (t ? engine(t) : defaultEngine).parsePrintData(text);
export const preparePreview = (template: any, data: any, t?: Translate, business = false) =>
  (t || business ? engine(t ?? passthrough, business) : defaultEngine).preparePreview(template, data);

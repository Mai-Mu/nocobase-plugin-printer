import { storeElement } from '../../common/design-model';
import { validateTemplate } from '../../common/template-protocol';
// 与本地标签工作台的 create_label_draft 共用输入语义。服务端只从允许的属性组装模板。
const barcodeSamples = {
  CODE128: '1234567890',
  CODE39: 'DEMO-0001',
  EAN13: '5901234123457',
  EAN8: '12345670',
  UPC: '012345678905',
  ITF: '00000001',
  ITF14: '10012345000017',
  MSI: '123456',
  pharmacode: '123456',
};

export const toolDescription = [
  '先从用户或原始资料确认整张标签实际宽高（毫米），缺少任一尺寸时先询问，不按像素推算。',
  '以纸张左上角为原点。可见文字和示例值作为纯文本，矩形框拆为四条独立线，共用边只画一次。',
  '文字默认在文本框内上下居中。同一行的字段名和字段值应按单元格上下等量留白，左右对齐沿用原图。',
  '二维码和条码由工具填预览示例值。请勿传原图、业务字段、模板 JSON、脚本或生产码值。',
].join('');

// 用整数表示百分之一 pt。线段的两个端点分别取整，避免相邻线之间产生缝隙。
const unitsPerMm = (72 * 100) / 25.4;
const units = (mm: number) => Math.round(mm * unitsPerMm);
const coordinate = { type: 'number', minimum: 0, maximum: 2000 };
const length = { ...coordinate, minimum: 0.5 / unitsPerMm };
const paper = { ...coordinate, minimum: 1 / unitsPerMm, description: '已确认的标签实际尺寸（毫米）' };
const geometry = { xMm: coordinate, yMm: coordinate, widthMm: length, heightMm: length };
const textStyle = {
  text: { type: 'string', minLength: 1, maxLength: 4096, description: '图上可见的纯文本，保留空格和换行' },
  fontSizePt: { type: 'number', exclusiveMinimum: 0, maximum: 2000 },
  weight: { type: 'string', enum: ['normal', 'bold'] },
  align: { type: 'string', enum: ['left', 'center', 'right'], description: '文字左右对齐方式' },
  verticalAlign: {
    type: 'string',
    enum: ['top', 'middle', 'bottom'],
    default: 'middle',
    description: '文字在文本框内的上下对齐方式，多行文字整体居中',
  },
};
const barcodeMode = { type: 'string', enum: Object.keys(barcodeSamples), description: '省略时使用 CODE128' };
function variant(kinds: string[], extra = {}, required: string[] = []) {
  return {
    type: 'object',
    additionalProperties: false,
    properties: { kind: { type: 'string', enum: kinds }, ...geometry, ...extra },
    required: ['kind', ...Object.keys(geometry), ...required],
  };
}
const variants = [
  variant(['text'], textStyle, ['text']),
  variant(['barcode'], { barcodeMode }),
  variant(['qrcode', 'hline', 'vline', 'rect', 'oval']),
];

export const inputSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'widthMm', 'heightMm', 'elements'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 80, description: '标签草稿名称' },
    widthMm: paper,
    heightMm: paper,
    elements: {
      type: 'array',
      minItems: 1,
      maxItems: 512,
      description: '按绘制顺序排列。xMm、yMm 为左上角坐标，widthMm、heightMm 为宽高，单位均为毫米。',
      items: { oneOf: variants },
    },
    notes: {
      type: 'array',
      maxItems: 64,
      items: { type: 'string', minLength: 1, maxLength: 512 },
      description: '需人工复核的文字或布局，随结果返回',
    },
  },
} as const;

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) {
    throw new Error(`${label}必须是对象。`);
  }
  return value as Record<string, unknown>;
}

function checkKeys(row: Record<string, unknown>, properties: object, label: string) {
  if (Object.keys(row).some((key) => !Object.prototype.hasOwnProperty.call(properties, key))) {
    throw new Error(`${label}包含不支持的属性。请只提交标签的静态布局。`);
  }
}

function readString(value: unknown, label: string, limit: number) {
  if (typeof value !== 'string' || !value.length || value.length > limit || value.includes('\0')) {
    throw new Error(`${label}必须是 1 至 ${limit} 个字符的文本。`);
  }
  return value;
}

function millimeters(value: unknown, label: string, rule: typeof coordinate) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.minimum || value > rule.maximum) {
    throw new Error(`${label}必须为有效的毫米数（${rule.minimum} 至 ${rule.maximum}）。`);
  }
  return value;
}

function choice(value: unknown, label: string, allowed: string[]) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new Error(`${label}仅支持 ${allowed.join('、')}。`);
  }
  return value;
}

function bounds(x: number, y: number, w: number, h: number) {
  return { left: x / 100, top: y / 100, width: w / 100, height: h / 100 };
}

function line(type: 'hline' | 'vline', x: number, y: number, w: number, h: number) {
  const borderWidth = Math.min(1, (type === 'hline' ? h : w) / 100);
  return { options: { ...bounds(x, y, w, h), borderWidth }, type };
}

type LabelElement = { options: Record<string, unknown>; type: string };

function compileElement(value: unknown, index: number, width: number, height: number): LabelElement[] {
  const label = `第 ${index + 1} 个元素`;
  const row = record(value, label);
  const kind = row.kind;
  const shape = variants.find((v) => typeof kind === 'string' && v.properties.kind.enum.includes(kind));
  if (!shape) throw new Error(`${label}的 kind 缺失或不支持。`);
  checkKeys(row, shape.properties, label);
  const x = millimeters(row.xMm, label + ' xMm', coordinate);
  const y = millimeters(row.yMm, label + ' yMm', coordinate);
  const w = millimeters(row.widthMm, label + ' widthMm', length);
  const h = millimeters(row.heightMm, label + ' heightMm', length);
  if (x >= width || x + w > width + 1e-8) throw new Error(label + '超出标签右边界。');
  if (y >= height || y + h > height + 1e-8) throw new Error(label + '超出标签下边界。');

  const paperW = Math.floor(width * unitsPerMm);
  const paperH = Math.floor(height * unitsPerMm);
  const left = Math.min(units(x), paperW - 1);
  const top = Math.min(units(y), paperH - 1);
  const spanW = Math.max(1, Math.min(units(x + w), paperW) - left);
  const spanH = Math.max(1, Math.min(units(y + h), paperH) - top);
  if (kind === 'hline') {
    const size = Math.min(units(h), paperH);
    return [line(kind, left, Math.min(top, paperH - size), spanW, size)];
  }
  if (kind === 'vline') {
    const size = Math.min(units(w), paperW);
    return [line(kind, Math.min(left, paperW - size), top, size, spanH)];
  }
  if (kind === 'rect') {
    // 从线框的左上角落笔，底边和右边向内收一个线宽。
    const stroke = Math.min(75, spanW, spanH);
    return [
      line('hline', left, top, spanW, stroke),
      line('hline', left, top + spanH - stroke, spanW, stroke),
      line('vline', left, top, stroke, spanH),
      line('vline', left + spanW - stroke, top, stroke, spanH),
    ];
  }

  const box = bounds(left, top, Math.min(units(w), paperW - left), Math.min(units(h), paperH - top));
  if (kind === 'oval') return [{ options: { ...box, borderWidth: 1 }, type: kind }];
  if (kind === 'text') {
    const options: Record<string, unknown> = {
      ...box,
      title: readString(row.text, label + ' text', textStyle.text.maxLength),
      textContentVerticalAlign:
        'verticalAlign' in row
          ? choice(row.verticalAlign, label + ' verticalAlign', textStyle.verticalAlign.enum)
          : textStyle.verticalAlign.default,
    };
    if ('fontSizePt' in row) {
      const font = row.fontSizePt;
      if (typeof font !== 'number' || !(font > 0 && font <= textStyle.fontSizePt.maximum)) {
        throw new Error(label + '的字号必须大于 0 且不超过 2000 pt。');
      }
      options.fontSize = font;
    }
    if ('weight' in row) options.fontWeight = choice(row.weight, label + ' weight', textStyle.weight.enum);
    if ('align' in row) options.textAlign = choice(row.align, label + ' align', textStyle.align.enum);
    return [{ options, type: 'text' }];
  }
  const options = { ...box, hideTitle: true };
  if (kind === 'barcode') {
    const mode = (
      'barcodeMode' in row ? choice(row.barcodeMode, label + ' barcodeMode', barcodeMode.enum) : 'CODE128'
    ) as keyof typeof barcodeSamples;
    return [
      {
        options: { ...options, barcodeMode: mode, testData: barcodeSamples[mode] },
        type: 'barcode',
      },
    ];
  }
  return [{ options: { ...options, testData: 'DEMO-QR' }, type: 'qrcode' }];
}

export function compileDraft(input: unknown, sourceIndices?: number[]) {
  const source = record(input, '草稿');
  const rules = inputSchema.properties;
  checkKeys(source, rules, '草稿');
  const name = readString(source.name, '草稿名称', rules.name.maxLength).trim();
  if (!name) throw new Error('请提供草稿名称。');
  const width = millimeters(source.widthMm, '标签宽度 widthMm', paper);
  const height = millimeters(source.heightMm, '标签高度 heightMm', paper);
  const { elements, notes = [] } = source;
  if (!Array.isArray(elements) || !elements.length || elements.length > rules.elements.maxItems) {
    throw new Error(`elements 必须包含 1 至 ${rules.elements.maxItems} 个元素。`);
  }
  if (!Array.isArray(notes) || notes.length > rules.notes.maxItems) {
    throw new Error(`notes 必须是数组，最多 ${rules.notes.maxItems} 项。`);
  }
  const warnings = notes.map((note) => {
    const message = readString(note, '复核说明', rules.notes.items.maxLength).trim();
    if (!message) throw new Error('复核说明不能为空。');
    return message;
  });
  const items = elements.flatMap((item, i) => {
    const parts = compileElement(item, i, width, height);
    // 一个矩形会产生四条线。试排诊断需指回 AI 提交的元素序号，不能用展开后的序号。
    sourceIndices?.push(...parts.map(() => i + 1));
    return parts;
  });
  if (elements.some((row) => row.kind === 'qrcode' || row.kind === 'barcode')) {
    warnings.push('二维码和条码使用预览示例值，生产字段和码值规则可在业务系统设置。');
  }
  if (elements.some((row) => row.kind === 'barcode' && row.barcodeMode === undefined)) {
    warnings.push('未填写制式的条码按 CODE128 生成草稿，请复核原始标签。');
  }
  const template = validateTemplate(
    JSON.parse(
      JSON.stringify({
        schemaVersion: 1,
        pages: [
          {
            width,
            height,
            pageNumber: { enabled: false },
            elements: items.map((item, i) => storeElement({ ...item, id: 'e' + (i + 1) })),
          },
        ],
      }),
    ),
  );
  return { name, template, elementCount: items.length, warnings };
}

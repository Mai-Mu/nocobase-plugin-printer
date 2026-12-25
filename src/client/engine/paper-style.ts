// 设计稿、离屏测量和打印共用同一组纸面属性。这里只生成受限的 CSS，不接收模板中的样式字符串。
export const sides = ['top', 'right', 'bottom', 'left'] as const;
export const lines = [...sides, 'horizontal', 'vertical', 'header'] as const;
export type Line = (typeof lines)[number];
export type Pen = { width: number; style: string; color: string };
export type Edges = Partial<Record<Line, Pen | null>>;
type Options = Record<string, any>;
export const lineStyles = ['solid', 'dashed', 'dotted', 'double'];
export function isColor(value: unknown): value is string {
  return typeof value === 'string' && /^(?:#[\da-f]{3,8}|[a-z]+|rgba?\([\d.,%\s]+\)|hsla?\([\d.,%\s]+\))$/i.test(value);
}
export function safeFont(value: unknown) {
  return typeof value === 'string' && /^[\p{L}\p{N}, '"-]+$/u.test(value) ? value : undefined;
}
// 浏览器默认字体取决于语言、用户配置和操作系统。中数混排行在临界宽度会因此多换一行。
// Linux 与 Windows 的 Noto 简体字库名称不同。缺失时先固定数字字宽，再回退到系统中文字体。
export const textFontStack = 'Noto Sans CJK SC, Noto Sans SC, Arial, Liberation Sans, Microsoft YaHei, sans-serif';
export function defaultElementFont(kind: string, panelFont?: string) {
  return safeFont(panelFont) || (['text', 'customText', 'longText'].includes(kind) ? textFontStack : 'SimSun');
}
export function validPen(input: any): Pen | null {
  if (
    !input ||
    !lineStyles.includes(input.style) ||
    !isColor(input.color) ||
    !(Number(input.width) > 0) ||
    !Number.isFinite(Number(input.width))
  )
    return null;
  return { style: input.style, width: Number(input.width), color: input.color };
}
export function cleanEdges(value: any): Edges | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result: Edges = {};
  for (const edge of lines) {
    if (value[edge] === null) result[edge] = null;
    else if (validPen(value[edge])) result[edge] = validPen(value[edge]);
  }
  return Object.keys(result).length ? result : undefined;
}
export function defaultPen(o: Options): Pen {
  return {
    width: Number(o.borderWidth) || 0.75,
    style: lineStyles.includes(o.borderStyle) ? o.borderStyle : 'solid',
    color: o.borderColor || '#000000',
  };
}
export function effectiveEdges(o: Options, kind: string): Edges {
  const table = kind === 'table' || kind === 'emptyTable';
  const pen = o.borderStyle === 'none' ? null : defaultPen(o);
  const result: Edges = {};
  for (const side of sides) {
    const explicit = o['border' + side[0].toUpperCase() + side.slice(1)];
    const visible = table
      ? o.tableBorder !== 'noBorder'
      : (explicit ??
        (['rect', 'oval'].includes(kind) ||
          (kind === 'vline' && side === 'left') ||
          (kind === 'hline' && side === 'top')));
    result[side] = visible ? pen : null;
  }
  if (table) {
    result.horizontal = o.tableBodyRowBorder === 'noBorder' ? null : pen;
    result.vertical = o.tableBodyCellBorder === 'noBorder' ? null : pen;
    result.header = o.tableHeaderBorder === 'noBorder' ? null : pen;
  }
  return { ...result, ...cleanEdges(o.borderEdges) };
}
export function stroke(pen?: Pen | null) {
  return pen ? pen.width + 'pt ' + pen.style + ' ' + pen.color : 'none';
}
export function outerBorders(edges: Edges) {
  return {
    borderLeft: stroke(edges.left),
    borderTop: stroke(edges.top),
    borderRight: stroke(edges.right),
    borderBottom: stroke(edges.bottom),
  };
}

// 9 pt 字体沿用 HiPrint 的 9.75 pt 行距。增大字号时，自动行高也要给换行后的文字留出空间。
function automaticLineHeight(fontSize: number) {
  return Math.max(9.75, Number(((fontSize * 13) / 12).toFixed(2)));
}

export function tableSection(o: Options, header: boolean) {
  const fontSize = (header && o.tableHeaderFontSize) || o.fontSize || 9;
  return {
    fontFamily: (header && o.tableHeaderFontFamily) || o.fontFamily || 'SimSun',
    fontSize,
    lineHeight: (header && o.tableHeaderLineHeight) || o.lineHeight || automaticLineHeight(fontSize),
    fontWeight: header ? o.tableHeaderFontWeight || 'bold' : o.fontWeight || 'normal',
    fontStyle: (header && o.tableHeaderFontStyle) || o.fontStyle || 'normal',
    color: (header && o.tableHeaderColor) || o.color || '#000000',
    backgroundColor: header ? o.tableHeaderBackground || '#e8e8e8' : o.backgroundColor || 'transparent',
    textAlign: (header && o.tableHeaderAlign) || o.textAlign || 'left',
    verticalAlign: (header && o.tableHeaderVerticalAlign) || o.textContentVerticalAlign || 'middle',
    rowHeight: (header ? o.tableHeaderRowHeight : o.tableBodyRowHeight) || 18,
  };
}

export function cellStyle(o: Options, header: boolean, column: Options, custom: Options = {}) {
  const base = tableSection(o, header);
  const lineHeight =
    custom.fontSize && !o.lineHeight && !(header && o.tableHeaderLineHeight)
      ? automaticLineHeight(custom.fontSize)
      : base.lineHeight;
  return {
    boxSizing: 'border-box' as const,
    padding: [o.paddingTop ?? 0, o.paddingRight ?? 4, o.paddingBottom ?? 0, o.paddingLeft ?? 4]
      .map((n) => n + 'pt')
      .join(' '),
    height: base.rowHeight + 'pt',
    fontFamily: custom.fontFamily || base.fontFamily,
    fontSize: (custom.fontSize || base.fontSize) + 'pt',
    lineHeight: (custom.lineHeight || lineHeight) + 'pt',
    fontStyle: custom.fontStyle || base.fontStyle,
    fontWeight: custom.fontWeight || base.fontWeight,
    textDecoration: custom.textDecoration || o.textDecoration || 'none',
    letterSpacing: (custom.letterSpacing ?? o.letterSpacing ?? 0) + 'pt',
    color: custom.color || base.color,
    backgroundColor: custom.backgroundColor || base.backgroundColor,
    textAlign: custom.textAlign || (header ? column.halign : column.align) || base.textAlign,
    verticalAlign: (!header && column.vAlign) || base.verticalAlign,
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
    wordBreak: 'normal' as const,
  };
}

// 内部线只在相邻单元格的一侧绘制，边框折叠时表头下边线可以独立于表体横线。
export function cellBorders(
  edges: Edges,
  first: boolean,
  last: boolean,
  top: boolean,
  bottom: boolean,
  underHeader: boolean,
) {
  return {
    borderLeft: first ? stroke(edges.left) : 'none',
    borderRight: stroke(last ? edges.right : edges.vertical),
    borderTop: top ? stroke(edges.top) : 'none',
    borderBottom: stroke(bottom ? edges.bottom : underHeader ? edges.header : edges.horizontal),
  };
}

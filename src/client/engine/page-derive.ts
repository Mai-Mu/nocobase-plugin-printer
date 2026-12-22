const ptPerMm = 72 / 25.4;
const round = (value: number) => Number(value.toFixed(2));
type Paper = { height: number | string; paperHeader?: number; paperFooter?: number; pageGuides?: boolean };
type NumberedPaper = Paper & {
  width: number | string;
  paperNumberLeft?: number | string;
  paperNumberTop?: number | string;
};

export function paperSizeLabel(width: number, height: number, t: (key: string) => string) {
  const size = width + ' × ' + height + ' mm';
  if (width === 210 && height === 297) return t('Paper.A4Portrait') + ' · ' + size;
  if (width === 297 && height === 210) return t('Paper.A4Landscape') + ' · ' + size;
  return size;
}

export const defaultPageFormat = '${paperNo}-${paperCount}';

export function pageFormatError(format: unknown) {
  if (format == null || format === '') return;
  if (typeof format !== 'string') return 'Provide a page number format as text';
  const literal = format.replace('${paperNo}', '').replace('${paperCount}', '');
  if (/[${}`\\]/.test(literal) || /paperNo|paperCount/.test(literal)) return 'Page format variables';
}

export function pageNumberText(format: string | undefined, current: number, total: number) {
  const pattern = typeof format === 'string' && format.trim() ? format : defaultPageFormat;
  return pattern.replace('${paperNo}', String(current)).replace('${paperCount}', String(total));
}

function coordinate(value: unknown) {
  return value == null || value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value);
}

export function defaultNumberTop(height: number) {
  return Math.max(0, Math.floor(height * ptPerMm - 22));
}

// 宽度由实际页码文本决定。坐标以纸张左上角为原点，0 有效，旋转或换长格式后向内收齐。
export function pageNumberStyle(panel: NumberedPaper, scale = 1) {
  const { x, y } = panelOffset(panel);
  const width = Number(panel.width) * ptPerMm;
  const height = Number(panel.height) * ptPerMm;
  const left = coordinate(panel.paperNumberLeft);
  const top = coordinate(panel.paperNumberTop) ?? defaultNumberTop(Number(panel.height));
  const right = Math.min(width / 4, 12);
  const start = Math.max(0, Math.min(width, (left ?? width - right) + x));
  const pt = (n: number) => n * scale + 'pt';
  // 自动位置以文字右端为锚点，指定位置以文字左端为锚点，均按实际字宽限制在纸内。
  const desired = left === undefined ? 'calc(' + pt(start) + ' - 100%)' : pt(start);
  return {
    position: 'absolute',
    fontSize: pt(9),
    lineHeight: pt(12),
    width: 'max-content',
    whiteSpace: 'nowrap',
    top: pt(Math.max(0, Math.min(height - 12, top + y))),
    left: '0pt',
    transform: 'translateX(clamp(0px, ' + desired + ', calc(' + pt(width) + ' - 100%)))',
    pointerEvents: 'none',
  } as const;
}

// HiPrint 在内容层以 pt 设置 CSS left/top，向右、向下为正。元素坐标和拼版的 mm 补偿各自独立。
export function panelOffset(panel: Record<string, unknown>) {
  function points(value: unknown) {
    const n = typeof value === 'string' ? Number(value) : value;
    return typeof n === 'number' && Number.isFinite(n) ? n : 0;
  }
  return { x: points(panel.leftOffset), y: points(panel.topOffset) };
}

export function pageBounds(panel: Paper) {
  const height = round(Number(panel.height) * ptPerMm);
  const header = Number(panel.paperHeader ?? Math.min(90, height / 8));
  const footer = Number(panel.paperFooter ?? Math.max(height - 64, (height * 7) / 8));
  const minimum = Math.min(height / 4, 1);
  const paperHeader = round(Math.max(0, Math.min(height - minimum, header)));
  const paperFooter = round(Math.max(paperHeader + minimum, Math.min(height, footer)));
  return { height, minimum, paperHeader, paperFooter };
}

export function showGuides(panel: Paper, documentMode: boolean) {
  return panel.pageGuides ?? documentMode;
}

// 保留距纸张上下边缘的距离。改成小纸型时同步缩短页眉页脚，留出正文区域。
export function resizeGuides(panel: Paper, height: number) {
  const current = pageBounds(panel);
  const total = round(height * ptPerMm);
  const top = current.paperHeader;
  const bottom = current.height - current.paperFooter;
  const ratio = top + bottom > total * 0.75 ? (total * 0.75) / (top + bottom) : 1;
  return { paperHeader: round(top * ratio), paperFooter: round(total - bottom * ratio) };
}

// 仅补全缺失的属性，不改原始模板。标签默认不印页码，单据默认自动分页。
export function renderPanel(panel: any, documentMode: boolean) {
  const normalized = { ...panel, paperNumberDisabled: panel.paperNumberDisabled ?? !documentMode };
  if (showGuides(panel, documentMode)) {
    const { paperHeader, paperFooter } = pageBounds(panel);
    Object.assign(normalized, { paperHeader, paperFooter });
  }
  if (documentMode) delete normalized.panelPageRule;
  return normalized;
}

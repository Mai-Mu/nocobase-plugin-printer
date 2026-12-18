const ptPerMm = 72 / 25.4;
const round = (value: number) => Number(value.toFixed(2));
type Paper = { height: number | string; paperHeader?: number; paperFooter?: number; pageGuides?: boolean };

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

import type { LabelIssue } from '../src/common/render';

// 在相同字体下测量只保留原文显式换行时的最小宽度。移除探针后再截图。
function unwrappedWidth(span: HTMLElement) {
  const probe = span.cloneNode(true) as HTMLElement;
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', width: 'max-content', whiteSpace: 'pre' });
  span.parentElement.append(probe);
  try {
    return probe.getBoundingClientRect().width;
  } finally {
    probe.remove();
  }
}

// 在字体就绪、截图缩放之前测量。表格线和文字框允许重叠，只报告文字或码实际占据的区域。
export function inspectLabel(sheet: HTMLElement, sources: number[]): LabelIssue[] {
  const issues: LabelIssue[] = [];
  const boxes: { element: number; rect: DOMRect }[] = [];
  const mm = (px: number) => Math.ceil((px * 25.4 * 10) / 96) / 10;
  const tolerance = 1; // 约 0.26 mm，忽略字形取整和相邻边界。
  const limit = 40;
  for (const node of Array.from(sheet.querySelectorAll<HTMLElement>('.print-element[data-element-id]'))) {
    if (issues.length >= limit) break;
    const element = sources[Number(node.dataset.elementId.slice(1)) - 1];
    if (!element) continue;
    const span = node.querySelector<HTMLElement>('.print-text-content');
    if (span) {
      const range = document.createRange();
      range.selectNodeContents(span);
      const text = range.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const height = span.getBoundingClientRect().height;
      const lines = Math.round(height / parseFloat(getComputedStyle(span).lineHeight));
      if (lines > span.textContent.split(/\r\n?|\n/).length) {
        issues.push({ kind: 'wrap', element, lines, unwrappedWidthMm: mm(unwrappedWidth(span)) });
      }
      if (height > box.height + tolerance || text.width > box.width + tolerance) {
        issues.push({ kind: 'overflow', element, minWidthMm: mm(text.width), minHeightMm: mm(height) });
      }
      if (text.width && text.height) boxes.push({ element, rect: text });
    } else {
      const code = node.querySelector<SVGSVGElement>('svg[data-code]');
      if (code) boxes.push({ element, rect: code.getBoundingClientRect() });
    }
  }
  // 先给出溢出和换行，避免大量重叠提示淹没更容易修复的问题。
  for (let i = 0; i < boxes.length && issues.length < limit; i++) {
    const { rect: a, element } = boxes[i];
    for (let j = i + 1; j < boxes.length && issues.length < limit; j++) {
      const { rect: b, element: other } = boxes[j];
      if (
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > tolerance &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tolerance
      )
        issues.push({ kind: 'overlap', element, other });
    }
  }
  return issues.slice(0, limit);
}

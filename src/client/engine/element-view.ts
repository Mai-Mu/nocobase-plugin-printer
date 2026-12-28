import { isColor, safeFont, effectiveEdges, outerBorders, textFontStack } from './paper-style';
import { paintCode, codeArea } from './code-view';
import type { Options } from '../../common/design-model';
import type { MatrixGraphic } from './matrix-derive';

export type PreparedItem = {
  id: string;
  type: string;
  region?: 'header' | 'footer' | 'body';
  options: Options;
  gap?: number;
  value?: string;
  segments?: (string | { system: string })[];
  matrix?: MatrixGraphic;
  columns?: Options[][];
  groupFields?: string[];
  tableData?: any;
};
export type T = (key: string) => string;
export const pt = (v: number) => (v || 0) + 'pt';
export function textStyle(o: Options) {
  return {
    fontFamily: o.fontFamily || textFontStack,
    fontSize: pt(o.fontSize || 9),
    fontStyle: o.fontStyle || 'normal',
    fontWeight: o.fontWeight || 'normal',
    textDecoration: o.textDecoration || 'none',
    letterSpacing: pt(o.letterSpacing),
    textAlign: o.textAlign || 'left',
    color: o.color || '#000',
    lineHeight: pt(o.lineHeight || Math.max(9.75, ((o.fontSize || 9) * 13) / 12)),
  };
}
export function applyPosition(el: HTMLElement, item: PreparedItem, left: number, top: number) {
  const o = item.options;
  el.dataset.elementId = item.id;
  Object.assign(el.style, {
    position: 'absolute',
    left: pt(left),
    top: pt(top),
    zIndex: String(o.zIndex ?? 0),
    transform: o.transform ? 'rotate(' + o.transform + 'deg)' : '',
    transformOrigin: 'center',
  });
}

function textContent(span: HTMLElement, item: PreparedItem) {
  const { options: o, value, segments } = item;
  if (!segments) {
    span.textContent = o.leftSpaceRemoved ? (value || '').replace(/^[ \t]+/gm, '') : (value ?? '');
    return;
  }
  for (const v of segments) {
    if (typeof v === 'string') span.append(v);
    else {
      const token = span.ownerDocument.createElement('span');
      token.dataset.counter = v.system;
      token.textContent = '1';
      span.append(token);
    }
  }
}
export function elementNode(doc: Document, item: PreparedItem, t: T) {
  const { type, options: o, value, matrix } = item;
  const el = doc.createElement('div');
  el.className = 'print-element print-element-' + type;
  const edges = effectiveEdges(o, type);
  const single = ['nowrap', 'clip', 'ellipsis'].includes(o.textContentWrap);
  const code = type === 'qrcode' || type === 'barcode';
  Object.assign(el.style, {
    width: pt(o.width),
    height: pt(o.height),
    boxSizing: 'border-box',
    backgroundColor: o.backgroundColor || 'transparent',
    ...outerBorders(edges),
    borderRadius: type === 'oval' ? '50%' : pt(o.borderRadius),
    padding: [o.paddingTop, o.paddingRight, o.paddingBottom, o.paddingLeft].map(pt).join(' '),
    display: 'flex',
    flexDirection: 'column',
    justifyContent:
      o.textContentVerticalAlign === 'bottom'
        ? 'flex-end'
        : o.textContentVerticalAlign === 'middle'
          ? 'center'
          : 'flex-start',
    ...textStyle(o),
  });
  if (code) {
    const area = codeArea(o, type);
    if (!(area.width > 0 && area.height > 0)) throw new Error(t('Print.BadCode'));
    paintCode(el, type, value, area, t, matrix);
  } else if (type === 'image') {
    if (o.src) {
      const img = doc.createElement('img');
      img.src = o.src;
      img.alt = '';
      Object.assign(img.style, { objectFit: o.fit || 'fill', width: '100%', height: '100%' });
      el.append(img);
    }
  } else if (['text', 'longText', 'html'].includes(type)) {
    const span = doc.createElement('span');
    span.className = 'print-text-content';
    Object.assign(span.style, {
      whiteSpace: single ? 'pre' : 'pre-wrap',
      overflowWrap: 'anywhere',
      wordBreak: 'normal',
      textIndent: pt(o.longTextIndent),
      textOverflow: o.textContentWrap === 'ellipsis' ? 'ellipsis' : 'clip',
      overflow: single ? 'hidden' : 'visible',
    });
    if (o.textContentWrap === 'clip' || o.textContentWrap === 'ellipsis') el.style.overflow = 'hidden';
    textContent(span, item);
    el.append(span);
  }
  return el;
}

export function applyCounters(paper: HTMLElement, current: number, total: number) {
  paper.querySelectorAll<HTMLElement>('[data-counter]').forEach((node) => {
    node.textContent = String(node.dataset.counter === 'pageNo' ? current : total);
  });
}

// 水印是纯文字。以固定纸张尺寸铺设，横纵重复数量均有上限。
export function watermark(paper: HTMLElement, panel: Options, now: Date) {
  const w = panel.watermark;
  if (!w || (!w.content && !w.timestamp)) return;
  const time = w.timestamp
    ? (w.format || 'YYYY-MM-DD HH:mm:ss').replace(/YYYY|MM|DD|HH|hh|mm|ss/g, (k: string) => {
        const value = {
          YYYY: now.getFullYear(),
          MM: now.getMonth() + 1,
          DD: now.getDate(),
          HH: now.getHours(),
          hh: now.getHours() % 12 || 12,
          mm: now.getMinutes(),
          ss: now.getSeconds(),
        }[k];
        return String(value).padStart(2, '0');
      })
    : '';
  const layer = paper.ownerDocument.createElement('div');
  const wide = w.width || 60,
    tall = w.height || 32;
  Object.assign(layer.style, {
    position: 'absolute',
    inset: '0',
    overflow: 'hidden',
    display: 'grid',
    pointerEvents: 'none',
    color: isColor(w.color) ? w.color : 'rgba(0,0,0,0.12)',
    fontFamily: safeFont(w.fontFamily) || textFontStack,
    fontSize: pt(w.fontSize || 12),
    lineHeight: 'normal',
    zIndex: String(w.zIndex ?? 1),
    gridTemplateColumns: 'repeat(' + Math.min(64, Math.ceil(panel.width / wide)) + ',' + wide + 'mm)',
    gridAutoRows: tall + 'mm',
    placeItems: 'center',
  });
  const count = Math.min(64, Math.ceil(panel.width / wide)) * Math.min(64, Math.ceil(panel.height / tall));
  for (let i = 0; i < count; i++) {
    const span = paper.ownerDocument.createElement('span');
    span.style.transform = 'rotate(' + (w.rotate ?? -28) + 'deg)';
    span.textContent = [w.content, time].filter(Boolean).join(' ');
    layer.append(span);
  }
  paper.append(layer);
}

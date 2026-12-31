import QR from 'qrcode';
// 只加载条码编码器，避免入口文件在宿主窗口注册全局对象或修改其他插件。
import encoders from 'jsbarcode/bin/barcodes';
import defaults from 'jsbarcode/bin/options/defaults';
import linearize from 'jsbarcode/bin/help/linearizeEncodings';
import { effectiveEdges } from './paper-style';
import type { Options } from '../../common/design-model';
import { defaultQrQuietZone, levels } from '../../common/design-model';
import type { MatrixGraphic } from './matrix-derive';
import { codeCaptionHeight, paintMatrix } from './matrix-view';

type Translate = (key: string) => string;

// 每行连续的黑色码元合成一段路径。每个码独立，不需要全局 ID，也不会在复制纸页时丢失像素。
export function qrGraphic(value: string, level = 0, quiet = defaultQrQuietZone): MatrixGraphic {
  const { modules } = QR.create(value, { errorCorrectionLevel: levels[level] || 'M' });
  const side = modules.size + 2 * quiet;
  const parts: string[] = [];
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; ) {
      if (!modules.get(y, x)) {
        x++;
        continue;
      }
      const start = x++;
      while (x < modules.size && modules.get(y, x)) x++;
      parts.push('M' + (start + quiet) + ' ' + (y + quiet) + 'h' + (x - start) + 'v1h-' + (x - start) + 'z');
    }
  }
  return { value, viewBox: '0 0 ' + side + ' ' + side, path: parts.join('') };
}

// 设计画布和纸页使用相同的净尺寸。静区在码内，边框和内边距在码外。
export function codeArea(o: Options, kind: string) {
  const edges = effectiveEdges(o, kind);
  const height =
    o.height - (o.paddingTop || 0) - (o.paddingBottom || 0) - (edges.top?.width || 0) - (edges.bottom?.width || 0);
  const width =
    o.width - (o.paddingLeft || 0) - (o.paddingRight || 0) - (edges.left?.width || 0) - (edges.right?.width || 0);
  return { ...o, width, height };
}
export function paintBarcode(target: HTMLElement, value: string, o: Options, height: number, show: boolean) {
  const ns = 'http://www.w3.org/2000/svg';
  const doc = target.ownerDocument;
  const svg = doc.createElementNS(ns, 'svg');
  const quiet = o.quietZone ?? 10;
  const text = show && o.barTextMode === 'svg';
  const format = o.barcodeMode === 'Codabar' ? 'codabar' : o.barcodeMode || 'CODE128';
  const fontSize = o.fontSize || 9;
  const bars = height - (text ? Math.max(fontSize * 1.25, o.lineHeight || 0) : 0);
  if (!(bars > 0)) throw new Error(format);
  const encoder = new encoders[format](value, {
    ...defaults,
    format,
    displayValue: text,
    width: 1,
    height: bars,
    fontSize,
    textMargin: 0,
  });
  if (!encoder.valid()) throw new Error(format);
  const codes = linearize(encoder.encode());
  const modules = codes.reduce((n: number, part: { data: string }) => n + part.data.length, 2 * quiet);
  const natural = modules * (o.barWidth || 0.75);
  const width = o.barAutoWidth ? Math.max(o.width || 0, natural) : o.barWidth ? natural : 0;
  // 视口使用纸面 pt，横向只拉伸条纹。EAN 与 UPC 各段保留独立的护栏高度、数字和校验位。
  const viewport = width || o.width || natural;
  svg.setAttribute('viewBox', '0 0 ' + viewport + ' ' + height);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.dataset.code = 'barcode';
  const ink = o.barColor || o.color || '#000000';
  const background = doc.createElementNS(ns, 'rect');
  background.setAttribute('width', '100%');
  background.setAttribute('height', '100%');
  background.setAttribute('fill', 'white');
  svg.append(background);
  const path = doc.createElementNS(ns, 'path');
  let offset = quiet;
  const parts: string[] = [];
  for (const code of codes) {
    const h = Math.min(height, code.options?.height ?? bars);
    for (const match of code.data.matchAll(/1+/g)) {
      const length = match[0].length;
      parts.push('M' + (offset + match.index) + ' 0h' + length + 'v' + h + 'h-' + length + 'z');
    }
    if (text && code.text) {
      const caption = doc.createElementNS(ns, 'text');
      const span = (code.data.length * viewport) / modules;
      const size = Math.min(fontSize, span / Math.max(1, Array.from(code.text).length * 0.65));
      caption.setAttribute('x', String(((offset + code.data.length / 2) * viewport) / modules));
      caption.setAttribute('y', String(height - fontSize * 0.2));
      caption.setAttribute('text-anchor', 'middle');
      caption.setAttribute('font-family', o.fontFamily || 'Arial');
      caption.setAttribute('font-size', String(size));
      caption.setAttribute('fill', ink);
      caption.textContent = code.text;
      svg.append(caption);
    }
    offset += code.data.length;
  }
  if (!parts.length) throw new Error(format);
  path.setAttribute('d', parts.join(''));
  path.setAttribute('fill', ink);
  path.setAttribute('transform', 'scale(' + viewport / modules + ' 1)');
  svg.append(path);
  Object.assign(svg.style, {
    display: 'block',
    width: width ? width + 'pt' : '100%',
    height: height + 'pt',
    flexShrink: '0',
    margin: '0 auto',
  });
  target.replaceChildren(svg);
}

export function paintCode(
  target: HTMLElement,
  kind: string,
  value: string,
  o: Options,
  t: Translate,
  matrix?: MatrixGraphic,
  cell = false,
) {
  if (!value.trim()) throw new Error(t('Print.MissingCode'));
  const bar = kind === 'barcode';
  const line = bar && o.barTextMode === 'svg' ? 0 : codeCaptionHeight(o);
  const height = o.height - (cell ? 0 : line);
  if (!(height > 0)) throw new Error(t('Print.MatrixHeight'));
  try {
    if (bar) paintBarcode(target, value, o, height, !o.hideTitle);
    else {
      // 独立二维码铺满可用正方形。表格列没有静区选项，保留其与单元格边线的间隔。
      const quiet = cell ? (o.quietZone ?? 4) : o.quietZone;
      const graphic = matrix || qrGraphic(value, o.qrCodeLevel, quiet);
      paintMatrix(target, graphic, height, false, o.color);
      const svg = target.querySelector('svg');
      svg.dataset.code = matrix ? 'datamatrix' : 'qr';
      if (cell) svg.parentElement.style.maxWidth = height + 'pt';
    }
  } catch {
    throw new Error(t('Print.BadCode'));
  }
  if (line) {
    const caption = target.ownerDocument.createElement('div');
    caption.className = 'print-caption';
    Object.assign(caption.style, { lineHeight: line + 'pt', whiteSpace: 'nowrap', textAlign: o.textAlign || 'center' });
    caption.textContent = value;
    target.append(caption);
  }
}

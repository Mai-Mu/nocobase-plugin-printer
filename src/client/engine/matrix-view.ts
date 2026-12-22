import type { MatrixGraphic } from './matrix-derive';

export function codeCaptionHeight(options: Record<string, any>) {
  return options.hideTitle === true ? 0 : Number(options.lineHeight) || (Number(options.fontSize) || 10.5) * 1.5;
}

// 沿用微型二维码的缩放、打印防裁切规则。只写入 SVG 图元和文本节点。
export function paintMatrix(
  target: HTMLElement,
  graphic: MatrixGraphic,
  height: number,
  showValue: boolean,
  color?: string,
  lineHeight?: number,
) {
  const doc = target.ownerDocument;
  const holder = doc.createElement('div');
  holder.className = 'hiqrcode_imgcode';
  Object.assign(holder.style, { height: height + 'pt', width: '100%', margin: 'auto', flexShrink: '0' });
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', graphic.viewBox);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('data-code', 'datamatrix');
  const bg = doc.createElementNS(ns, 'rect');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', 'white');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', graphic.path);
  path.setAttribute('fill-rule', 'evenodd');
  path.style.fill = color || 'black';
  svg.append(bg, path);
  holder.append(svg);
  target.replaceChildren(holder);
  if (showValue) {
    const caption = doc.createElement('div');
    caption.className = 'hiqrcode_displayValue';
    if (lineHeight) Object.assign(caption.style, { whiteSpace: 'nowrap', lineHeight: lineHeight + 'pt' });
    caption.textContent = graphic.value;
    target.append(caption);
  }
}

import printCss from '../engine/print-css';
import type { Id } from '../../common/contracts';
import { preparePreview } from '../engine/template';
import { pageNumberStyle, pageNumberText, renderPanel } from '../engine/page-derive';
import { renderLabel } from '../engine/render-label';
import { Box, Job, Paper, Plan, Row, Translate, overflow, overlaps, pageRange } from './layout-derive';

const pxPerMm = 96 / 25.4;
// 浏览器以 CSS 像素的小数部分取整，忽略 0.01 mm 内的测量误差。
const rounding = 0.01;
export interface Notice {
  error?: string;
  warning?: string;
}
interface RenderOptions {
  signal: AbortSignal;
  ids?: Id[];
  page?: number;
  groupIndex?: number;
  onSheet?: (sheet: HTMLElement, paper: Paper, groupIndex: number) => void;
  t: Translate;
  colors: { accent: string; danger: string; border: string; shadow: string };
}

export function paperStyle(plan: Paper) {
  // 打印纸固定为白底，避免深色主题反转实际码图。虚线仅在拼版设置中创建。
  return (
    printCss +
    `
    @page { size: ${plan.width}mm ${plan.height}mm; margin: 0; }
    html, body { margin: 0; padding: 0; color-scheme: light; }
    body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    .sheet { position: relative; overflow: hidden; background: Canvas; color: CanvasText;
      width: ${plan.width}mm; height: ${plan.height}mm; break-inside: avoid; }
    .sheet + .sheet { break-before: page; }
    .sheet .hiprint-printPaper { position: absolute; overflow: visible;
      page-break-after: auto; margin: 0; padding: 0; border: none; }
    /* Chrome 打印时会把 SVG 视口边界分别取整，部分列会少近一个像素。预览和打印都只按整张纸裁切。 */
    .hiqrcode_imgcode > svg { display: block; overflow: visible; }
    `
  );
}

function initialize(doc: Document, plan: Plan, colors: RenderOptions['colors']) {
  const style = doc.createElement('style');
  style.textContent =
    paperStyle(plan) +
    `
    @media screen {
      body.preview { height: 100vh; display: grid; place-content: center; overflow: hidden; }
      .preview .sheet { box-shadow: 0 0 0 var(--line) ${colors.border}, ${colors.shadow}; }
      .preview .hiqrcode_imgcode > svg { shape-rendering: crispEdges; }
      .guide { position: absolute; pointer-events: none; box-sizing: border-box;
        outline: 1px dashed ${colors.accent}; outline-offset: -1px; opacity: .65; }
      .guide.risk { outline: 2px solid ${colors.danger}; outline-offset: -2px; opacity: 1; }
    }`;
  doc.head.replaceChildren(style);
  doc.body.className = '';
  doc.body.replaceChildren();
}

// HiPrint 的标准二维码每个黑点都是一个 <use>，大批打印时会产生数十万个节点。
// 仅合并引用同一单位方块的图元，保留原始坐标、颜色和 viewBox，其他 SVG 原样处理。
function compactQr(svg: SVGSVGElement) {
  const [background, dot, ...cells] = Array.from(svg.children);
  if (
    background?.localName !== 'rect' ||
    dot?.localName !== 'rect' ||
    dot.id !== 'template' ||
    dot.getAttribute('width') !== '1' ||
    dot.getAttribute('height') !== '1' ||
    dot.attributes.length !== 4 ||
    !dot.hasAttribute('fill') ||
    !cells.length
  )
    return;
  const commands: string[] = [];
  for (const cell of cells) {
    const x = cell.getAttribute('x');
    const y = cell.getAttribute('y');
    if (
      cell.localName !== 'use' ||
      cell.attributes.length !== 3 ||
      (cell as SVGUseElement).href?.baseVal !== '#template' ||
      !/^\d+$/.test(x) ||
      !/^\d+$/.test(y)
    )
      return;
    commands.push(`M${x} ${y}h1v1h-1z`);
  }
  const path = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('fill', dot.getAttribute('fill'));
  path.setAttribute('d', commands.join(''));
  svg.replaceChildren(background, path);
}

// 复用模板预处理和隔离执行环境。只复制实际标签，不能把引擎的 @page 一并带入拼版文档。
export function labelRenderer(panel: any, t: Translate, { documentMode = false, business = false } = {}) {
  const cache = new WeakMap<Row, HTMLElement[]>();
  async function pages(data: Row) {
    if (!cache.has(data)) {
      const prepared = await preparePreview({ panels: [renderPanel(panel, documentMode)] }, data, t, business);
      const codes = prepared.template.panels[0].printElements.filter((element: any) =>
        ['qrcode', 'barcode'].includes(element.options.textType),
      );
      for (const { options } of codes) {
        if (!String(prepared.data[options.field] ?? '').trim()) throw new Error(t('Print.MissingCode'));
      }
      const nodes: HTMLElement[] = await renderLabel(prepared.template, prepared.data, t);
      const papers = nodes.flatMap((node) => Array.from(node.querySelectorAll<HTMLElement>('.hiprint-printPaper')));
      if (!papers.length || (!documentMode && papers.length !== 1)) throw new Error(t('Print.MultiplePages'));
      if (codes.length > papers.reduce((n, paper) => n + paper.querySelectorAll('svg,canvas').length, 0)) {
        throw new Error(t('Print.BadCode'));
      }
      for (const [index, paper] of papers.entries()) {
        // HiPrint 把坐标 0 当成空值，长页码还会在纸张边缘换行。与画布共用以纸张为基准的定位。
        if (!prepared.template.panels[0].paperNumberDisabled) {
          const number =
            paper.querySelector<HTMLElement>('.hiprint-paperNumber') || paper.ownerDocument.createElement('span');
          number.className = 'hiprint-paperNumber';
          number.textContent = pageNumberText(panel.paperNumberFormat, index + 1, papers.length);
          Object.assign(number.style, pageNumberStyle(panel));
          paper.append(number);
        }
        // cloneNode 不复制 canvas 像素，先固化码图。
        for (const canvas of Array.from(paper.querySelectorAll('canvas'))) {
          const image = document.createElement('img');
          image.style.cssText = canvas.style.cssText;
          image.src = canvas.toDataURL();
          image.alt = '';
          image.dataset.code = '';
          canvas.replaceWith(image);
        }
      }
      cache.set(data, papers);
    }
    return cache.get(data);
  }
  async function render(data: Row, index: number, groupIndex = 0, subpage = 0) {
    const paper = (await pages(data))[subpage];
    if (business && !documentMode) {
      // 业务标签每条只用一次，避免整批数据一直持有另一套原始 DOM。
      cache.delete(data);
      paper.querySelectorAll<SVGSVGElement>('.hiqrcode_imgcode > svg').forEach(compactQr);
    }
    const copy = paper.cloneNode(true) as HTMLElement;
    // 同页多个二维码需独立的 SVG 图元引用，防止互相覆盖。
    copy.querySelectorAll('svg').forEach((svg, n) => {
      const rect = svg.querySelector('[id="template"]');
      if (!rect) return;
      rect.id = `qr-${groupIndex}-${index}-${n}`;
      svg.querySelectorAll('use').forEach((use) => use.setAttribute('href', '#' + rect.id));
    });
    return copy;
  }
  return Object.assign(render, { pages });
}

// 只串联同一条记录中明确勾选了接续的相邻画板。预览与打印复用每块画板的实际分页数，
// 包括隐藏了页码的纸页，但不提前排版其他记录，也不跨份数或模板计数。
export function businessRenderers(panels: any[], t: Translate, documentMode: boolean) {
  const renderers = panels.map((panel) => labelRenderer(panel, t, { documentMode, business: true }));
  if (!documentMode || !panels.some((panel, i) => i > 0 && panel.paperNumberContinue === true)) return renderers;
  let group: typeof renderers = [];
  return renderers.map((render, index) => {
    if (panels[index].paperNumberContinue !== true) group = [];
    const sequence = group;
    const position = sequence.push(render) - 1;
    const counts = new WeakMap<Row, { offset: number; total: number }>();
    async function numbered(row: Row, i: number, groupIndex = 0, subpage = 0) {
      const paper = await render(row, i, groupIndex, subpage);
      if (sequence.length === 1) return paper;
      const mark = paper.querySelector<HTMLElement>('.hiprint-paperNumber');
      if (!mark || mark.style.display === 'none') return paper;
      if (!counts.has(row)) {
        let total = 0;
        let offset = 0;
        for (const [n, part] of sequence.entries()) {
          if (n === position) offset = total;
          total += (await part.pages(row)).length;
        }
        counts.set(row, { offset, total });
      }
      const { offset, total } = counts.get(row);
      mark.textContent = pageNumberText(panels[index].paperNumberFormat, offset + subpage + 1, total);
      return paper;
    }
    return Object.assign(numbered, { pages: render.pages });
  });
}

function recordLabel(id: Id | undefined, index: number, t: Translate) {
  return id != null ? t('数据 ID') + ' ' + id : t('Print.RenderError') + ' #' + (index + 1);
}

// 单据按实际排版得到的纸页数展开。copies 只重复纸页序列，不重复执行用户函数。
export async function paginate(
  job: Job,
  render: ReturnType<typeof labelRenderer>,
  signal: AbortSignal,
  ids?: Id[],
  t: Translate = (key) => key,
  maxPages = Infinity,
) {
  const pages: { row: Row; subpage: number }[] = [];
  for (const [index, row] of job.rows.entries()) {
    signal.throwIfAborted();
    let papers: HTMLElement[];
    try {
      papers = await render.pages(row);
    } catch (error) {
      throw new Error(recordLabel(ids?.[index], index, t) + ' · ' + error.message);
    }
    if ((pages.length + papers.length) * (job.count / job.rows.length) > maxPages)
      throw new Error(t('Export.PageLimit'));
    papers.forEach((_, subpage) => pages.push({ row, subpage }));
  }
  const count = pages.length * (job.count / job.rows.length);
  return { ...job, pages: count, documents: pages };
}

function inspectSheet(sheet: HTMLElement, plan: Plan, label: Paper, t: Translate): Notice {
  const codes: Box[] = [];
  const notice: Notice = {};
  for (const paper of Array.from(sheet.querySelectorAll<HTMLElement>('.hiprint-printPaper'))) {
    const pos = plan.position(Number(paper.dataset.index));
    const at = `${t('Print.Page')} ${pos.page + 1} · ${t('Print.Row')} ${pos.row + 1} · ${t('Print.Col')} ${
      pos.col + 1
    }  `;
    const paperRect = paper.getBoundingClientRect();
    const issue = (key: keyof Notice, message: string) => {
      notice[key] ||= at + message;
      paper.dataset.risk = '';
    };
    const check = (node: Element, code: boolean) => {
      const rect = node.getBoundingClientRect();
      if (
        !code &&
        node.hasAttribute('data-layout-limit') &&
        rect.height * 0.75 > Number(node.getAttribute('data-layout-limit')) + 0.1
      ) {
        issue('error', t('Print.LayoutChanged'));
      }
      const box = {
        left: pos.left + (rect.left - paperRect.left) / pxPerMm,
        top: pos.top + (rect.top - paperRect.top) / pxPerMm,
        width: rect.width / pxPerMm,
        height: rect.height / pxPerMm,
      };
      if (code) {
        if (!box.width || !box.height) issue('error', t('Print.BadCode'));
        if (codes.some((other) => overlaps(box, other, rounding))) issue('error', t('Print.Overlap'));
        codes.push(box);
        const relative = { ...box, left: box.left - pos.left + plan.offsetX, top: box.top - pos.top + plan.offsetY };
        if (overflow(relative, label, rounding).length) issue('warning', t('Print.OffLabel'));
      }
      for (const [edge, distance] of overflow(box, plan, rounding)) {
        const detail = t(code ? 'Print.CodeOverflow' : 'Print.ContentOverflow');
        issue(code ? 'error' : 'warning', `${detail} · ${t(edge)} ${distance.toFixed(2)} mm`);
      }
    };
    paper.querySelectorAll<HTMLElement>('.hiprint-printElement, .hiprint-paperNumber').forEach((el) => {
      if (el.style.display !== 'none') check(el, false);
    });
    paper.querySelectorAll('svg, img[data-code]').forEach((el) => check(el, true));
    if (overflow({ ...label, ...pos }, plan, rounding).length) notice.warning ||= t('Print.Edge');
    if (paper.querySelector('img:not([data-code]), [style*="rotate"]')) notice.warning ||= t('Print.Complex');
  }
  return notice;
}

function fitPreview(frame: HTMLIFrameElement, sheet: HTMLElement, job: Job, label: Paper, signal: AbortSignal) {
  const doc = sheet.ownerDocument;
  const { plan } = job;
  const guides = (job.guides ? Array.from(sheet.children) : []).map((paper, i) => {
    const guide = doc.createElement('div');
    guide.className = 'guide' + (paper.hasAttribute('data-risk') ? ' risk' : '');
    const pos = plan.position(i);
    doc.body.append(guide);
    return { guide, left: pos.left - plan.offsetX, top: pos.top - plan.offsetY };
  });
  doc.body.className = 'preview';
  // 微型二维码在原尺寸下仅十几个像素，先取整再放大会明显偏移。
  // 纯二维码放大时按预览尺寸布局，含文字的标签和单据保留原排版以免重新换行。
  const elements = Array.from(sheet.querySelectorAll('.hiprint-printElement'));
  const qrOnly =
    'zoom' in sheet.style &&
    elements.length > 0 &&
    elements.every((el) => !el.textContent?.trim() && el.querySelector('.hiqrcode_imgcode > svg'));
  const resize = () => {
    const zoom = Math.min((frame.clientWidth - 38) / plan.width, (frame.clientHeight - 38) / plan.height) / pxPerMm;
    if (zoom <= 0) return;
    const useZoom = qrOnly && zoom > 1;
    sheet.style.setProperty('zoom', useZoom ? String(zoom) : '');
    sheet.style.transform = useZoom ? '' : `scale(${zoom})`;
    sheet.style.setProperty('--line', `${1 / zoom}px`);
    const rect = sheet.getBoundingClientRect();
    for (const { guide, left, top } of guides) {
      Object.assign(guide.style, {
        left: `${rect.left + left * zoom * pxPerMm}px`,
        top: `${rect.top + top * zoom * pxPerMm}px`,
        width: `${label.width * zoom}mm`,
        height: `${label.height * zoom}mm`,
      });
    }
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(frame);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}

export async function drawSheets(
  frame: HTMLIFrameElement,
  job: Job,
  label: Paper,
  render: ReturnType<typeof labelRenderer>,
  { page, signal, t, colors, groupIndex = 0, ids, onSheet }: RenderOptions,
): Promise<Notice> {
  const { plan, rows } = job;
  const doc = frame.contentDocument;
  if (!doc) throw new Error(t('Print.Unavailable'));
  if (!groupIndex) initialize(doc, plan, colors);
  const pageName = 'printerGroup' + groupIndex;
  if (!onSheet) {
    const rule = doc.createElement('style');
    rule.textContent = `@page ${pageName} { size: ${plan.width}mm ${plan.height}mm; margin: 0; }`;
    doc.head.append(rule);
  }
  const preview = page !== undefined;
  const result: Notice = {};
  let lastYield = performance.now();
  for (let n = 0; n < (preview ? 1 : job.pages); n++) {
    const sheet = doc.createElement('div');
    sheet.className = 'sheet';
    if (!onSheet) sheet.style.setProperty('page', pageName);
    sheet.style.width = plan.width + 'mm';
    sheet.style.height = plan.height + 'mm';
    const physical = page ?? n;
    const { start, end } = job.documents ? { start: physical, end: physical + 1 } : pageRange(job, physical);
    for (let i = start; i < end; i++) {
      signal.throwIfAborted();
      const { left, top } = plan.position(i);
      let paper: HTMLElement;
      const entry = job.documents?.[i % job.documents.length];
      try {
        paper = await render(entry?.row ?? rows[i % rows.length], i, groupIndex, entry?.subpage);
      } catch (error) {
        const index = entry ? rows.indexOf(entry.row) : i % rows.length;
        throw new Error(recordLabel(ids?.[index], i, t) + ' · ' + error.message);
      }
      signal.throwIfAborted();
      paper.dataset.index = String(i);
      Object.assign(paper.style, {
        width: `${label.width}mm`,
        height: `${label.height}mm`,
        left: `${left}mm`,
        top: `${top}mm`,
        overflow: 'visible',
        pageBreakAfter: 'auto',
      });
      sheet.append(paper);
      // 单张码图的耗时差异大，按时间让出主线程，翻页或关闭时也可及时中断。
      if (performance.now() - lastYield >= 16 && i + 1 < (preview ? end : job.count)) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
    signal.throwIfAborted();
    doc.body.append(sheet);
    await Promise.all(Array.from(sheet.querySelectorAll('img'), (image) => image.decode()));
    await doc.fonts.ready;
    signal.throwIfAborted();
    const { error, warning } = inspectSheet(sheet, plan, label, t);
    result.error ||= error;
    result.warning ||= warning;
    if (result.error && !preview) break;
    if (preview) fitPreview(frame, sheet, job, label, signal);
    else if (onSheet) {
      // 助手接收独立文档，完成测量后释放这一页的 DOM。整批校验通过前不会发送。
      onSheet(sheet, plan, groupIndex);
      sheet.remove();
    }
  }
  return result;
}

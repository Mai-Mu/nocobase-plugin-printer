import printCss from '../engine/print-css';
import type { Id } from '../../common/contracts';
import { preparePreview } from '../engine/template';
import { applyCounters } from '../engine/element-view';
import { pageNumberText, renderPanel } from '../engine/page-derive';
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
    .sheet .print-paper { position: absolute; overflow: visible;
      page-break-after: auto; margin: 0; padding: 0; border: none; }
    /* Chrome 打印时会把 SVG 视口边界分别取整，部分列会少近一个像素。预览和打印都只按整张纸裁切。 */
    .print-matrix > svg { display: block; overflow: visible; }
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
      .preview .print-matrix > svg { shape-rendering: crispEdges; }
      .guide { position: absolute; pointer-events: none; box-sizing: border-box;
        outline: 1px dashed ${colors.accent}; outline-offset: -1px; opacity: .65; }
      .guide.risk { outline: 2px solid ${colors.danger}; outline-offset: -2px; opacity: 1; }
    }`;
  doc.head.replaceChildren(style);
  doc.body.className = '';
  doc.body.replaceChildren();
}

// 按记录缓存排版结果，整套预览、分页计数和实际打印共享同一份脚本执行结果。
export function labelRenderer(panel: any, t: Translate, { documentMode = false, business = false } = {}) {
  const cache = new WeakMap<Row, Promise<HTMLElement[]>>();
  async function layout(data: Row) {
    const prepared = await preparePreview({ boards: [renderPanel(panel, documentMode)] }, data, t, business);
    const papers = await renderLabel(prepared.template.boards[0], prepared.data, t);
    if (!papers.length || (!documentMode && papers.length !== 1)) throw new Error(t('Print.MultiplePages'));
    return papers;
  }
  function pages(data: Row) {
    if (!cache.has(data))
      cache.set(
        data,
        layout(data).catch((err) => {
          cache.delete(data);
          throw err;
        }),
      );
    return cache.get(data);
  }
  async function render(data: Row, _index: number, _groupIndex = 0, subpage = 0) {
    const paper = (await pages(data))[subpage];
    if (business && !documentMode) cache.delete(data);
    return paper.cloneNode(true) as HTMLElement;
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
      const mark = paper.querySelector<HTMLElement>('.print-page-number');
      if (!mark && !paper.querySelector('[data-counter]')) return paper;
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
      applyCounters(paper, offset + subpage + 1, total);
      if (mark) mark.textContent = pageNumberText(panels[index].paperNumberFormat, offset + subpage + 1, total);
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
  for (const paper of Array.from(sheet.querySelectorAll<HTMLElement>('.print-paper'))) {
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
    paper.querySelectorAll<HTMLElement>('.print-element, .print-page-number').forEach((el) => {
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
  const elements = Array.from(sheet.querySelectorAll('.print-element'));
  const qrOnly =
    'zoom' in sheet.style &&
    elements.length > 0 &&
    elements.every((el) => !el.textContent?.trim() && el.querySelector('.print-matrix > svg'));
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

// 跨文档移动时 Chromium 可能取消原解码请求。只在失败时用目标文档重建该图片。
// 损坏的位图仍须阻止输出，不能把空白图当作成功。
export async function decodeImages(root: HTMLElement, t: Translate) {
  await Promise.all(
    Array.from(root.querySelectorAll('img'), async (image) => {
      try {
        await image.decode();
      } catch {
        const copy = image.ownerDocument.importNode(image, false);
        image.replaceWith(copy);
        try {
          await copy.decode();
        } catch {
          throw new Error(t('Print.InvalidImage'));
        }
      }
    }),
  );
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
    await decodeImages(sheet, t);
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

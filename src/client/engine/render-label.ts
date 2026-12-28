import printCss from './print-css';
import { tablePaginator } from './table-pages';
import { applyCounters, applyPosition, elementNode, pt, watermark, type PreparedItem, type T } from './element-view';
import { pageNumberStyle, pageNumberText } from './page-derive';
import type { Options } from '../../common/design-model';
import { renderLimits } from '../../common/render';

function visible(item: PreparedItem, page: number, count: number) {
  const match = (rule: string) =>
    rule === 'all' ||
    (rule === 'first' && page === 1) ||
    (rule === 'last' && page === count) ||
    (rule === 'odd' && page % 2 === 1) ||
    (rule === 'even' && page % 2 === 0);
  return (!item.options.showInPage || match(item.options.showInPage)) && !match(item.options.unShowInPage);
}

// 保留设计高度作为最小高度。按完整 Unicode 字符测量，不在代理对中间断开。
function paragraphs(item: PreparedItem, mount: HTMLElement, t: T) {
  const source = item.options.leftSpaceRemoved ? (item.value || '').replace(/^[ \t]+/gm, '') : item.value || '';
  const chars = Array.from(source);
  let cursor = 0;
  return (space: number, canRetry: boolean) => {
    const node = elementNode(mount.ownerDocument, item, t);
    const span = node.querySelector<HTMLElement>('.print-text-content');
    node.style.height = 'auto';
    node.style.position = 'relative';
    if (cursor) span.style.textIndent = '0pt';
    mount.append(node);
    try {
      const measure = (to: number) => {
        span.textContent = chars.slice(cursor, to).join('');
        return node.getBoundingClientRect().height * 0.75;
      };
      // 先指数探测本页可能容纳的文本量，避免每一页都排版全部剩余内容。
      let end = Math.min(chars.length, cursor + 256);
      while (end < chars.length && measure(end) <= space + 0.01)
        end = Math.min(chars.length, cursor + (end - cursor) * 2);
      if (measure(end) > space + 0.01) {
        let low = cursor,
          high = end;
        while (high - low > 1) {
          const mid = (low + high) >> 1;
          if (measure(mid) <= space + 0.01) low = mid;
          else high = mid;
        }
        end = low;
      }
      if (end === cursor && cursor < chars.length) {
        if (canRetry) return;
        throw new Error(t('Print.RowTooTall'));
      }
      const height = Math.max(measure(end), Math.min(item.options.height, space));
      node.style.height = pt(height);
      cursor = end;
      return { node, height, done: end === chars.length };
    } finally {
      node.remove();
    }
  };
}

type PreparedBoard = Options & { width: number; height: number; items: PreparedItem[] };
function paginatePage(panel: PreparedBoard, data: Options, t: T, mount: HTMLElement, expectedLast?: number) {
  const doc = mount.ownerDocument;
  const pages: HTMLElement[] = [];
  const split = panel.panelPageRule !== 'none';
  const top = split ? (panel.paperHeader ?? 0) : 0;
  const bottom = split ? (panel.paperFooter ?? (panel.height * 72) / 25.4) : Infinity;
  function limit(page: number) {
    if (!split) return Infinity;
    return (
      (page === expectedLast ? panel.lastPaperFooter : undefined) ??
      (page === 1 ? panel.firstPaperFooter : undefined) ??
      (page % 2 ? panel.oddPaperFooter : panel.evenPaperFooter) ??
      bottom
    );
  }
  function addPage() {
    if (pages.length >= renderLimits.pages) throw new Error(t('Export.PageLimit'));
    const page = doc.createElement('div');
    page.className = 'print-paper';
    Object.assign(page.style, {
      width: panel.width + 'mm',
      height: panel.height + 'mm',
      ...(panel.rotate && { transform: 'rotate(' + panel.rotate + 'deg)' }),
    });
    pages.push(page);
  }
  addPage();
  const items = panel.items as PreparedItem[];
  const repeated: PreparedItem[] = [];
  const body: PreparedItem[] = [];
  const order = new Map(items.map((v, i) => [v.id, i]));
  const insert = (page: HTMLElement, node: HTMLElement, item: PreparedItem, x: number, y: number) => {
    applyPosition(node, item, x + panel.leftOffset, y + panel.topOffset);
    page.append(node);
  };
  for (const item of items) {
    const o = item.options;
    if (o.showInPage === 'none') continue;
    const repeat = item.region
      ? item.region !== 'body'
      : o.top < top ||
        o.top >= bottom ||
        (!item.tableData && item.type !== 'longText' && (!!o.showInPage || !!o.unShowInPage));
    if ((split || panel.flow) && repeat) repeated.push(item);
    else body.push(item);
  }
  if (split && !panel.flow && !panel.layout) body.sort((a, b) => a.options.top - b.options.top);
  // 坐标页只移动位于动态块设计底边之后的元素，保持相邻列与重叠元素原来的相对位置。
  let anchor = top,
    physical = top,
    anchorPage = 1;
  let columnX = 0,
    rowBottom = top;
  for (const item of body) {
    const o = item.options;
    let x = o.left;
    let y = o.top;
    if (panel.layout?.direction === 'row') {
      if (columnX && columnX + o.width > (panel.width * 72) / 25.4) {
        columnX = 0;
        physical = rowBottom + ((panel.layout.rowGap || 0) * 72) / 25.4;
      }
      x = columnX;
      y = physical;
      columnX += o.width + ((panel.layout.columnGap || 0) * 72) / 25.4;
    } else if (panel.layout?.direction === 'column') y = physical;
    else if (panel.flow) y = physical + Math.max(0, o.top - anchor);
    else if (split && y >= anchor) y = physical + y - anchor;
    // 文档中无额外空间时移到完整正文区。显式换页不会在空白首页前再插一张空纸。
    const force = o.pageBreak && pages[pages.length - 1].childElementCount > 0;
    if (
      split &&
      (force ||
        y >= limit(pages.length) ||
        (!item.tableData && item.type !== 'longText' && y + o.height > limit(pages.length) + 0.01 && y > top))
    ) {
      addPage();
      y = top;
      columnX = 0;
      rowBottom = top;
      if (panel.layout?.direction === 'row') {
        x = 0;
        columnX = o.width + ((panel.layout.columnGap || 0) * 72) / 25.4;
      }
    }
    const next = item.tableData
      ? tablePaginator(item as any, data[o.field], mount, t)
      : item.type === 'longText' && split
        ? paragraphs(item, mount, t)
        : undefined;
    let finalBottom = y + o.height;
    if (next) {
      let retried = false;
      for (;;) {
        const space = limit(pages.length) - y;
        const canRetry = !retried && split && (y > top || limit(pages.length + 1) > limit(pages.length));
        const part = next(space, canRetry);
        if (part) {
          insert(pages[pages.length - 1], part.node, item, x, y);
          finalBottom = y + part.height;
          if (part.done) break;
          if (!split) throw new Error(t('Print.MultiplePages'));
          retried = false;
        } else retried = true;
        addPage();
        y = top;
      }
    } else {
      if (split && finalBottom > limit(pages.length) + 0.01) throw new Error(item.id + ' · ' + t('Print.RowTooTall'));
      insert(pages[pages.length - 1], elementNode(doc, item, t), item, x, y);
    }
    if (panel.layout?.direction === 'row') rowBottom = Math.max(rowBottom, finalBottom);
    else if (next || panel.flow || panel.layout || pages.length !== anchorPage) {
      physical = finalBottom + ((panel.layout?.rowGap || 0) * 72) / 25.4;
      anchor = o.top + o.height;
      anchorPage = pages.length;
    }
  }
  if (split && panel.panelPaperRule && pages.length % 2 !== (panel.panelPaperRule === 'odd' ? 1 : 0)) addPage();

  const stamp = new Date();
  for (const [index, page] of pages.entries()) {
    for (const item of repeated) {
      const o = item.options;
      if (!visible(item, index + 1, pages.length)) continue;
      if (item.tableData) {
        const part = tablePaginator(item as any, data[o.field], mount, t)(Infinity, false);
        if (!part?.done) throw new Error(item.id + ' · ' + t('Print.MultiplePages'));
        insert(page, part.node, item, o.left, o.top);
      } else insert(page, elementNode(doc, item, t), item, o.left, o.top);
    }
    const ordered = Array.from(page.children) as HTMLElement[];
    ordered.sort((a, b) => order.get(a.dataset.elementId) - order.get(b.dataset.elementId));
    for (const node of ordered) {
      if (!visible(items[order.get(node.dataset.elementId)], index + 1, pages.length)) node.remove();
      else page.append(node);
    }
    applyCounters(page, index + 1, pages.length);
    if (!panel.paperNumberDisabled) {
      const number = doc.createElement('span');
      number.className = 'print-page-number';
      number.textContent = pageNumberText(panel.paperNumberFormat, index + 1, pages.length);
      Object.assign(number.style, pageNumberStyle(panel));
      page.append(number);
    }
    watermark(page, panel, stamp);
  }
  return pages;
}

// 只有动态内容需要连接到文档中测量。Shadow DOM 隔离业务系统主题，不执行其他脚本。
export async function renderLabel(panel: PreparedBoard, data: Options, t: T = (key) => key): Promise<HTMLElement[]> {
  const dynamic = panel.items.some((item: PreparedItem) => item.tableData || item.type === 'longText');
  const mount = document.createElement('div');
  const holder = document.createElement('div');
  try {
    if (dynamic) {
      holder.setAttribute('aria-hidden', 'true');
      holder.style.cssText = 'all:initial;position:fixed;top:0;left:-100000px;visibility:hidden;pointer-events:none';
      const root = holder.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = printCss;
      mount.className = 'print-paper';
      mount.style.width = panel.width + 'mm';
      root.append(style, mount);
      document.body.append(holder);
      await document.fonts.ready;
    }
    let pages = paginatePage(panel, data, t, mount);
    if (panel.lastPaperFooter != null && panel.panelPageRule !== 'none') {
      const count = pages.length;
      pages = paginatePage(panel, data, t, mount, count);
      if (count !== pages.length) {
        // 最后一页保留区导致新开一页时，之前的留白仍然有效，不能在两种页数间反复重排。
        const conservative = Math.min(panel.paperFooter ?? (panel.height * 72) / 25.4, panel.lastPaperFooter);
        pages = paginatePage(
          {
            ...panel,
            paperFooter: conservative,
            firstPaperFooter: Math.min(panel.firstPaperFooter ?? conservative, conservative),
            oddPaperFooter: Math.min(panel.oddPaperFooter ?? conservative, conservative),
            evenPaperFooter: Math.min(panel.evenPaperFooter ?? conservative, conservative),
          },
          data,
          t,
          mount,
        );
      }
    }
    return pages;
  } finally {
    holder.remove();
  }
}

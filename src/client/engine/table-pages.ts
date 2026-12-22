import Decimal from 'decimal.js';
import type { MatrixGraphic } from './matrix-derive';
import { codeCaptionHeight, paintMatrix } from './matrix-view';
import { cellBorders, cellStyle, effectiveEdges, outerBorders } from './paper-style';

type Translate = (key: string) => string;
type Column = Record<string, any>;
type Row = Record<string, any>;
type TableData = {
  rawRows: Row[];
  styles: Row[];
  matrices: Record<string, MatrixGraphic>[];
  summaryTexts: Record<string, string>;
  subtotal: boolean;
};
type Definition = {
  options: Record<string, any>;
  printElementType: { type: string; columns?: Column[][]; groupFields?: string[] };
  tableData?: TableData;
  matrix?: MatrixGraphic;
};

// 汇总使用经过整表函数处理、尚未做单元格格式化的值。用十进制处理数量、金额和数字字符串。
export function summaryValue(column: Column, rows: Row[], t: Translate) {
  const { columnId, tableSummary: mode, tableSummaryNumFormat: precision } = column;
  if (!mode) return '';
  if (mode === 'text') return column.tableSummaryText || '';
  if (mode === 'count') return String(rows.length);
  let n = 0;
  let total = new Decimal(0);
  for (const row of rows) {
    const value = row[columnId];
    if (value == null || String(value).trim() === '') continue;
    if (!['string', 'number'].includes(typeof value) || !Number.isFinite(Number(value)))
      throw new Error((column.title || columnId) + ' · ' + t('Column.InvalidNumber'));
    const num = new Decimal(String(value).trim());
    if (mode === 'min') total = n ? Decimal.min(total, num) : num;
    else if (mode === 'max') total = n ? Decimal.max(total, num) : num;
    else total = total.plus(num);
    n++;
  }
  if (!n && mode !== 'sum') return '';
  if (mode === 'avg') total = total.div(n);
  return precision === undefined ? total.toString() : total.toFixed(Number(precision));
}

function prepareTablePages(element: any, definition: Definition, t: Translate) {
  const { options: o, tableData, printElementType } = definition;
  const { rawRows, styles, subtotal } = tableData;
  const columns = printElementType.columns.flat().filter((col) => col.checked);
  const byId = new Map(columns.map((col) => [col.columnId, col]));
  const edges = effectiveEdges(o, 'table');
  const sourceIndex = new WeakMap<HTMLTableRowElement, number>();
  let orderedRows = rawRows;
  let rows: HTMLTableRowElement[];
  let leaves: Column[];
  let start = 0;
  let printedHeader = false;

  function styleRow(
    row: HTMLTableRowElement,
    header: boolean,
    index: number,
    first: boolean,
    last: boolean,
    divider = false,
  ) {
    const cells = Array.from(row.cells);
    if (o.borderEdges) row.style.border = 'none';
    cells.forEach((cell, i) => {
      const id = cell.getAttribute(header ? 'column-id' : 'field');
      const col = byId.get(id) || leaves[i] || {};
      const custom = !header && index >= 0 ? styles[index]?.[id] : undefined;
      Object.assign(cell.style, cellStyle(o, header, col, custom));
      const graphic = !header && index >= 0 && tableData.matrices[index]?.[id];
      if (graphic && !cell.querySelector('svg[data-code="datamatrix"]')) {
        paintMatrix(cell, graphic, col.tableColumnHeight || 20, col.showCodeTitle, cell.style.color);
      }
      if (index < 0 && !header) {
        cell.style.fontWeight = 'bold';
        cell.style.textAlign = col.tableSummaryAlign || col.align || o.textAlign || 'left';
      }
      if (o.borderEdges) {
        Object.assign(cell.style, cellBorders(edges, i === 0, i === cells.length - 1, first, last, divider));
      }
      if (!header && index >= 0 && (col.tableTextType === 'qrcode' || col.tableTextType === 'barcode')) {
        const svg = cell.querySelector('svg');
        if (!svg || !svg.childElementCount)
          throw new Error(t('Print.DetailRow') + ' ' + (index + 1) + ' · ' + col.title + ' · ' + t('Print.BadCode'));
        if (col.tableTextType === 'barcode') svg.style.height = (col.tableColumnHeight || 30) + 'pt';
      }
      if (!header && col.tableTextType === 'image') {
        const img = cell.querySelector('img');
        if (img) {
          img.style.height = (col.tableColumnHeight || 50) + 'pt';
          img.style.objectFit = 'contain';
        }
      }
      if (custom) {
        if (custom.borderWidth != null) cell.style.borderWidth = custom.borderWidth + 'pt';
        if (custom.borderStyle) cell.style.borderStyle = custom.borderStyle;
        if (custom.borderColor) cell.style.borderColor = custom.borderColor;
      }
    });
  }

  function addSummary(table: HTMLTableElement, end: number) {
    table.deleteTFoot();
    if (!end || !leaves.some((c) => c.tableSummary) || o.tableFooterRepeat === 'no') return;
    const final = end === rows.length;
    function append(label: string, data: Row[], overall: boolean) {
      const tr = table.createTFoot().insertRow();
      tr.dataset.summary = overall ? 'total' : 'subtotal';
      tr.className = 'hiprint-printElement-tableTarget-border-all hiprint-printElement-tableTarget-border-td-all';
      for (const [i, col] of leaves.entries()) {
        const cell = tr.insertCell();
        cell.setAttribute('field', col.columnId);
        // HiPrint 的列配置已经转义过，DOM 文本节点要使用原始文本，不能再次转义。
        const text = tableData.summaryTexts[col.columnId] ?? summaryValue(col, data, t);
        if (i) cell.textContent = text;
        else if (col.tableSummary === 'text') cell.textContent = overall && text ? text : label;
        else cell.textContent = [label, text].filter(Boolean).join(' ');
      }
      styleRow(tr, false, -1, false, overall || !final);
    }
    if (subtotal) append(t('Print.Subtotal'), orderedRows.slice(start, end), false);
    if (final) append(t('Print.GrandTotal'), rawRows, true);
  }

  function setUpTable(table: HTMLTableElement, showHeader: boolean) {
    table.tBodies[0].replaceChildren();
    table.deleteTFoot();
    Object.assign(table.style, { tableLayout: 'fixed', borderCollapse: 'collapse', width: '100%', padding: '0' });
    if (o.borderEdges) table.style.border = 'none';
    // 隐藏或不重复表头时仍保持相同列宽，避免续页按内容重排。
    if (!table.querySelector('colgroup') && leaves.length) {
      const group = table.ownerDocument.createElement('colgroup');
      const sum = leaves.reduce((v, c) => v + (c.width || 100), 0);
      for (const column of leaves) {
        const col = table.ownerDocument.createElement('col');
        col.style.width = ((column.width || 100) * 100) / sum + '%';
        group.append(col);
      }
      table.prepend(group);
    }
    if (!showHeader) table.deleteTHead();
    const heads = Array.from(table.tHead?.rows || []);
    heads.forEach((tr, i) =>
      styleRow(tr, true, -1, !i, !rows.length && i === heads.length - 1, i === heads.length - 1),
    );
  }

  // HiPrint 仍负责纸张、页眉页脚、页码与后续元素定位。每个任务在自己的临时容器里按最终样式量整行。
  element.getRowsInSpecificHeight = function (data, space, target, source, pageIndex) {
    if (!rows) {
      rows = Array.from((source[0] as HTMLTableElement).tBodies[0].rows);
      // 分组会重排 HiPrint 的行。表格样式、原始数值与错误提示仍要指向同一条原始明细。
      const grouped = printElementType.groupFields?.length && source.find('tbody>tr');
      rows.forEach((tr, i) => sourceIndex.set(tr, grouped ? grouped.eq(i).data('rowData').printerRowIndex : i));
      if (grouped) orderedRows = rows.map((tr) => rawRows[sourceIndex.get(tr)]);
      leaves = rows.length
        ? Array.from(rows[0].cells, (cell, i) => byId.get(cell.getAttribute('field')) || columns[i] || {})
        : columns;
    }
    const page = target.clone();
    const wrapper: HTMLElement = page[0];
    target[0].parentElement.append(wrapper);
    Object.assign(wrapper.style, { padding: '0', border: 'none', background: 'transparent', height: 'auto' });
    const tables = Array.from(wrapper.querySelectorAll<HTMLTableElement>('table.hiprint-printElement-tableTarget'));
    const showHeader = o.tableHeaderRepeat !== 'none' && !(printedHeader && o.tableHeaderRepeat === 'first');
    for (const table of tables) setUpTable(table, showHeader);
    const measure = () =>
      Math.max(wrapper.getBoundingClientRect().height, ...tables.map((table) => table.getBoundingClientRect().height)) *
      0.75;
    const limit = element.panel.panelPageRule === 'none' ? Infinity : space;
    const overflow = () => measure() > limit + 0.01;
    const horizontal = o.gridColumnsDirection === 'horizontal';
    let end = start;
    let lastTable: HTMLTableElement;
    // 最后一条明细用外框线，其余用内部横线。汇总存在时外框移到汇总行。
    function finishRow(table: HTMLTableElement, last: boolean) {
      const body = table.tBodies[0];
      if (!body.rows.length || !o.borderEdges) return;
      const tr = body.rows[body.rows.length - 1];
      styleRow(tr, false, sourceIndex.get(tr) ?? -2, !table.tHead && body.rows.length === 1, last);
    }
    // 多栏也以当前纸页为单位，小计和合计仅追加到最后一个有数据的栏。
    for (let lane = 0; lane < tables.length && end < rows.length; ) {
      const table = tables[lane];
      const body = table.tBodies[0];
      if (o.maxRows && body.rows.length >= o.maxRows) {
        if (horizontal) break;
        lane++;
        continue;
      }
      if (lastTable?.tFoot) {
        lastTable.deleteTFoot();
        if (table !== lastTable) finishRow(lastTable, true);
      }
      finishRow(table, false);
      const tr = rows[end];
      body.append(tr);
      end++;
      addSummary(table, end);
      styleRow(tr, false, sourceIndex.get(tr), !table.tHead && body.rows.length === 1, !table.tFoot);
      if (overflow()) {
        tr.remove();
        end--;
        table.deleteTFoot();
        if (lastTable) {
          addSummary(lastTable, end);
          finishRow(lastTable, !lastTable.tFoot);
        }
        if (horizontal) break;
        lane++;
        continue;
      }
      lastTable = table;
      if (horizontal) lane = (lane + 1) % tables.length;
    }
    if ((end === start && start < rows.length) || overflow()) {
      page.remove();
      // 首张纸还要容纳标题和单据信息。仅允许向完整正文区重试一次。
      if (pageIndex === 0 && space < element.panel.paperFooter - element.panel.paperHeader) {
        return { target: undefined, length: 0, height: 0, isEnd: false };
      }
      const at = rows.length ? t('Print.DetailRow') + ' ' + (sourceIndex.get(rows[start]) + 1) : t('表头');
      throw new Error(at + ' · ' + t('Print.RowTooTall'));
    }
    if (o.autoCompletion && Number.isFinite(limit) && end === rows.length && leaves.length) {
      // 旧模板的补空行也在真实汇总行之前测量，不把空行加入统计。
      const empty = element.getEmptyRowTarget()[0] as HTMLTableRowElement;
      for (const table of tables) {
        const body = table.tBodies[0];
        while (empty && (!o.maxRows || body.rows.length < o.maxRows)) {
          const height = table.getBoundingClientRect().height;
          const blank = empty.cloneNode(true) as HTMLTableRowElement;
          finishRow(table, false);
          body.append(blank);
          styleRow(blank, false, -2, !table.tHead && body.rows.length === 1, !table.tFoot);
          if (overflow() || table.getBoundingClientRect().height <= height) {
            blank.remove();
            finishRow(table, !table.tFoot);
            break;
          }
        }
      }
    }
    const length = end - start;
    start = end;
    printedHeader = true;
    const height = measure();
    if (Number.isFinite(limit)) wrapper.dataset.layoutLimit = String(limit);
    return { target: page.detach(), length, height, isEnd: end === rows.length };
  };
}

export function configurePrintPanel(panel: any, definitions: Definition[], t: Translate) {
  for (const [i, element] of panel.printElements.entries()) {
    const def = definitions[i];
    if (!def) continue;
    if (def.matrix) {
      const o = def.options;
      element.updateTargetText = (target) => {
        const content: HTMLElement = target[0].querySelector('.hiprint-printElement-text-content');
        const line = codeCaptionHeight(o);
        const height = (o.height ?? element.options.height) - line;
        if (!content || !(height > 0)) throw new Error(t('Print.MatrixHeight'));
        Object.assign(content.style, { display: 'flex', flexDirection: 'column' });
        paintMatrix(content, def.matrix, height, !o.hideTitle, o.color, line);
      };
    }
    if (def.tableData) {
      prepareTablePages(element, def, t);
      const render = element.getHtml;
      element.getHtml = function (...args) {
        try {
          return render.apply(this, args);
        } catch (error) {
          this.removeTempContainer();
          throw error;
        }
      };
    } else if (def.options.borderEdges) {
      const render = element.getHtml;
      const css = outerBorders(effectiveEdges(def.options, def.printElementType.type));
      element.getHtml = function (...args) {
        const pages = render.apply(this, args);
        for (const part of pages) if (part.target?.[0]) Object.assign(part.target[0].style, css);
        return pages;
      };
    }
  }
}

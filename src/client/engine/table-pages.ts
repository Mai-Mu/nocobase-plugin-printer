import Decimal from 'decimal.js';
import { columnPlan } from '../../common/column-grid';
import type { MatrixGraphic } from './matrix-derive';
import { paintCode } from './code-view';
import { cellBorders, cellStyle, effectiveEdges } from './paper-style';

type Translate = (key: string) => string;
type Column = Record<string, any>;
type Row = Record<string, any>;
export type TableDefinition = {
  options: Record<string, any>;
  columns: Column[][];
  groupFields?: string[];
  tableData: {
    order: number[];
    rawRows: Row[];
    styles: Row[];
    matrices: Record<string, MatrixGraphic>[];
    summaryTexts: Record<string, string>;
    subtotal: boolean;
  };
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

// 按表头的行列跨度找最底层数据列。跨行的左侧标题仍然只占一列。
export function columnGrid(rows: Column[][]) {
  return columnPlan<Column>(rows.map((row) => row.filter((c) => c.checked !== false)));
}

export function tablePaginator(definition: TableDefinition, data: Row[], mount: HTMLElement, t: Translate) {
  const { options: o, tableData, groupFields = [] } = definition;
  const { rawRows, styles, subtotal } = tableData;
  const { heads, leaves } = columnGrid(definition.columns);
  if (!leaves.length) throw new Error(t('Template.Columns'));
  const order = tableData.order;
  const orderedRows = order.map((i) => rawRows[i]);
  const byId = new Map(heads.flat().map((c) => [c.columnId, c]));
  const edges = effectiveEdges(o, 'table');
  const sourceIndex = new WeakMap<HTMLTableRowElement, number>();
  const doc = mount.ownerDocument;
  const lanes = o.gridColumns || 1;
  const gap = o.gridColumnsGutter ?? 0;
  if ((lanes - 1) * gap >= o.width) throw new Error(t('Template.Columns'));
  let start = 0;
  let printedHeader = false;

  function styleRow(
    tr: HTMLTableRowElement,
    header: boolean,
    index: number,
    first: boolean,
    last: boolean,
    divider = false,
  ) {
    Array.from(tr.cells).forEach((cell, i) => {
      const id = cell.dataset.column;
      const col = byId.get(id) || leaves[i] || {};
      const custom = !header && index >= 0 ? styles[index]?.[id] : undefined;
      Object.assign(
        cell.style,
        cellStyle(o, header, col, custom),
        cellBorders(edges, i === 0, i === tr.cells.length - 1, first, last, divider),
      );
      if (index === -1 && !header) {
        cell.style.fontWeight = 'bold';
        cell.style.textAlign = col.tableSummaryAlign || col.align || o.textAlign || 'left';
      }
      if (custom) {
        if (custom.borderWidth != null) cell.style.borderWidth = custom.borderWidth + 'pt';
        if (custom.borderStyle) cell.style.borderStyle = custom.borderStyle;
        if (custom.borderColor) cell.style.borderColor = custom.borderColor;
      }
    });
  }
  function createTable(show: boolean) {
    const table = doc.createElement('table');
    table.className = 'print-table';
    Object.assign(table.style, {
      width: '100%',
      tableLayout: 'fixed',
      borderCollapse: 'collapse',
      borderSpacing: '0',
      padding: '0',
    });
    const group = doc.createElement('colgroup');
    const sum = leaves.reduce((s, c) => s + (c.width || 100), 0);
    for (const c of leaves) {
      const col = doc.createElement('col');
      col.style.width = ((c.width || 100) * 100) / sum + '%';
      group.append(col);
    }
    table.append(group);
    if (show)
      heads.forEach((row, r) => {
        const tr = table.createTHead().insertRow();
        for (const c of row) {
          const th = doc.createElement('th');
          th.dataset.column = c.columnId;
          th.textContent = c.title;
          if (c.rowspan) th.rowSpan = c.rowspan;
          if (c.colspan) th.colSpan = c.colspan;
          tr.append(th);
        }
        styleRow(tr, true, -1, !r, !data.length && r === heads.length - 1, r === heads.length - 1);
      });
    table.createTBody();
    return table;
  }
  function rowAt(pos: number) {
    const tr = doc.createElement('tr');
    const index = pos === -1 ? -2 : order[pos];
    sourceIndex.set(tr, index);
    for (const col of leaves) {
      const cell = tr.insertCell();
      const id = col.columnId;
      cell.dataset.column = id;
      if (index < 0) continue;
      const value = data[index][id] ?? '';
      const style = styles[index]?.[id];
      try {
        if (col.tableTextType === 'barcode' || col.tableTextType === 'qrcode') {
          const bar = col.tableTextType === 'barcode';
          const inner = doc.createElement('div');
          cell.append(inner);
          paintCode(
            inner,
            col.tableTextType,
            value,
            {
              height: col.tableColumnHeight || (bar ? 30 : 20),
              barcodeMode: col.tableBarcodeMode || 'CODE128A',
              qrCodeLevel: col.tableQRCodeLevel,
              hideTitle: !col.showCodeTitle,
              color: style?.color || o.color,
              lineHeight: style?.lineHeight || o.lineHeight,
              fontSize: style?.fontSize || o.fontSize,
            },
            t,
            tableData.matrices[index]?.[id],
            true,
          );
        } else if (col.tableTextType === 'image' && value) {
          const img = doc.createElement('img');
          img.src = value;
          Object.assign(img.style, {
            height: (col.tableColumnHeight || 50) + 'pt',
            width: '100%',
            objectFit: 'contain',
          });
          cell.append(img);
        } else cell.textContent = value;
      } catch (err) {
        throw new Error(t('Print.DetailRow') + ' ' + (index + 1) + ' · ' + (col.title || id) + ' · ' + err.message);
      }
    }
    return tr;
  }

  // 只在同页、同栏、同组内合并相邻分组单元格。保留全部数据行，避免影响取值与小计。
  function mergeGroups(table: HTMLTableElement) {
    if (!o.rowsColumnsMergeClean || !groupFields.length) return;
    let previous: string;
    const anchors = new Map<string, HTMLTableCellElement>();
    for (const row of Array.from(table.tBodies[0].rows)) {
      const index = sourceIndex.get(row);
      if (index == null || index < 0) continue;
      const key = JSON.stringify(groupFields.map((id) => data[index][id]));
      if (previous !== key) {
        anchors.clear();
        previous = key;
      }
      for (const cell of Array.from(row.cells)) {
        const id = cell.dataset.column;
        if (!groupFields.includes(id)) continue;
        const first = anchors.get(id);
        if (!first) {
          anchors.set(id, cell);
          continue;
        }
        first.rowSpan++;
        first.style.borderBottom = cell.style.borderBottom;
        cell.remove();
      }
    }
  }

  function summary(table: HTMLTableElement, end: number) {
    table.deleteTFoot();
    if (!end || !leaves.some((c) => c.tableSummary) || (!subtotal && o.tableFooterRepeat === 'no')) return;
    const final = end === order.length && o.tableFooterRepeat !== 'no';
    function append(label: string, rows: Row[], overall: boolean) {
      const tr = table.createTFoot().insertRow();
      tr.dataset.summary = overall ? 'total' : 'subtotal';
      for (let i = 0; i < leaves.length; i++) {
        const col = leaves[i];
        const cell = tr.insertCell();
        cell.dataset.column = col.columnId;
        const text = tableData.summaryTexts[col.columnId] ?? summaryValue(col, rows, t);
        if (i || col.tableSummaryTitle === false) cell.textContent = text;
        else if (col.tableSummary === 'text') cell.textContent = overall && text ? text : label;
        else cell.textContent = [label, text].filter(Boolean).join(' ');
        if (col.tableSummaryColspan > 1) {
          cell.colSpan = Math.min(col.tableSummaryColspan, leaves.length - i);
          i += cell.colSpan - 1;
        }
      }
      styleRow(tr, false, -1, false, overall || !final);
    }
    if (subtotal) append(t('Print.Subtotal'), orderedRows.slice(start, end), false);
    if (final) append(t('Print.GrandTotal'), rawRows, true);
  }

  // 所有量高在隔离的纸面样式下完成。候选行和汇总一起测量，放不下时回滚，续页重新尝试。
  return function next(space: number, canRetry: boolean) {
    const frame = doc.createElement('div');
    frame.className = 'print-element print-element-table';
    Object.assign(frame.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(' + lanes + ',minmax(0,1fr))',
      columnGap: gap + 'pt',
      alignItems: 'start',
      width: o.width + 'pt',
      height: 'auto',
      position: 'relative',
    });
    const showHeader = o.tableHeaderRepeat !== 'none' && !(o.tableHeaderRepeat === 'first' && printedHeader);
    const tables = Array.from({ length: lanes }, () => createTable(showHeader));
    frame.append(...tables);
    mount.append(frame);
    const measure = () =>
      Math.max(frame.getBoundingClientRect().height, ...tables.map((table) => table.getBoundingClientRect().height)) *
      0.75;
    const overflow = () => measure() > space + 0.01;
    const horizontal = o.gridColumnsDirection === 'horizontal';
    let end = start;
    let lastTable: HTMLTableElement;
    function finish(table: HTMLTableElement, last: boolean) {
      const body = table.tBodies[0];
      if (!body.rows.length) return;
      const tr = body.rows[body.rows.length - 1];
      styleRow(tr, false, sourceIndex.get(tr) ?? -2, !table.tHead && body.rows.length === 1, last);
    }
    try {
      for (let lane = 0; lane < lanes && end < order.length; ) {
        const table = tables[lane];
        const body = table.tBodies[0];
        if (o.maxRows && body.rows.length >= o.maxRows) {
          if (horizontal) break;
          lane++;
          continue;
        }
        if (lastTable?.tFoot) {
          lastTable.deleteTFoot();
          if (lastTable !== table) finish(lastTable, true);
        }
        finish(table, false);
        const tr = rowAt(end);
        body.append(tr);
        end++;
        summary(table, end);
        styleRow(tr, false, sourceIndex.get(tr), !table.tHead && body.rows.length === 1, !table.tFoot);
        if (overflow()) {
          tr.remove();
          end--;
          table.deleteTFoot();
          finish(table, true);
          if (lastTable) {
            summary(lastTable, end);
            finish(lastTable, !lastTable.tFoot);
          }
          if (horizontal) break;
          lane++;
          continue;
        }
        lastTable = table;
        if (horizontal) lane = (lane + 1) % lanes;
      }
      if ((end === start && start < order.length) || overflow()) {
        if (canRetry) return;
        const where = start < order.length ? t('Print.DetailRow') + ' ' + (order[start] + 1) : t('表头');
        throw new Error(where + ' · ' + t('Print.RowTooTall'));
      }
      if (o.autoCompletion && Number.isFinite(space) && end === order.length) {
        for (const table of tables) {
          const body = table.tBodies[0];
          while (body.rows.length < (o.maxRows || 10000)) {
            const height = table.getBoundingClientRect().height;
            const empty = rowAt(-1);
            finish(table, false);
            body.append(empty);
            styleRow(empty, false, -2, !table.tHead && body.rows.length === 1, !table.tFoot);
            if (overflow() || table.getBoundingClientRect().height <= height) {
              empty.remove();
              finish(table, !table.tFoot);
              break;
            }
          }
        }
      }
      for (const table of tables) mergeGroups(table);
      start = end;
      printedHeader = true;
      if (Number.isFinite(space)) frame.dataset.layoutLimit = String(space);
      return { node: frame, height: measure(), done: end === order.length };
    } finally {
      frame.remove();
    }
  };
}

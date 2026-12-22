import Decimal from 'decimal.js';

type Column = Record<string, any>;

export function sortableColumns(columns: Column[][]) {
  return columns
    .flat()
    .filter(
      (column) =>
        typeof column.field === 'string' &&
        column.field.trim() &&
        column.checked !== false &&
        column.checked !== 0 &&
        column.tableTextType !== 'sequence' &&
        column.tableTextType !== 'image',
    );
}

export function sortedColumn(columns: Column[]) {
  return columns.find((col) => col.tableSort === 'asc' || col.tableSort === 'desc');
}

function sortKey(value: unknown) {
  if (value == null || typeof value === 'object') return null;
  const text = String(value).trim();
  if (!text) return null;
  // 数据库的高精度数量通常是字符串，直接转成 Number 会丢失末位。
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? new Decimal(text) : text;
}

export function sortDetailRows<T>(rows: T[], columns: Column[][], read: (row: T, field: string) => unknown) {
  const column = sortedColumn(sortableColumns(columns));
  if (!column || rows.length < 2) return rows;
  const direction = column.tableSort === 'desc' ? -1 : 1;
  const collator = new Intl.Collator('zh-CN', { numeric: true });
  // 每行只取一次排序键。空值始终排在末尾，稳定排序保留同值明细的原顺序。
  return rows
    .map((row) => ({ row, key: sortKey(read(row, column.field)) }))
    .sort(({ key: a }, { key: b }) => {
      if (a === null || b === null) return Number(a === null) - Number(b === null);
      if (typeof a === 'string') return direction * (typeof b === 'string' ? collator.compare(a, b) : 1);
      return direction * (typeof b === 'string' ? -1 : a.comparedTo(b));
    })
    .map(({ row }) => row);
}

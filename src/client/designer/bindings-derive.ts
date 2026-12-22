import type { FieldNode } from '../../common/contracts';
import { readFormatParts } from '../../common/resolve';
import { findField } from '../fields-derive';

export function relativeFields(fields: FieldNode[], path: string) {
  return findField(fields, path)?.children ?? [];
}

export function parseParts(input: unknown) {
  try {
    const parts = readFormatParts({ dataType: 'format', format: input });
    return parts.length ? parts : undefined;
  } catch {
    // 尚未编辑的旧模板中可能是普通日期格式或未完成的 JSON，保留原文供用户修正。
  }
  return undefined;
}

export function activeParts(options: Record<string, any>) {
  return options.dataType === 'format' ? parseParts(options.format) : undefined;
}

// 保留原字段，关闭拼接时编辑器、预览及取数同时恢复单字段绑定。
export function sequencePatch(format?: string | Record<string, any>[]) {
  return { dataType: format == null ? undefined : 'format', format };
}

export function reorder<T>(items: T[], index: number, direction: number) {
  const next = [...items];
  const [item] = next.splice(index, 1);
  if (direction) next.splice(index + direction, 0, item);
  return next;
}

// 排序标记跟随选中列移动。切换排序列、恢复原顺序时清除旧标记。
export function setColumnSort(
  rows: Record<string, any>[][],
  selected?: Record<string, any>,
  direction: 'asc' | 'desc' = 'asc',
) {
  return rows.map((row) =>
    row.map((column) => {
      if (column === selected) return { ...column, tableSort: direction };
      if (column.tableSort === undefined) return column;
      const next = { ...column };
      delete next.tableSort;
      return next;
    }),
  );
}

// 记录最后一次自动生成的标题，兼容手改 JSON。没有标记的旧标题保守地按人工标题处理。
export function columnFieldPatch(column: Record<string, any>, field: string, label?: string) {
  if (String(column.title ?? '').trim() && column.title !== column.autoTitle) return { field };
  const title = label || field.split('.').pop() || '';
  return { field, title, autoTitle: title || undefined };
}

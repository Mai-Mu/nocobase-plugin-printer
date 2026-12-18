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

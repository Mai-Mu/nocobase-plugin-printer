import type { FieldNode } from '../../common/contracts';
import { readFormatParts } from '../../common/resolve';

export interface BindingNode {
  value: string;
  title: string;
  selectable: boolean;
  children?: BindingNode[];
}

// 一对多只作为表格的数据源。列字段从这一层重新计路径，不跨行展开。
export function bindingTree(fields: FieldNode[], table = false, parent = ''): BindingNode[] {
  return fields.flatMap<BindingNode>((node) => {
    const value = parent ? parent + '.' + node.value : node.value;
    const title = node.label === node.value ? node.label : node.label + ' · ' + node.value;
    if (node.multiple) return table ? [{ value, title, selectable: true }] : [];
    const children = bindingTree(node.children ?? [], table, value);
    if (!children.length && (node.target || node.children?.length || table)) return [];
    return [{ value, title, selectable: !children.length, children }];
  });
}

export function relativeFields(fields: FieldNode[], path: string) {
  let scope = fields;
  for (const name of path.split('.')) {
    scope = scope.find((field) => field.value === name)?.children ?? [];
  }
  return scope;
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

import type { FieldNode, ModelField, PrinterCollection, Settings } from '../common/contracts';
import { validPath } from '../common/resolve';
import { supportsType } from '../common/hooks';

// 模型字段本身是路径列表。按当前层分组，展开某一层才构造它的下一层。
export function modelTree(rows: ModelField[]): FieldNode[] {
  const groups = new Map<string, { field: FieldNode; nested: ModelField[] }>();
  for (const row of rows) {
    if (!validPath(row.path)) continue;
    const [key, ...rest] = row.path.split('.');
    if (!groups.has(key)) groups.set(key, { field: { value: key, label: key, type: 'object' }, nested: [] });
    const { field, nested } = groups.get(key);
    if (rest.length) nested.push({ ...row, path: rest.join('.') });
    else Object.assign(field, { label: row.title || key, type: row.type, multiple: row.type === 'array' });
  }
  return Array.from(groups.values(), ({ field, nested }) => {
    if (nested.length) {
      let children: FieldNode[];
      Object.defineProperty(field, 'children', { get: () => (children ??= modelTree(nested)) });
    }
    return field;
  });
}

export function typeFields(settings: Settings, collections: PrinterCollection[], code?: string) {
  const type = settings.types.find((row) => row.code === code);
  if (!type) return [];
  if (type.mode === 'DATABASE') return collections.find((c) => c.name === type.sourceName)?.fields || [];
  return modelTree(settings.models.find((m) => m.code === type.sourceName)?.fields || []);
}
// 用于模板绑定和匹配。场景的业务表查询、预览辅助字段仍只列出真实来源字段。
export function templateFields(settings: Settings, collections: PrinterCollection[], code?: string) {
  const fields = typeFields(settings, collections, code);
  const type = settings.types.find((row) => row.code === code);
  if (!type?.beforeHook) return fields;
  const hook = settings.hooks?.before.find((f) => f.code === type.beforeHook && supportsType(f, type));
  if (!hook?.outputFields?.length) return fields;
  const existing = new Set(fields.map((f) => f.value));
  const computed = hook.outputFields
    .filter((f) => !existing.has(f.name))
    .map((f) => ({
      value: f.name,
      label: f.title + ' · ' + hook.name,
      type: f.type ?? 'string',
    }));
  return [...fields, ...computed];
}

// 只沿指定路径查找，不读取末级节点的子字段。
export function findField(fields: FieldNode[], path: string): FieldNode | undefined {
  if (!validPath(path)) return;
  let field: FieldNode;
  for (const key of path.split('.')) {
    const scope = field ? field.children : fields;
    field = scope?.find((item) => item.value === key);
    if (!field) return;
  }
  return field;
}

export function appendPaths(nodes: FieldNode[], paths: string[]) {
  const out = new Set<string>();
  for (const path of paths) {
    const parts = path.split('.');
    let fields = nodes;
    for (let i = 0; i < parts.length; i++) {
      const node = fields.find((f) => f.value === parts[i]);
      if (!node?.target) break;
      out.add(parts.slice(0, i + 1).join('.'));
      if (i + 1 < parts.length) fields = node.children || [];
    }
  }
  return [...out];
}
export const selectProps = { showSearch: true, optionFilterProp: 'label', style: { width: '100%' } };
export const collectionOptions = (collections: PrinterCollection[]) =>
  collections.map((c) => ({ value: c.name, label: c.title + ' · ' + c.name }));
export const codeOptions = (rows: { code: string; name: string }[]) =>
  rows.map((r) => ({ value: r.code, label: r.name + ' · ' + r.code }));

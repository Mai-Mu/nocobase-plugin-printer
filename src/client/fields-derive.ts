import type { FieldNode, ModelField, PrinterCollection, Settings } from '../common/contracts';
import { validPath } from '../common/resolve';

export function modelTree(rows: ModelField[]): FieldNode[] {
  const root: FieldNode[] = [];
  for (const row of rows) {
    if (!validPath(row.path)) continue;
    let nodes = root;
    const parts = row.path.split('.');
    parts.forEach((part, i) => {
      let found = nodes.find((n) => n.value === part);
      if (!found) {
        found = { value: part, label: part, type: 'object' };
        nodes.push(found);
      }
      if (i === parts.length - 1)
        Object.assign(found, { label: row.title || part, type: row.type, multiple: row.type === 'array' });
      else nodes = found.children ?? (found.children = []);
    });
  }
  return root;
}
export function typeFields(settings: Settings, collections: PrinterCollection[], code?: string) {
  const type = settings.types.find((row) => row.code === code);
  if (!type) return [];
  if (type.mode === 'DATABASE') return collections.find((c) => c.name === type.sourceName)?.fields || [];
  return modelTree(settings.models.find((m) => m.code === type.sourceName)?.fields || []);
}
export function fieldOptions(nodes: FieldNode[], prefix = '', group = '') {
  const out: { value: string; label: string; field: FieldNode }[] = [];
  for (const field of nodes) {
    const value = prefix + field.value;
    const title = group + field.label + (field.multiple ? '[]' : '');
    out.push({ value, label: title + ' · ' + value, field });
    if (field.children?.length) out.push(...fieldOptions(field.children, value + '.', title + ' / '));
  }
  return out;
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
      fields = node.children || [];
    }
  }
  return [...out];
}
export const selectProps = { showSearch: true, optionFilterProp: 'label', style: { width: '100%' } };
export const collectionOptions = (collections: PrinterCollection[]) =>
  collections.map((c) => ({ value: c.name, label: c.title + ' · ' + c.name }));
export const codeOptions = (rows: { code: string; name: string }[]) =>
  rows.map((r) => ({ value: r.code, label: r.name + ' · ' + r.code }));

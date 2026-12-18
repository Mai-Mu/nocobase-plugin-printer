import type { ColumnType } from 'antd/es/table';
import type { FieldNode, PrinterCollection } from '../../common/contracts';
import { readPath, validPath } from '../../common/resolve';

const audit = new Set(['createdAt', 'createdById', 'updatedAt', 'updatedById', 'deletedAt', 'deletedById']);
const visible = (field: FieldNode) =>
  !field.target && validPath(field.value) && !['password', 'virtual', 'sort'].includes(field.type);

function populated(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(populated);
  return value != null && (typeof value !== 'string' || Boolean(value.trim()));
}

export function previewText(value: unknown, t: (key: string) => string): string {
  if (!populated(value)) return '—';
  if (Array.isArray(value)) return value.map((item) => previewText(item, t)).join('、');
  if (typeof value === 'boolean') return t(value ? '是' : '否');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

// 仅沿模板用到的路径展开关联，避免递归遍历整个平台的关联树。
function linkedField(fields: FieldNode[], path: string): FieldNode | undefined {
  if (!validPath(path) || !path.includes('.')) return;
  let field: FieldNode;
  const labels: string[] = [];
  for (const key of path.split('.')) {
    field = fields.find((item) => item.value === key);
    if (!field) return;
    labels.push(field.label);
    fields = field.children ?? [];
  }
  if (visible(field)) return { value: path, type: field.type, label: labels.join(' / ') };
}

interface Options<Row> {
  table: PrinterCollection;
  rows: Row[];
  record: (row: Row) => Record<string, unknown>;
  t: (key: string) => string;
  showEmpty: boolean;
  paths?: string[];
  // 规则选值时，该列单独固定在左侧。
  primary?: string;
}

export function previewColumns<Row>({
  table,
  rows,
  record,
  t,
  showEmpty,
  paths = [],
  primary,
}: Options<Row>): ColumnType<Row>[] {
  const fields = new Map(table.fields.filter(visible).map((f) => [f.value, f]));
  for (const path of paths) {
    const linked = linkedField(table.fields, path);
    if (linked) fields.set(path, linked);
  }
  const preferred = new Set(['id', 'code', 'name', table.titleField, ...paths]);
  const ordered = new Set([...preferred, ...Array.from(fields.keys()).filter((key) => !audit.has(key)), ...audit]);
  const columns: ColumnType<Row>[] = [];
  for (const key of ordered) {
    const field = fields.get(key);
    if (!field || key === primary) continue;
    const cell = (row: Row) => readPath(record(row), key);
    // 权限裁掉的字段不显示，空列开关只影响本页实际返回的字段。
    const hasValue = rows.some((row) => populated(cell(row)));
    if (!hasValue && !(showEmpty && rows.some((row) => cell(row) !== undefined))) continue;
    columns.push({
      title: field.label || key,
      key: 'field-' + key,
      fixed: !primary && columns.length === 0 ? 'left' : undefined,
      width: key === 'id' ? 96 : 172,
      ellipsis: true,
      render: (_, row) => previewText(cell(row), t),
    });
  }
  return columns;
}

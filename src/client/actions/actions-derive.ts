import type { FieldNode, Id, PrinterCollection, PrintGroup, RecordDetail, Settings } from '../../common/contracts';
import { readPath } from '../../common/resolve';

export interface PrintConfig {
  title: string;
  printMode: 'auto' | 'manual' | 'fixed';
  typeCode: string;
  templateCode?: string;
  collectionName: string;
  fieldName: string;
  source: string;
  previewBeforePrint: boolean;
  previewFields: string[];
  selectionMode: 'single' | 'multiple';
}

export interface Match {
  code: string;
  name: string;
  count: number;
  total: number;
}

export function targetCollections(
  settings: Settings,
  typeCode: string,
  collections: PrinterCollection[],
  current: string,
) {
  const type = settings.types.find((item) => item.code === typeCode);
  if (!type) return [];
  const targets =
    type.mode === 'DATABASE'
      ? [type.sourceName]
      : settings.mappings.filter((item) => item.typeCode === typeCode).map((item) => item.collectionName);
  return collections
    .filter((item) => targets.includes(item.name))
    .sort((a, b) => Number(b.name === current) - Number(a.name === current));
}

interface Option {
  label: string;
  value: string;
}

// 仅允许实际指向目标表的关联。表格当前列未显示的关联也可在执行时按路径重新加载。
export function idOptions(current: PrinterCollection, target: string): Option[] {
  if (!current || !target) return [];
  if (current.name === target) return [{ value: 'id', label: 'ID' }];
  const options: Option[] = [];
  function visit(fields: FieldNode[], path = '', caption = '') {
    for (const field of fields) {
      const next = path + field.value + '.';
      const title = caption + field.label + (field.multiple ? '[]' : '') + ' / ';
      if (field.target === target) options.push({ value: next + 'id', label: title + 'ID' });
      if (field.children?.length) visit(field.children, next, title);
    }
  }
  visit(current.fields);
  return options;
}

export function displayOptions(fields: FieldNode[], path = '', caption = ''): Option[] {
  return fields.flatMap((field) => {
    const value = path + field.value;
    const label = caption + field.label;
    if (field.children?.length) return displayOptions(field.children, value + '.', label + ' / ');
    return field.target ? [] : [{ value, label }];
  });
}

function validId(value: unknown): value is Id {
  return (typeof value === 'string' && !!value.trim()) || (typeof value === 'number' && Number.isFinite(value));
}

function unique(ids: Id[]) {
  const seen = new Set<string>();
  return ids.filter((id) => !seen.has(String(id)) && seen.add(String(id)));
}

type FetchRelated = (ids: Id[], appends: string[]) => Promise<any[]>;
type Translate = (key: string) => string;

export async function resolveIds(rows: any[], config: PrintConfig, fetchRelated: FetchRelated, t: Translate) {
  if (!rows?.length) throw new Error(t('请先选择要打印的记录'));
  if (config.selectionMode === 'single' && rows.length > 1) throw new Error(t('此按钮仅支持选择一条记录'));
  if (rows.some((row) => !validId(row?.id))) throw new Error(t('所选记录缺少 ID，请刷新后重试'));
  const path = config.fieldName.split('.');
  let selected = rows;
  if (path.length > 1) {
    // 列内的关联可能只加载了部分数据。重新查询后按原来的勾选顺序取值，避免漏打或乱序。
    const related = await fetchRelated(unique(rows.map((row) => row.id)), [path.slice(0, -1).join('.')]);
    const byId = new Map(related.map((row) => [String(row.id), row]));
    selected = rows.map((row) => byId.get(String(row.id)));
  }
  const lists = selected.map((row) => [readPath(row, config.fieldName)].flat(Infinity).filter(validId));
  if (lists.some((ids) => !ids.length)) throw new Error(t('部分记录没有找到关联的打印数据，请核对关联路径和读取权限'));
  const ids = unique(lists.flat());
  if (config.selectionMode === 'single' && ids.length > 1) throw new Error(t('此记录关联多条打印数据，请使用多选模式'));
  return ids;
}

export function printRequest(config: PrintConfig, ids: Id[], choice?: string) {
  return {
    collectionName: config.collectionName,
    ids,
    printMode: config.printMode,
    typeCode: config.typeCode,
    templateCode:
      config.printMode === 'fixed' ? config.templateCode : config.printMode === 'manual' ? choice : undefined,
    source: config.source,
    previewFields: config.previewBeforePrint ? config.previewFields : [],
  };
}

export type PreviewItem = Pick<RecordDetail, 'code' | 'name' | 'template' | 'data' | 'category'> & {
  sourceId?: Id;
  display?: Record<string, any>;
};

export function displayTitle(collection: PrinterCollection, path: string) {
  let fields = collection?.fields;
  const labels: string[] = [];
  for (const part of path.split('.')) {
    const field = fields?.find((node) => node.value === part);
    if (!field) return path;
    labels.push(field.label);
    fields = field.children;
  }
  return labels.join(' / ');
}

export function previewItems(groups: PrintGroup[], paths: string[] = []): PreviewItem[] {
  return groups.flatMap((group) =>
    group.data.map((data, index) => ({
      code: group.code,
      name: group.name,
      category: group.category,
      template: group.template,
      sourceId: group.ids?.[index],
      data,
      display: Object.fromEntries(paths.map((path) => [path, readPath(group.display?.[index], path)])),
    })),
  );
}

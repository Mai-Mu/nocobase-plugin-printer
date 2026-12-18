import type { Settings } from '../../common/contracts';

export type CatalogKind = 'type' | 'model' | 'mapping';
export interface CatalogFilter {
  search?: string;
  mode?: string;
  binding?: 'linked' | 'unlinked';
  fieldType?: string;
  typeCode?: string;
  collectionName?: string;
}

// 配置页共用已加载的设置，筛选全量配置后再分页。
export function catalogRows(settings: Settings, kind: CatalogKind, filter: CatalogFilter) {
  const text = filter.search?.trim().toLowerCase();
  const matches = (row: { name: string; code: string }) =>
    !text || row.name.toLowerCase().includes(text) || row.code.toLowerCase().includes(text);
  if (kind === 'type') {
    const bound = new Set(settings.templates.map((template) => template.typeCode));
    return settings.types.filter(
      (row) =>
        matches(row) &&
        (!filter.mode || filter.mode === row.mode) &&
        (!filter.binding || bound.has(row.code) === (filter.binding === 'linked')),
    );
  }
  if (kind === 'mapping') {
    return settings.mappings.filter(
      (row) =>
        matches(row) &&
        (!filter.typeCode || row.typeCode === filter.typeCode) &&
        (!filter.collectionName || row.collectionName === filter.collectionName),
    );
  }
  return settings.models.filter(
    (row) =>
      (matches(row) || row.fields.some((f) => matches({ name: f.title, code: f.path }))) &&
      (!filter.fieldType || row.fields.some((f) => f.type === filter.fieldType)),
  );
}

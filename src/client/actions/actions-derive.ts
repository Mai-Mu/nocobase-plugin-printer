import type {
  Batch,
  CompactBatch,
  Id,
  PrinterCollection,
  PrintGroup,
  RecordDetail,
  Settings,
} from '../../common/contracts';
import { readPath } from '../../common/resolve';
import { findField } from '../fields-derive';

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

export type PrintRequest = ReturnType<typeof printRequest>;
export interface PreparedJob {
  groups: PrintGroup[];
  snapshot: { at: string; digest: string };
  matches?: Match[];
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

// 已保存的路径也只沿选中关联校验。末级目标表可没有显式的 id 字段元数据。
export function validIdPath(current: PrinterCollection, target: string, path: string) {
  if (!current || !target || typeof path !== 'string') return false;
  if (current.name === target) return path === 'id';
  return path.endsWith('.id') && findField(current.fields, path.slice(0, -3))?.target === target;
}

export function displayFields(table: PrinterCollection, paths: string[]) {
  return paths.filter((path) => {
    const field = findField(table.fields, path);
    return field && !field.target;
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
      config.printMode === 'fixed'
        ? config.templateCode
        : config.printMode === 'manual' || config.previewBeforePrint
          ? choice
          : undefined,
    source: config.source,
    previewFields: config.previewBeforePrint ? config.previewFields : [],
  };
}

export function displayTitle(collection: PrinterCollection, path: string) {
  let fields = collection?.fields;
  const labels: string[] = [];
  const parts = path.split('.');
  for (const part of parts) {
    const field = fields?.find((node) => node.value === part);
    if (!field) return path;
    labels.push(field.label);
    if (labels.length < parts.length) fields = field.children;
  }
  return labels.join(' / ');
}

// 只为模板组建立页码索引。切换页时才读取展示字段，不把整批明细展开成预览组件。
export function previewPages(groups: PrintGroup[], paths: string[] = []) {
  let length = 0;
  let total = 0;
  let joined = false;
  const ranges = groups.map((group) => {
    const { layout, category, data } = group;
    const enabled = category === 'LABEL' && layout?.enabled === true;
    const cells = enabled ? Number(layout.x) * Number(layout.y) : 1;
    // 保存时已校验行列。旧数据异常时仍能打开预览，由排版引擎显示具体错误。
    const capacity = Number.isSafeInteger(cells) && cells > 0 ? cells : 1;
    const first = length;
    length += Math.ceil(data.length / capacity);
    total += data.length;
    joined ||= enabled && data.length > 0;
    return { group, capacity, first, end: length };
  });

  function at(index: number) {
    const { group, capacity, first } = ranges.find((range) => index < range.end);
    const page = index - first;
    const start = page * capacity;
    const count = Math.min(capacity, group.data.length - start);
    return {
      group,
      // 标签直接交给 drawSheets 按页读取。单据需要引擎排版后才知道实际页数，只传当前记录。
      rows: group.category === 'DOCUMENT' ? [group.data[start]] : group.data,
      page: group.category === 'DOCUMENT' ? 0 : page,
      records: Array.from({ length: count }, (_, i) => ({
        sourceId: group.ids?.[start + i],
        display: Object.fromEntries(paths.map((path) => [path, readPath(group.display?.[start + i], path)])),
      })),
    };
  }
  return { length, total, joined, at };
}

// 旧接口逐行返回模板。新接口按索引恢复引用，保留每条明细自己的业务数据。
export function restoreBatch(batch: Batch | CompactBatch, t: Translate): Batch {
  const hasTemplate = (value: any) => Array.isArray(value?.panels) || !!value?.template;
  if (!('snapshots' in batch)) {
    if (batch.details?.some((row) => !hasTemplate(row.template))) throw new Error(t('Print.SnapshotMissing'));
    return batch;
  }
  const { snapshots, details, ...info } = batch;
  return {
    ...info,
    details: details.map(({ snapshotIndex, ...row }) => {
      const snapshot = snapshots?.[snapshotIndex];
      if (!hasTemplate(snapshot?.template)) throw new Error(t('Print.SnapshotMissing'));
      return { ...row, template: snapshot.template, layout: snapshot.layout };
    }),
  };
}

// 历史按明细定位，补打此条从首格开始，不把同纸的其他记录带入补打。
export function historyPages(details: RecordDetail[]): ReturnType<typeof previewPages> {
  return {
    length: details.length,
    total: details.length,
    joined: false,
    at(index) {
      const detail = details[index];
      const rows = [detail.data];
      return {
        group: { ...detail, data: rows },
        rows,
        page: 0,
        records: [{ sourceId: detail.sourceId, display: {} }],
      };
    },
  };
}

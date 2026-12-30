import type { HookBinding, HookCatalog, LabelOrigin } from './hooks';

/** 打印管理、业务按钮及服务端共用的数据结构。 */
export type Id = string | number;
export type Category = 'LABEL' | 'DOCUMENT';
export interface FieldNode {
  value: string;
  label: string;
  type: string;
  target?: string;
  multiple?: boolean;
  children?: FieldNode[];
}
export interface PrinterCollection {
  name: string;
  title: string;
  titleField?: string;
  fields: FieldNode[];
}
export interface Entity {
  id?: Id;
  name: string;
  code: string;
}
export interface PrintType extends Entity {
  beforeHook?: string | null;
  afterHook?: string | null;
  mode: 'DATABASE' | 'MODEL';
  sourceName: string;
}
export interface ModelField {
  path: string;
  title: string;
  type: string;
}
export interface PrintModel extends Entity {
  fields: ModelField[];
}
export interface MappingDetail {
  modelField: string;
  collectionField: string;
}
export interface Mapping extends Entity {
  typeCode: string;
  collectionName: string;
  details: MappingDetail[];
}
export interface Settings {
  hooks?: HookCatalog;
  canManageMcp?: boolean;
  canManageIntegrations?: boolean;
  types: PrintType[];
  models: PrintModel[];
  mappings: Mapping[];
  templates: (Entity & {
    typeCode?: string;
    enabled: boolean;
    archived?: boolean;
    publishedVersion?: number;
    category?: Category;
  })[];
}
export interface PrintGroup {
  publishedVersion?: number;
  code: string;
  name: string;
  template: any;
  layout?: any;
  category: Category;
  data: Record<string, any>[];
  ids?: Id[];
  display?: Record<string, any>[];
  origins?: LabelOrigin[];
}
export interface RecordDetail {
  splitIndex?: number;
  copyIndex?: number;
  publishedVersion?: number;
  id: Id;
  recordId: Id;
  sourceId: Id;
  code: string;
  name: string;
  template: any;
  layout?: any;
  category: Category;
  data: Record<string, any>;
}
export interface ReprintLog {
  id: Id;
  recordId: Id;
  printedBy: string;
  createdAt: string;
  count: number;
  detailIds: Id[];
}
export interface Batch {
  hookBinding?: HookBinding | null;
  id: Id;
  code: string;
  source: string;
  collectionName: string;
  count: number;
  printedBy: string;
  createdAt: string;
  details?: RecordDetail[];
  logs?: ReprintLog[];
}
export type CompactBatch = Omit<Batch, 'details'> & {
  snapshots: { template: any; layout?: any }[];
  details: (Omit<RecordDetail, 'template' | 'layout'> & { snapshotIndex: number })[];
};
export type DownloadFile = (
  values: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<{
  data: Blob;
  headers: Record<string, any>;
}>;

export interface PrinterAPI {
  download?: DownloadFile;
  post<T = any>(action: string, values?: any, signal?: AbortSignal): Promise<T>;
}

import type { PrinterAPI, Category } from '../common/contracts';
import { parseTemplate, serializeTemplate } from './engine/template';
import type { Layout } from './print/layout-derive';

export interface TemplateConfig {
  archived?: boolean;
  unpublished?: boolean;
  code?: string;
  typeCode?: string;
  category?: Category;
  priority?: number;
  enabled?: boolean;
  rules?: Record<string, any>;
  extraFields?: string[];
}
export interface Summary extends TemplateConfig {
  publishedVersion?: number;
  hasDraft?: boolean;
  restoredFrom?: number;
  editedBy?: string;
  id: number | string;
  name: string;
  version: number;
  code: string;
  updatedAt: string;
  width?: number;
  height?: number;
  elementCount?: number;
}

export interface Saved extends Summary {
  publishedTemplate?: Record<string, any>;
  template: Record<string, any>;
  layout?: Layout;
}

export interface Draft {
  name: string;
  source: Record<string, any>;
  parsedTemplate?: ReturnType<typeof parseTemplate>['template'];
  data: string;
  record?: Saved;
  config?: TemplateConfig;
}

export interface LibraryAPI extends PrinterAPI {
  list: (
    page: number,
    search: string,
    signal: AbortSignal,
    filters?: TemplateConfig,
  ) => Promise<{ data: Summary[]; meta: { count: number } }>;
  get: (target: Summary['id'] | { code: string }, signal?: AbortSignal) => Promise<Saved>;
  write: (action: 'create' | 'update' | 'copy' | 'saveLayout', values: Record<string, unknown>) => Promise<Saved>;
  remove: (row: Summary) => Promise<void>;
}

export const pageSize = 50;

// 两个设置入口共用配置白名单，避免列表保存时把详情中的模板正文和共享拼版带回服务端。
export function configOf(item?: TemplateConfig): TemplateConfig {
  return {
    category: item?.category || 'LABEL',
    enabled: item?.enabled ?? true,
    code: item?.code || '',
    typeCode: item?.typeCode || null,
    priority: item?.priority ?? 0,
    rules: item?.rules || { $and: [] },
    extraFields: item?.extraFields || [],
  };
}

export function blank(name: string, category: Category = 'LABEL'): Draft {
  const panel = { name: 1, index: 0, width: 100, height: 70, paperNumberDisabled: true, printElements: [] };
  if (category === 'DOCUMENT')
    Object.assign(panel, { width: 210, height: 297, paperHeader: 90, paperFooter: 778, paperNumberDisabled: false });
  return { name, source: { panels: [panel] }, data: '{}', config: { category } };
}

export function unpack(source: Draft['source'], t: (key: string) => string) {
  return parseTemplate(JSON.stringify(source), t).template;
}

// 只替换有效载荷。保留上游所有扩展字段和 template 原有的字符串/对象形式。
export function pack(source: Draft['source'], template: Draft['source']): Draft['source'] {
  if (Array.isArray(source.panels)) return template;
  return { ...source, template: typeof source.template === 'string' ? serializeTemplate(template) : template };
}

export function errorText(e: any) {
  return e?.response?.data?.errors?.[0]?.message || e?.message || String(e);
}

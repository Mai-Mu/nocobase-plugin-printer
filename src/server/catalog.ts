import { defineCollection } from '@nocobase/database';
import type { CollectionOptions, Database, FieldOptions } from '@nocobase/database';
import { tables } from './tables';

const owner = '@orchisky/plugin-printer';
const tableTitles = {
  [tables.template]: 'Printer templates',
  [tables.templateVersion]: 'Template versions',
  [tables.templateType]: 'Print types',
  [tables.model]: 'Print models',
  [tables.modelField]: 'Print model fields',
  [tables.mapping]: 'Print mappings',
  [tables.mappingDetail]: 'Print mapping details',
  [tables.record]: 'Print batches',
  [tables.recordDetail]: 'Print batch details',
  [tables.templateSnapshot]: 'Template snapshots',
  [tables.reprintLog]: 'Reprint logs',
  [tables.layout]: 'Print layouts',
};

const fieldTitles: Record<string, string> = {
  id: 'Identifier',
  createdAt: 'Created at',
  updatedAt: 'Updated at',
  code: 'Code',
  name: 'Name',
  template: 'Template content',
  version: 'Revision',
  publishedVersion: 'Published version',
  draftTemplate: 'Draft template',
  archived: 'Archived',
  restoredFrom: 'Restored from',
  editedBy: 'Edited by',
  note: 'Release note',
  publishedBy: 'Published by',
  typeCode: 'Print type code',
  enabled: 'Enabled',
  priority: 'Priority',
  category: 'Template category',
  rules: 'Matching rules',
  extraFields: 'Additional fields',
  templateFields: 'Template fields',
  requiredFields: 'Required fields',
  mode: 'Source mode',
  sourceName: 'Source name',
  beforeHook: 'Before hook',
  afterHook: 'After hook',
  hookBinding: 'Hook binding',
  splitIndex: 'Split index',
  copyIndex: 'Copy index',
  modelId: 'Model ID',
  path: 'Field path',
  title: 'Field title',
  type: 'Field type',
  collectionName: 'Collection name',
  mappingId: 'Mapping ID',
  modelField: 'Model field',
  collectionField: 'Collection field',
  source: 'Print source',
  count: 'Record count',
  printedBy: 'Printed by',
  recordId: 'Batch ID',
  snapshotId: 'Template snapshot ID',
  digest: 'Snapshot digest',
  sourceId: 'Source record ID',
  layout: 'Layout settings',
  data: 'Data snapshot',
  detailIds: 'Detail IDs',
  templateId: 'Template ID',
};

const titles = (key: string) => '{{t("Printer.' + key + '", { ns: "' + owner + '" })}}';

const interfaces: Record<string, [string, string, string]> = {
  string: ['input', 'string', 'Input'],
  text: ['textarea', 'string', 'Input.TextArea'],
  bigInt: ['integer', 'number', 'InputNumber'],
  integer: ['integer', 'number', 'InputNumber'],
  double: ['number', 'number', 'InputNumber'],
  json: ['json', 'object', 'Input.JSON'],
  boolean: ['checkbox', 'boolean', 'Checkbox'],
  date: ['datetime', 'datetime', 'DatePicker'],
};

function withInterface(field: FieldOptions): FieldOptions {
  const [input, type, component] = interfaces[field.type];
  const stamp = field.name === 'createdAt' || field.name === 'updatedAt';
  return {
    ...field,
    interface: stamp ? field.name : input,
    uiSchema: {
      type,
      title: titles(fieldTitles[field.name] || field.name),
      'x-component': component,
      'x-read-pretty': true,
    },
  };
}

// 系统字段也需要元数据，否则主数据源的字段管理无法列出完整结构。
export function definePrinterCollection(options: CollectionOptions) {
  const fields: FieldOptions[] = [
    { name: 'id', type: 'bigInt', primaryKey: true, allowNull: false, autoIncrement: true },
    { name: 'createdAt', type: 'date', allowNull: false },
    { name: 'updatedAt', type: 'date', allowNull: false },
    ...options.fields,
  ];
  return defineCollection({
    ...options,
    origin: owner,
    title: titles(tableTitles[options.name]),
    hidden: false,
    fields: fields.map(withInterface),
  });
}

// 平台 db2cm 只负责首次登记。升级只补齐本插件管理的字段，不覆盖用户配置或同名业务表。
export async function registerPrinterCollections(db: Database) {
  if (!db.hasCollection('collections') || !db.hasCollection('fields')) return;
  const collections = db.getRepository<any>('collections');
  const fields = db.getRepository('fields');
  for (const name of Object.values(tables)) {
    const source = db.getCollection(name);
    const existing = await collections.findOne({ filter: { name } });
    if (!existing) {
      await collections.db2cm(name);
      continue;
    }
    if (existing.get('from') !== 'db2cm' || existing.get('origin') !== owner) continue;
    const saved = await fields.find({ filter: { collectionName: name }, fields: ['name'] });
    const known = new Set(saved.map((row) => row.get('name')));
    for (const [key, field] of source.fields) {
      if (!known.has(key)) await fields.create({ values: { ...field.options, collectionName: name, name: key } });
    }
  }
}

import { defineCollection } from '@nocobase/database';
import type { CollectionOptions, Database, FieldOptions, Model } from '@nocobase/database';
import { preservePrinterIndexes, relations, withAssociations } from './associations';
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
  if (field.target) {
    const multiple = field.type === 'hasMany';
    return {
      ...field,
      uiSchema: {
        type: multiple ? 'array' : 'object',
        title: titles(tableTitles[field.target]),
        'x-component': 'AssociationField',
        'x-component-props': { multiple },
        'x-read-pretty': true,
      },
    };
  }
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
    hooks: { beforeSync: preservePrinterIndexes },
    fields: withAssociations(options.name, fields).map(withInterface),
  });
}

// 平台 db2cm 只负责首次登记。升级只补齐本插件管理的字段，不覆盖用户配置或同名业务表。
export async function registerPrinterCollections(db: Database) {
  if (!db.hasCollection('collections') || !db.hasCollection('fields')) return;
  const collections = db.getRepository<any>('collections');
  const managed = new Set<string>();
  for (const name of Object.values(tables)) {
    const existing = await collections.findOne({ filter: { name } });
    if (!existing) {
      await collections.db2cm(name);
    } else if (existing.get('from') !== 'db2cm' || existing.get('origin') !== owner) {
      continue;
    }
    managed.add(name);
  }
  if (!managed.size) return;

  const fields = db.getRepository('fields');
  await db.sequelize.transaction(async (transaction) => {
    const saved = await fields.find({ filter: { collectionName: { $in: [...managed] } }, transaction });
    const known = new Map<string, Model>();
    for (const row of saved) known.set(row.get('collectionName') + '.' + row.get('name'), row);
    for (const name of managed) {
      for (const [key, field] of db.getCollection(name).fields) {
        const id = name + '.' + key;
        if (known.has(id) || (field.isRelationField() && !managed.has(field.options.target))) continue;
        const values = { ...field.options, collectionName: name, name: key };
        // 重载后的内存字段可能仍带着已丢失的对端 key，先分别登记完两侧。
        delete values.reverseKey;
        known.set(id, await fields.create({ values, transaction }));
      }
    }

    // db2cm 逐表登记，不会像界面建关联那样标记旧列、互填反向字段的实际 key。
    // 仅补关联元数据，不触发字段管理的改列钩子，不重建原字段或覆盖自定义标题。
    for (const { parent, parentField, child, childField, foreignKey, key, one } of relations) {
      const left = known.get(parent + '.' + parentField);
      const right = known.get(child + '.' + childField);
      const column = known.get(child + '.' + foreignKey);
      if (
        !column ||
        left?.get('type') !== (one ? 'hasOne' : 'hasMany') ||
        left.get('target') !== child ||
        left.get('sourceKey') !== key ||
        right?.get('type') !== 'belongsTo' ||
        right.get('target') !== parent ||
        right.get('targetKey') !== key ||
        [left, right].some((field) => field.get('foreignKey') !== foreignKey)
      )
        continue;
      const directions = [
        [left, right],
        [right, left],
      ];
      const conflicts = directions
        .filter(([field, reverse]) => field.get('reverseKey') && field.get('reverseKey') !== reverse.get('key'))
        .map(([field]) => field.get('reverseKey'));
      // 对端元数据缺失时修复悬空引用。已绑定到其他有效字段的自定义关联保持原样。
      if (conflicts.length && (await fields.count({ filter: { key: { $in: conflicts } }, transaction }))) continue;
      if (!column.get('isForeignKey')) {
        column.set('isForeignKey', true);
        await column.save({ hooks: false, transaction });
      }
      for (const [field, reverse] of directions) {
        if (field.get('reverseKey') === reverse.get('key')) continue;
        field.set('reverseKey', reverse.get('key'));
        await field.save({ hooks: false, transaction });
      }
    }
  });
}

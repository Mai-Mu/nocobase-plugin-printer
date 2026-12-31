import type { FieldOptions, Model } from '@nocobase/database';
import { tables } from './tables';

type PrinterTable = (typeof tables)[keyof typeof tables];

function relation(
  parent: PrinterTable,
  parentField: string,
  child: PrinterTable,
  childField: string,
  foreignKey: string,
  { key = 'id', one = false } = {},
) {
  return { parent, parentField, child, childField, foreignKey, key, one };
}

// 两个方向共享同一个已有列。类型编码唯一，拼版的 templateId 唯一，其余按主键一对多。
export const relations = [
  relation(tables.templateType, 'assocTemplates', tables.template, 'assocPrintType', 'typeCode', { key: 'code' }),
  relation(tables.templateType, 'assocMappings', tables.mapping, 'assocPrintType', 'typeCode', { key: 'code' }),
  relation(tables.template, 'assocVersions', tables.templateVersion, 'assocTemplate', 'templateId'),
  relation(tables.template, 'assocLayout', tables.layout, 'assocTemplate', 'templateId', { one: true }),
  relation(tables.model, 'assocFields', tables.modelField, 'assocModel', 'modelId'),
  relation(tables.mapping, 'assocDetails', tables.mappingDetail, 'assocMapping', 'mappingId'),
  relation(tables.record, 'assocDetails', tables.recordDetail, 'assocRecord', 'recordId'),
  relation(tables.record, 'assocReprintLogs', tables.reprintLog, 'assocRecord', 'recordId'),
  relation(tables.templateSnapshot, 'assocDetails', tables.recordDetail, 'assocSnapshot', 'snapshotId'),
];

// 删除和引用检查继续由打印专用接口负责，避免级联改动历史批次、快照和已有配置。
const policy = { constraints: false, onDelete: 'NO ACTION' };

export function withAssociations(name: string, fields: FieldOptions[]) {
  for (const { parent, parentField, child, childField, foreignKey, key, one } of relations) {
    if (name === child) {
      const column = fields.find((field) => field.name === foreignKey);
      if (!column) throw new Error(`打印关联缺少已有字段 ${name}.${foreignKey}`);
      column.isForeignKey = true;
      fields.push({
        name: childField,
        type: 'belongsTo',
        interface: one ? 'obo' : 'm2o',
        target: parent,
        targetKey: key,
        foreignKey,
        ...policy,
      });
    }
    if (name === parent) {
      fields.push({
        name: parentField,
        type: one ? 'hasOne' : 'hasMany',
        interface: one ? 'oho' : 'o2m',
        target: child,
        sourceKey: key,
        foreignKey,
        ...policy,
      });
    }
  }
  return fields;
}

// 仅从内部集合指向目标，避免对外登记的表出现通往内部数据的反向字段。
export function internalReference(name: string, target: string, foreignKey: string, targetKey: string): FieldOptions {
  return { name, type: 'belongsTo', target, foreignKey, targetKey, hidden: true, ...policy };
}

// 1.7 的 Collection.refreshIndexes 在关联绑定时按属性名过滤，已转换成下划线的索引会从
// Sequelize 的待同步列表消失。只修正本模型的待建索引，不删除或重建库中已有的索引。
export function preservePrinterIndexes(this: typeof Model & { _indexes: typeof Model.options.indexes }) {
  if (!Array.isArray(this._indexes)) return;
  const attributes = Object.values(this.rawAttributes);
  const columns = new Set(attributes.map((attr) => attr.field));
  const covered = new Set(attributes.filter((attr) => attr.unique).map((attr) => attr.field));
  const indexes = new Map(this._indexes.map((index) => [index.name, index]));
  for (const index of this.options.indexes || []) {
    if (!index.name || !index.fields.every((key) => typeof key === 'string' && columns.has(key))) continue;
    if (index.fields.length > 1) covered.add(index.fields[0] as string);
    if (!indexes.has(index.name)) indexes.set(index.name, index);
  }
  // 与 Collection.addIndex 的前缀规则一致。单列唯一键和复合索引首列无需再加普通索引。
  this._indexes = [...indexes.values()].filter(
    (index) => index.unique || index.fields.length !== 1 || !covered.has(index.fields[0] as string),
  );
}

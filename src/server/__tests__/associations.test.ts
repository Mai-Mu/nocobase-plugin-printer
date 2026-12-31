/** 必须在任何 import 之前强制 sqlite，否则 .env.dev 的共享 MySQL 会被清库（仓库红线） */
process.env.DB_DIALECT = 'sqlite';
process.env.DB_STORAGE = ':memory:';
delete process.env.DB_DATABASE;
delete process.env.DB_HOST;
delete process.env.DB_PORT;
delete process.env.DB_USER;
delete process.env.DB_PASSWORD;
delete process.env.DB_TABLE_PREFIX;
delete process.env.DB_SCHEMA;
delete process.env.DB_TEST_PREFIX;

import type { Database } from '@nocobase/database';
import { mockServer } from '@nocobase/test';
import { expect, it } from 'vitest';
import { registerPrinterCollections } from '../catalog';
import { integrationTables, mcpTables, tables } from '../tables';

const pairs = [
  [tables.templateType, 'assocTemplates', tables.template, 'assocPrintType', 'typeCode', 'code'],
  [tables.templateType, 'assocMappings', tables.mapping, 'assocPrintType', 'typeCode', 'code'],
  [tables.template, 'assocVersions', tables.templateVersion, 'assocTemplate', 'templateId', 'id'],
  [tables.template, 'assocLayout', tables.layout, 'assocTemplate', 'templateId', 'id'],
  [tables.model, 'assocFields', tables.modelField, 'assocModel', 'modelId', 'id'],
  [tables.mapping, 'assocDetails', tables.mappingDetail, 'assocMapping', 'mappingId', 'id'],
  [tables.record, 'assocDetails', tables.recordDetail, 'assocRecord', 'recordId', 'id'],
  [tables.record, 'assocReprintLogs', tables.reprintLog, 'assocRecord', 'recordId', 'id'],
  [tables.templateSnapshot, 'assocDetails', tables.recordDetail, 'assocSnapshot', 'snapshotId', 'id'],
] as const;

function server(underscored = false) {
  const app = mockServer({
    database: { dialect: 'sqlite', storage: ':memory:', underscored, tablePrefix: 'test_' },
    plugins: ['error-handler', 'field-sort', 'data-source-main', 'ui-schema-storage', '@orchisky/plugin-printer'],
  });
  if (!app.db.inDialect('sqlite') || app.db.options.storage !== ':memory:')
    throw new Error('测试只允许使用内存 SQLite');
  return app;
}

async function checkCatalog(db: Database) {
  const rows = await db.getRepository('fields').find({ filter: { collectionName: Object.values(tables) } });
  const fields = new Map<string, { key: string }>();
  for (const row of rows) fields.set(row.get('collectionName') + '.' + row.get('name'), row.toJSON());
  const keys = [];
  for (const [parent, many, child, belongsTo, foreignKey, key] of pairs) {
    const one = child === tables.layout;
    const left = fields.get(parent + '.' + many);
    const right = fields.get(child + '.' + belongsTo);
    const common = { foreignKey, onDelete: 'NO ACTION', constraints: false };
    expect(left, parent + '.' + many).toMatchObject({
      ...common,
      type: one ? 'hasOne' : 'hasMany',
      interface: one ? 'oho' : 'o2m',
      target: child,
      sourceKey: key,
      reverseKey: right?.key,
      uiSchema: { 'x-component': 'AssociationField', 'x-component-props': { multiple: !one }, 'x-read-pretty': true },
    });
    expect(right).toMatchObject({
      ...common,
      type: 'belongsTo',
      interface: one ? 'obo' : 'm2o',
      target: parent,
      targetKey: key,
      reverseKey: left.key,
      uiSchema: { 'x-component': 'AssociationField', 'x-component-props': { multiple: false }, 'x-read-pretty': true },
    });
    expect(fields.get(child + '.' + foreignKey)).toMatchObject({ isForeignKey: true });
    expect(db.referenceMap.getReferences(parent)).toContainEqual(
      expect.objectContaining({
        sourceCollectionName: child,
        sourceField: foreignKey,
        targetField: key,
        onDelete: 'NO ACTION',
      }),
    );
    keys.push(left.key, right.key);
  }
  expect(new Set(keys).size).toBe(18);
  expect(rows.filter((row) => row.get('target'))).toHaveLength(18);
  return keys;
}

it('安装和重新加载主数据源后保留双向关联，内部引用不进入业务表选择器', async () => {
  const app = server();
  try {
    await app.runCommandThrowError('install');
    const initial = await checkCatalog(app.db);
    await app.runCommandThrowError('start');
    expect(await checkCatalog(app.db)).toEqual(initial);
    const hidden = [...Object.values(integrationTables), ...Object.values(mcpTables)];
    expect(await app.db.getRepository('collections').count({ filter: { name: hidden } })).toBe(0);
    expect(app.db.getCollection(integrationTables.scenes).getField('assocPrintType').options.targetKey).toBe('code');
    expect(app.db.getCollection(integrationTables.jobs).getField('assocScene').options.targetKey).toBe('code');
    expect(app.db.getCollection(mcpTables.drafts).getField('assocTemplate').options.foreignKey).toBe('templateId');
  } finally {
    await app.destroy();
  }
});

it('补回单侧缺失的反向字段，不覆盖其他来源的同名表', async () => {
  const app = server();
  try {
    await app.runCommandThrowError('install');
    const db = app.db;
    const fields = db.getModel('fields');
    const where = { collectionName: tables.record, name: 'assocDetails' };
    const reverse = await fields.findOne({ where: { collectionName: tables.recordDetail, name: 'assocRecord' } });
    const bypass = { hooks: false, individualHooks: false };
    await fields.destroy({ where, ...bypass });
    await registerPrinterCollections(db);
    const repaired = await fields.findOne({ where });
    expect(repaired.get('reverseKey')).toBe(reverse.get('key'));
    expect((await reverse.reload()).get('reverseKey')).toBe(repaired.get('key'));
    await checkCatalog(db);

    const table = await db.getRepository('collections').findOne({ filter: { name: tables.record } });
    table.set('origin', 'other-plugin');
    await table.save({ hooks: false });
    await fields.destroy({ where, ...bypass });
    await registerPrinterCollections(db);
    expect(await fields.count({ where })).toBe(0);
  } finally {
    await app.destroy();
  }
});

it.each([false, true])(
  '升级旧登记后可按编码、ID 双向查询，重复执行保留数据和字段配置（下划线 %s）',
  async (underscored) => {
    const app = server(underscored);
    try {
      await app.runCommandThrowError('install');
      const db = app.db;
      const type = await db.getModel(tables.templateType).create({
        code: 'OLD',
        name: '原类型',
        mode: 'DATABASE',
        sourceName: 'orders',
      });
      const template = await db.getModel(tables.template).create({
        code: 'TPL',
        name: '历史模板',
        template: { pages: [] },
        typeCode: 'OLD',
        publishedVersion: 1,
      });
      const templateId = template.get('id');
      await db.getModel(tables.layout).create({ templateId, layout: { enabled: false } });
      await db.getModel(tables.templateVersion).create({
        templateId,
        publishedVersion: 1,
        template: { pages: [] },
        note: '原版',
        publishedBy: '甲',
      });
      const batch = await db.getModel(tables.record).create({
        code: 'B001',
        source: '按钮',
        collectionName: 'orders',
        count: 2,
        printedBy: '甲',
      });
      const snapshot = await db.getModel(tables.templateSnapshot).create({
        digest: 'old',
        code: 'TPL',
        template: { pages: [] },
      });
      const recordId = batch.get('id');
      const snapshotId = snapshot.get('id');
      const label = { recordId, sourceId: '003', code: 'TPL', name: '原名', category: 'LABEL', data: { qty: 7 } };
      const detail = await db.getModel(tables.recordDetail).create({ ...label, snapshotId });
      // 遗留的失效引用也不能阻塞升级、被自动清理或改绑到当前模板。
      const orphan = await db.getModel(tables.recordDetail).create({ ...label, snapshotId: 9001 });
      const original = await Promise.all([template, detail, orphan].map(async (row) => (await row.reload()).toJSON()));

      // 还原旧版元数据。只在隔离库中绕过删列钩子，保留原有物理列和打印数据。
      const fields = db.getModel('fields');
      const where = { collectionName: Object.values(tables), type: ['hasMany', 'hasOne', 'belongsTo'] };
      expect(await fields.destroy({ where, hooks: false, individualHooks: false })).toBe(18);
      const column = await fields.findOne({ where: { collectionName: tables.template, name: 'typeCode' } });
      const options = { ...column.getDataValue('options') };
      delete options.isForeignKey;
      options.uiSchema = { ...options.uiSchema, title: '原来的自定义标题' };
      await column.update({ options }, { hooks: false });

      const { afterSync } = await app.pm.get('@orchisky/plugin-printer').loadMigrations();
      const upgrade = afterSync.find((item) => item.name.startsWith('20261231000001-print-associations/'));
      expect(!!upgrade).toBe(true);
      await upgrade.up();
      const keys = await checkCatalog(db);
      await upgrade.up();
      await app.runCommandThrowError('start');
      expect(await checkCatalog(app.db)).toEqual(keys);
      expect((await column.reload()).toJSON()).toMatchObject({
        isForeignKey: true,
        uiSchema: { title: '原来的自定义标题' },
      });
      for (const [index, row] of [template, detail, orphan].entries()) {
        expect((await row.reload()).toJSON()).toEqual(original[index]);
      }
      const read = async (name: string, filterByTk: number | string, ...appends: string[]) =>
        (await app.db.getRepository(name).findOne({ filterByTk, appends })).toJSON();
      expect(await read(tables.templateType, type.get('id'), 'assocTemplates')).toMatchObject({
        assocTemplates: [{ id: templateId }],
      });
      expect(await read(tables.template, templateId, 'assocPrintType', 'assocVersions', 'assocLayout')).toMatchObject({
        assocPrintType: { code: 'OLD' },
        assocVersions: [{ note: '原版' }],
        assocLayout: { layout: { enabled: false } },
      });
      expect(await read(tables.recordDetail, detail.get('id'), 'assocRecord', 'assocSnapshot')).toMatchObject({
        assocRecord: { code: 'B001' },
        assocSnapshot: { digest: 'old' },
      });
      expect(await read(tables.recordDetail, orphan.get('id'), 'assocSnapshot')).toMatchObject({
        snapshotId: 9001,
        assocSnapshot: null,
      });
      expect(await read(tables.templateSnapshot, snapshotId, 'assocDetails')).toMatchObject({
        assocDetails: [{ sourceId: '003', data: { qty: 7 } }],
      });
      const qi = db.sequelize.getQueryInterface();
      for (const [name, unique, ...fields] of [
        [tables.layout, true, 'templateId'],
        [mcpTables.drafts, true, 'templateId'],
        [tables.templateVersion, true, 'templateId', 'publishedVersion'],
        [tables.modelField, true, 'modelId', 'path'],
        [tables.mapping, true, 'typeCode', 'collectionName'],
        [tables.mappingDetail, true, 'mappingId', 'modelField'],
        [tables.template, false, 'typeCode', 'enabled'],
        [tables.recordDetail, false, 'recordId'],
        [tables.recordDetail, false, 'snapshotId'],
        [integrationTables.jobs, false, 'createdAt'],
      ] as const) {
        const model = db.getModel(name);
        const indexes = await qi.showIndex(model.tableName);
        if (!Array.isArray(indexes)) throw new Error('无法读取索引 ' + name);
        const columns = fields.map((key) => model.rawAttributes[key].field);
        const matching = indexes.filter((index) => index.fields[0].attribute === columns[0]);
        expect(matching, name).toHaveLength(1);
        expect(matching[0], name).toMatchObject({ unique, fields: columns.map((attribute) => ({ attribute })) });
      }
    } finally {
      await app.destroy();
    }
  },
);

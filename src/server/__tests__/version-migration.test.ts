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

import { DataTypes, mockDatabase } from '@nocobase/database';
import { expect, it } from 'vitest';
import { fingerprint } from '../actions/snapshots';
import templates from '../collections/templates';
import templateVersion from '../collections/template_version';
import layouts from '../collections/layouts';
import receipts from '../collections/mcp_drafts';
import types from '../collections/template_type';
import batches from '../collections/record';
import details from '../collections/record_detail';
import snapshots from '../collections/template_snapshot';
import NormalizeDetails from '../migrations/20261224000003-normalize-print-details';
import UpgradeVersions from '../migrations/20261224000004-template-versions';
import UpgradeHooks from '../migrations/20261230000001-print-hooks';

const template = { panels: [{ width: 50, height: 50 }] };
const layout = { enabled: false };
const original = { name: '历史模板', template, enabled: false, version: 7, priority: 6, rules: { $and: [] } };
const printed = { recordId: 1, sourceId: '037', name: '原名称', category: 'LABEL', data: { serial: '037' } };

function database(underscored: boolean) {
  const db = mockDatabase({ dialect: 'sqlite', storage: ':memory:', tablePrefix: 'check_', underscored });
  const queryInterface = db.sequelize.getQueryInterface();
  return { db, sequelize: db.sequelize, queryInterface };
}

it.each([false, true])('Hook 迁移补齐旧表缺列，重复执行保留现有绑定和历史数据（下划线 %s）', async (underscored) => {
  const context = database(underscored);
  const { db, queryInterface } = context;
  try {
    const type = db.collection(types).model;
    const batch = db.collection(batches).model;
    const detail = db.collection(details).model;
    await db.sync();
    const item = await type.create({ code: 'OLD', name: '旧类型', mode: 'DATABASE', sourceName: 'orders' });
    const log = await batch.create({
      code: 'OLD',
      source: '按钮',
      collectionName: 'orders',
      count: 1,
      printedBy: '甲',
    });
    const label = await detail.create({ ...printed, code: 'OLD', snapshotId: 1, recordId: log.get('id') });
    // 模拟服务已加载新模型，但本地库仍保留上版物理结构。
    for (const [model, names] of [
      [type, ['beforeHook', 'afterHook']],
      [batch, ['hookBinding']],
      [detail, ['splitIndex', 'copyIndex']],
    ] as const) {
      for (const name of names) {
        await queryInterface.removeColumn(model.getTableName(), model.rawAttributes[name].field);
      }
    }
    const migration = new UpgradeHooks(context);
    await migration.up();
    expect((await item.reload()).toJSON()).toMatchObject({ code: 'OLD', beforeHook: null, afterHook: null });
    expect((await log.reload()).toJSON()).toMatchObject({ code: 'OLD', hookBinding: null });
    expect((await label.reload()).toJSON()).toMatchObject({ sourceId: '037', splitIndex: null, copyIndex: null });
    await item.update({ beforeHook: 'box.split' });
    await migration.up();
    expect((await item.reload()).get('beforeHook')).toBe('box.split');
  } finally {
    await db.close();
  }
});

it.each([false, true])('跨批迁移旧模板，四条件同时成立才保留 MCP 草稿（下划线 %s）', async (underscored) => {
  const context = database(underscored);
  const { db, queryInterface } = context;
  try {
    const source = db.collection(templates).model;
    const history = db.collection(templateVersion).model;
    const configs = db.collection(layouts).model;
    const mcp = db.collection(receipts).model;
    const logs = db.collection(details).model;
    db.collection(snapshots);
    const upgrade = new UpgradeVersions(context);
    await db.sync();
    await upgrade.up();
    expect(await history.count()).toBe(0);
    await source.bulkCreate(Array.from({ length: 50 }, (_, i) => ({ ...original, code: 'OLD' + i })));
    const legacy = await source.create({ ...original, code: 'OLD', typeCode: 'demo', enabled: true });
    const templateId = legacy.get('id');
    await configs.create({ templateId, layout });
    for (const code of ['unconfirmed', 'enabled', 'bound', 'printed']) {
      const row = await source.create({
        ...original,
        code,
        enabled: code === 'enabled',
        typeCode: code === 'bound' ? 'material' : null,
      });
      await mcp.create({ draftKey: code, templateId: row.get('id') });
    }
    await logs.create({ ...printed, snapshotId: 1, code: 'printed' });

    // 模拟不带版本字段的旧物理表，验证同步补列时不会把旧行误标为新草稿。
    for (const model of [source, logs]) {
      await queryInterface.removeColumn(model.tableName, model.rawAttributes.publishedVersion.field);
    }
    await db.sync();
    expect(await source.count({ where: { publishedVersion: null } })).toBe(55);
    await upgrade.up();
    await source.create({ ...original, code: 'new', publishedVersion: 0 });
    await upgrade.up();
    expect(await history.count()).toBe(54);
    expect(await source.count({ where: { publishedVersion: 1 } })).toBe(54);
    const drafts = await source.findAll({ where: { publishedVersion: 0 } });
    expect(drafts.map((row) => row.get('code')).sort()).toEqual(['new', 'unconfirmed']);
    expect((await source.findByPk(templateId)).toJSON()).toMatchObject({
      ...original,
      enabled: true,
      typeCode: 'demo',
      code: 'OLD',
      archived: false,
      publishedVersion: 1,
      updatedAt: legacy.get('updatedAt'),
    });
    expect((await configs.findOne({ where: { templateId } })).get('layout')).toEqual(layout);
    expect((await logs.findOne()).toJSON()).toMatchObject({ ...printed, code: 'printed', publishedVersion: null });
    const first = await history.findOne({ where: { templateId } });
    expect(first.toJSON()).toMatchObject({
      templateId,
      publishedVersion: 1,
      template,
      publishedBy: '系统升级',
      note: '存量模板升级',
    });
    await expect(
      history.create({ templateId, template, publishedVersion: 1, note: '重复', publishedBy: '测试' }),
    ).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' });
  } finally {
    await db.close();
  }
});

it('中途写入失败时整批回滚，重试保留原业务版本号', async () => {
  const context = database(false);
  const { db } = context;
  try {
    const source = db.collection(templates).model;
    const history = db.collection(templateVersion).model;
    db.collection(receipts);
    db.collection(details);
    const upgrade = new UpgradeVersions(context);
    await db.sync();
    const old = await source.create({ ...original, code: 'ROLLBACK' });
    source.addHook('beforeBulkUpdate', 'stopVersionMigration', () => {
      throw new Error('模拟模板指针写入失败');
    });
    await expect(upgrade.up()).rejects.toThrow('模拟模板指针写入失败');
    source.removeHook('beforeBulkUpdate', 'stopVersionMigration');
    expect(await history.count()).toBe(0);
    expect((await old.reload()).get('publishedVersion')).toBeNull();
    await upgrade.up();
    expect((await old.reload()).toJSON()).toMatchObject({ version: 7, publishedVersion: 1 });
    expect(await history.count()).toBe(1);
  } finally {
    await db.close();
  }
});

it('旧明细引用了缺失、损坏或错误的快照时保留原版式，修复后可重试', async () => {
  const context = database(true);
  const { db, queryInterface } = context;
  try {
    const logs = db.collection(details).model;
    const history = db.collection(snapshots).model;
    await db.sync();
    const table = logs.tableName;
    const code = 'OLD';
    const snapshotId = 17;
    const log = await logs.create({ ...printed, code, snapshotId });
    await queryInterface.addColumn(table, 'template', { type: DataTypes.JSON });
    await queryInterface.addColumn(table, 'layout', { type: DataTypes.JSON });
    await queryInterface.bulkUpdate(
      table,
      { template: JSON.stringify(template), layout: JSON.stringify(layout) },
      { id: log.get('id') },
    );
    const normalize = new NormalizeDetails(context);
    await expect(normalize.up()).rejects.toThrow('快照缺失或不匹配');
    const digest = fingerprint(code, { template, layout });
    const snap = await history.create({ id: snapshotId, code, digest, template, layout: { enabled: true } });
    await expect(normalize.up()).rejects.toThrow('快照校验失败');
    await snap.update({ digest: fingerprint(code, { template, layout: { enabled: true } }) });
    await expect(normalize.up()).rejects.toThrow('快照缺失或不匹配');
    const columns = await queryInterface.describeTable(table);
    expect(columns.template).toBeDefined();
    expect(columns.layout).toBeDefined();
    await snap.update({ layout, digest });
    await normalize.up();
    expect((await queryInterface.describeTable(table)).template).toBeUndefined();
    expect((await log.reload()).get('snapshotId')).toBe(snapshotId);
  } finally {
    await db.close();
  }
});

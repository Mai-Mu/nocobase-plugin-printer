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

import { mockServer, MockServer, ExtendedAgent } from '@nocobase/test';
import { DataTypes, mockDatabase, type BelongsToManyRepository } from '@nocobase/database';
import { fingerprint } from '../actions/snapshots';
import { registerPrinterCollections } from '../catalog';
import recordDetail from '../collections/record_detail';
import templateSnapshot from '../collections/template_snapshot';
import UpgradePrinter from '../migrations/20261216000001-print-settings';
import PrepareSnapshots from '../migrations/20261224000002-prepare-snapshot-id';
import NormalizeDetails from '../migrations/20261224000003-normalize-print-details';
import { mcpTables, tables } from '../tables';
import { RenderFailure, RenderQueue } from '../render-queue';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const page = { pageUid: 'printPage', blockUid: 'printBlock' };
const template = {
  schemaVersion: 1,
  pages: [
    {
      width: 5,
      height: 5,
      elements: [{ id: 'a', type: 'text', width: 4, height: 4, value: 'test', formatter: 'function(){return 42}' }],
    },
  ],
};
const layout = {
  enabled: true,
  layoutVersion: 2,
  x: 5,
  y: 1,
  width: 35,
  height: 5,
  leftMargin: 1,
  horizontalGap: 2,
  offsetX: 0,
  offsetY: 0,
};

it.each([false, true])('升级后明细只存非空快照引用，重复升级保留业务数据和索引（下划线 %s）', async (underscored) => {
  const db = mockDatabase({ dialect: 'sqlite', storage: ':memory:', underscored, tablePrefix: 'check_' });
  try {
    const context = { db, sequelize: db.sequelize, queryInterface: db.sequelize.getQueryInterface() };
    const prepare = new PrepareSnapshots(context);
    const normalize = new NormalizeDetails(context);
    await prepare.up();
    const detail = db.collection(recordDetail);
    const versions = db.collection(templateSnapshot);
    const qi = context.queryInterface;
    const table = detail.model.tableName;
    const column = detail.model.rawAttributes.snapshotId.field;
    const quote = (name: string) => qi.quoteIdentifier(name);
    await db.sync();
    await normalize.up();
    // 模拟升级前只有内联版式的物理表，当前模型仍然是新版本。
    await qi.removeColumn(table, column);
    await qi.addColumn(table, 'template', { type: DataTypes.JSON, allowNull: false });
    await qi.addColumn(table, 'layout', { type: DataTypes.JSON });
    const stamp = new Date('2026-01-01T00:00:00Z');
    const key = (name: string) => detail.model.rawAttributes[name].field;
    const fields = [
      key('createdAt'),
      key('updatedAt'),
      key('recordId'),
      key('sourceId'),
      'code',
      'name',
      'category',
      'data',
      'template',
      'layout',
    ];
    for (const serial of ['037', '038']) {
      await db.sequelize.query(
        `INSERT INTO ${quote(table)} (${fields.map(quote).join(',')}) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        {
          replacements: [
            stamp,
            stamp,
            1,
            serial,
            'OLD',
            '旧模板',
            'LABEL',
            JSON.stringify({ serial }),
            JSON.stringify(template),
            JSON.stringify(layout),
          ],
        },
      );
    }
    await prepare.up();
    await db.sync();
    await normalize.up();
    await prepare.up();
    await db.sync();
    await normalize.up();
    const columns = await qi.describeTable(table);
    expect(columns[column].allowNull).toBe(false);
    expect(columns.template).toBeUndefined();
    expect(columns.layout).toBeUndefined();
    const rows = await detail.model.findAll({ order: [['id', 'ASC']] });
    expect(rows.map((row) => row.get('data'))).toEqual([{ serial: '037' }, { serial: '038' }]);
    expect(rows[0].get('updatedAt')).toEqual(stamp);
    const snapshotId = rows[0].get('snapshotId');
    expect(snapshotId).toBeTruthy();
    expect(rows[1].get('snapshotId')).toEqual(snapshotId);
    expect(await versions.model.count()).toBe(1);
    const saved = (await versions.model.findByPk(snapshotId)).toJSON();
    expect(saved).toMatchObject({ code: 'OLD', template, layout });
    const { id, ...duplicate } = saved;
    await expect(versions.model.create(duplicate)).rejects.toMatchObject({ name: 'SequelizeUniqueConstraintError' });
    const { id: last, ...values } = rows[1].toJSON();
    expect((await detail.model.create(values)).get('id')).toBeGreaterThan(last);
    expect(await qi.showIndex(table)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fields: [expect.objectContaining({ attribute: key('recordId') })] }),
      ]),
    );
  } finally {
    await db.close();
  }
});

describe('打印工作台接口', () => {
  let app: MockServer;
  let root: ExtendedAgent;
  let member: ExtendedAgent;
  let other: ExtendedAgent;
  const post = (action: string, values: Record<string, unknown>) =>
    root.resource('printer')[action]({
      ...page,
      ...(['update', 'destroy'].includes(action) ? { filterByTk: values.id } : {}),
      values,
    });

  beforeAll(async () => {
    app = mockServer({
      database: { dialect: 'sqlite', storage: ':memory:' },
      registerActions: true,
      acl: true,
      plugins: [
        'acl',
        'error-handler',
        'field-sort',
        'users',
        'ui-schema-storage',
        'data-source-main',
        'auth',
        'data-source-manager',
        'collection-tree',
        'system-settings',
        'client',
        '@orchisky/plugin-printer',
      ],
    });
    // 引导测试库前再次确认连接，禁止读写工作台的持久库。
    if (app.db.sequelize.getDialect() !== 'sqlite' || app.db.options.storage !== ':memory:') {
      throw new Error('测试只允许使用内存 SQLite');
    }
    await app.runCommandThrowError('install');
    await app.runCommandThrowError('start');
    app.db.collection({
      name: 'testOrders',
      fields: [
        { type: 'string', name: 'code' },
        { type: 'string', name: 'privateNote' },
        { type: 'integer', name: 'printCount' },
        { type: 'hasMany', name: 'lines', target: 'testLines', foreignKey: 'orderId', interface: 'o2m' },
        { type: 'belongsTo', name: 'buyer', target: 'testBuyers', foreignKey: 'buyerId', interface: 'm2o' },
      ],
    });
    app.db.collection({
      name: 'testLines',
      fields: [
        { type: 'string', name: 'part' },
        { type: 'integer', name: 'orderId' },
        { type: 'string', name: 'secret' },
      ],
    });
    app.db.collection({ name: 'testBuyers', fields: [{ type: 'string', name: 'title' }] });
    await app.db.sync();
    const users = app.db.getRepository('users');
    await app.db.getRepository('roles').create({ values: { name: 'unassigned', allowNewMenu: false } });
    root = await app.agent().login(await users.create({ values: { roles: ['root'] } }));
    member = await app.agent().login(await users.create({ values: { roles: ['member'] } }));
    other = await app.agent().login(await users.create({ values: { roles: ['unassigned'] } }));
    await app.db.getRepository('desktopRoutes').create({
      values: {
        type: 'page',
        schemaUid: page.pageUid,
        children: [{ type: 'tabs', schemaUid: 'printTab', hidden: true }],
      },
    });
    await app.db.getRepository<any>('uiSchemas').insert({
      'x-uid': page.pageUid,
      'x-component': 'Page',
      properties: {
        tab: {
          'x-uid': 'printTab',
          'x-component': 'Grid',
          'x-async': true,
          properties: {
            printer: { 'x-uid': page.blockUid, 'x-component': 'PrinterBlock' },
            action: {
              'x-component': 'PrinterAction',
              'x-uid': 'printAction',
              'x-component-props': {
                printConfig: {
                  printMode: 'auto',
                  collectionName: 'testOrders',
                  typeCode: 'button',
                  selectionMode: 'single',
                  source: '测试按钮',
                },
              },
            },
            fixedAction: {
              'x-component': 'PrinterAction',
              'x-uid': 'fixedAction',
              'x-component-props': {
                printConfig: {
                  printMode: 'fixed',
                  templateCode: 'TEST-FIXED',
                  title: '固定打印',
                  collectionName: 'testOrders',
                },
              },
            },
            switchAction: {
              'x-component': 'PrinterAction',
              'x-uid': 'switchAction',
              'x-component-props': {
                printConfig: {
                  printMode: 'auto',
                  typeCode: 'switchTest',
                  collectionName: 'testOrders',
                  previewBeforePrint: true,
                },
              },
            },
            exportAction: {
              'x-component': 'PrinterAction',
              'x-uid': 'exportAction',
              'x-component-props': {
                printConfig: {
                  printMode: 'fixed',
                  templateCode: 'PDF-TEST',
                  collectionName: 'testOrders',
                  previewBeforePrint: true,
                },
              },
            },
            emptyAction: { 'x-component': 'PrinterAction', 'x-uid': 'emptyAction' },
            text: { 'x-uid': 'textBlock', 'x-component': 'Text' },
          },
        },
      },
    });
  });

  afterAll(async () => {
    await app?.destroy();
  });

  it('按已保存的页面、页签、区块和登录角色授权', async () => {
    const list = (agent: ExtendedAgent, query: object) => agent.resource('printer').list(query);
    const visible = await list(root, page);
    expect(visible.status, JSON.stringify(visible.body.errors)).toBe(200);
    expect((await list(member, { ...page, pageUid: 'printTab' })).status).toBe(200);
    expect((await list(other, page)).status).toBe(403);
    expect((await list(member, {})).status).toBe(403);
    expect((await list(member, { ...page, blockUid: 'textBlock' })).status).toBe(403);
    expect((await list(member, { ...page, pageUid: 'other' })).status).toBe(403);
    expect([401, 403]).toContain((await list(app.agent(), page)).status);
  });

  it('仅授予菜单页而未授权对应页签时不可读写', async () => {
    const routes = app.db.getRepository('desktopRoutes');
    const menu = await routes.findOne({ filter: { schemaUid: page.pageUid } });
    const tab = await routes.findOne({ filter: { schemaUid: 'printTab' } });
    const grants = app.db.getRepository('rolesDesktopRoutes');
    const roleName = 'unassigned';
    await grants.create({ values: { roleName, desktopRouteId: menu.get('id') } });
    // 平台会自动补发默认隐藏页签权限，这里单独回收页签授权。
    await grants.destroy({ filter: { roleName, desktopRouteId: tab.get('id') } });
    try {
      expect((await other.resource('printer').list(page)).status).toBe(403);
      const write = await other.resource('printer').create({ ...page, values: { name: '无权创建', template } });
      expect(write.status).toBe(403);
    } finally {
      await grants.destroy({ filter: { roleName } });
    }
  });

  it('主数据源显示全部打印表和字段，重复登记保留原有标识', async () => {
    const names = Object.values(tables);
    const readCatalog = async () => {
      const res = await root.resource('collections').list({
        filter: { name: { $in: names }, hidden: false },
        appends: ['fields'],
        paginate: false,
      });
      expect(res.status, JSON.stringify(res.body.errors)).toBe(200);
      expect(res.body.data).toHaveLength(names.length);
      const keys: string[] = [];
      for (const name of names) {
        const entry = res.body.data.find((row) => row.name === name);
        expect(entry).toMatchObject({ from: 'db2cm', hidden: false, title: expect.stringMatching(/\S/) });
        keys.push(name + ':' + entry.key);
        const model = app.db.getModel(name);
        const fields = [...Object.keys(model.rawAttributes), ...Object.keys(model.associations)];
        expect(entry.fields.map((field) => field.name).sort()).toEqual(fields.sort());
        for (const field of entry.fields) {
          expect(field.interface).toMatch(/\S/);
          expect(field.uiSchema?.title).toMatch(/\S/);
          keys.push(name + '.' + field.name + ':' + field.key);
        }
      }
      return keys.sort();
    };
    const installed = await readCatalog();
    await registerPrinterCollections(app.db);
    expect(await readCatalog()).toEqual(installed);
  });

  it('补齐旧登记中缺少的字段，保留原有打印表结构', async () => {
    // 仅在内存库移除一条字段元数据，绕过字段删除钩子，模拟物理列已存在但尚未登记。
    const where = { collectionName: tables.template, name: 'requiredFields' };
    const metadata = app.db.getModel('fields');
    expect(await metadata.destroy({ where, hooks: false, individualHooks: false })).toBe(1);
    await registerPrinterCollections(app.db);
    const restored = await app.db.getRepository('fields').findOne({ filter: where });
    expect(restored?.get('type')).toBe('json');
    expect(restored?.get('interface')).toBeTruthy();
    expect((await root.resource('printer').list(page)).status).toBe(200);
  });

  it('底表的普通读写和隐式写入接口不可绕过页面', async () => {
    for (const name of [...Object.values(tables), ...Object.values(mcpTables)]) {
      expect((await root.resource(name).list()).status).toBe(403);
      expect((await root.resource(name).firstOrCreate()).status).toBe(403);
      expect((await member.resource(name).list()).status).toBe(403);
    }
  });

  it('原生关联资源沿用底表的读写限制', async () => {
    for (const resource of [
      tables.template + '.assocVersions',
      tables.layout + '.assocTemplate',
      tables.recordDetail + '.assocSnapshot',
      mcpTables.drafts + '.assocTemplate',
    ]) {
      expect((await root.resource(resource, 1).list()).status, resource).toBe(403);
      expect((await root.resource(resource, 1).create({ values: {} })).status, resource).toBe(403);
    }
  });

  it('列表分页、详情、保存、共享拼版、复制和删除', async () => {
    const res = await post('create', { name: '测试模板', template });
    expect(res.status, JSON.stringify(res.body.errors)).toBe(200);
    const { id, code, version } = res.body.data;
    expect(version).toBe(1);
    const list = await member.resource('printer').list({ ...page, search: code, pageSize: 1 });
    expect(list.body.meta).toMatchObject({ count: 1, page: 1, pageSize: 1, totalPage: 1 });
    expect(list.body.data[0]).toMatchObject({ id, code, version, width: 5, height: 5, panelCount: 1, elementCount: 1 });
    expect(list.body.data[0]).not.toHaveProperty('template');
    const detail = await member.resource('printer').get({ ...page, code });
    expect(detail.body.data).toMatchObject({ id, code, template, layout: null });
    expect(typeof detail.body.data.updatedAt).toBe('string');
    const mismatched = await root
      .resource('printer')
      .update({ ...page, filterByTk: id + 1, values: { id, version, name: '不匹配' } });
    expect(mismatched.status).toBe(400);
    const updated = await post('update', { id, version, name: '更新', template });
    expect(updated.status, JSON.stringify(updated.body.errors)).toBe(200);
    expect(updated.body.data).toMatchObject({ id, code, name: '更新', version: 2 });
    const saved = await post('saveLayout', { id, version: 2, layout });
    expect(saved.body.data).toMatchObject({ layout, version: 3 });
    const copy = await post('copy', { id, name: '复制' });
    expect(copy.body.data).toMatchObject({ name: '复制', template, layout, version: 1 });
    expect(copy.body.data.code).not.toBe(code);
    const disabled = await post('saveLayout', { id, version: 3, layout: { ...layout, enabled: false } });
    expect(disabled.body.data).toMatchObject({ layout: { enabled: false }, version: 4 });
    for (const action of ['saveLayout', 'update', 'destroy']) {
      expect((await post(action, { id, version: 2, layout, template })).status).toBe(409);
    }
    expect((await post('destroy', { id, version: 4 })).body.data).toEqual({ id });
    expect((await root.resource('printer').get({ ...page, id })).status).toBe(404);
    expect(await app.db.getRepository('o_printer_layout').count({ filter: { templateId: id } })).toBe(0);
    const copied = await root.resource('printer').get({ ...page, id: copy.body.data.id });
    expect(copied.body.data).toMatchObject({ template, layout });
  });

  it('按新画板尺寸校验并一起保存模板和拼版，失败时保留旧版本', async () => {
    const old = { schemaVersion: 1, pages: [{ width: 100, height: 70, elements: [] }] };
    const { id, version } = (await post('create', { name: '旧尺寸', template: old })).body.data;
    const changes = { id, version, name: '新尺寸', template, layout };
    expect((await post('update', { ...changes, layout: { ...layout, width: 25 } })).status).toBe(400);
    const record = await root.resource('printer').get({ ...page, id });
    expect(record.body.data).toMatchObject({ name: '旧尺寸', template: old, layout: null, version });
    const saved = await post('update', changes);
    expect(saved.body.data).toMatchObject({ name: '新尺寸', template, layout, version: version + 1 });
    expect((await post('update', changes)).status).toBe(409);
  });

  it('校验模板结构、拼版几何及活动画板，拒绝旧协议和外层封装', async () => {
    expect((await post('create', { name: '无效', template: {} })).status).toBe(400);
    for (const old of [{ panels: [] }, { template: JSON.stringify(template) }])
      expect((await post('create', { name: '旧协议', template: old })).status).toBe(400);
    const multiple = { schemaVersion: 1, pages: [{ width: 100, height: 70, elements: [] }, ...template.pages] };
    expect((await post('create', { name: '超宽', template: multiple, layout })).status).toBe(400);
    const result = await post('create', { name: '多画板', template: multiple, layout, panelIndex: 1 });
    expect(result.body.data).toMatchObject({ template: multiple, layout });
    const { id, version, code } = result.body.data;
    const list = await member.resource('printer').list({ ...page, search: code });
    expect(list.body.data[0]).toMatchObject({ width: 100, height: 70, panelCount: 2, elementCount: 1 });
    expect((await post('saveLayout', { id, version, layout, panelIndex: 2 })).status).toBe(400);
    expect((await post('saveLayout', { id, version, layout, panelIndex: 1 })).status).toBe(200);
  });

  const ok = async (action: string, values: Record<string, any>) => {
    const res = await post(action, values);
    expect(res.status, action + ': ' + JSON.stringify(res.body.errors)).toBe(200);
    return res.body.data;
  };
  const live = (values: Record<string, any>) => ok('publish', { enableOnPublish: values.enabled !== false, ...values });
  const ref = ({ id, version }) => ({ id, version });
  const archiveTemplate = async (item: any) => {
    const { bindings } = await ok('archiveImpact', ref(item));
    return ok('archive', { ...ref(item), bindings });
  };
  const setting = (kind: string, item: any) => ok('saveSetting', { kind, item });
  const addType = (code: string) => setting('type', { code, name: code, mode: 'DATABASE', sourceName: 'testOrders' });
  const addOrder = async (code: string, buyerId?: number) => {
    const row = await app.db
      .getRepository('testOrders')
      .create({ values: { code, buyerId, privateNote: '仅用于权限校验' } });
    return row.get('id');
  };
  const count = async (id: number) =>
    (await app.db.getRepository('testOrders').findOne({ filterByTk: id })).get('printCount');

  it('旧格式和不完整记录保持原样，可归档，不能覆盖新模板的匹配、试印与计数', async () => {
    const { code: typeCode } = await addType('mixedRelease');
    const id = await addOrder('mixed-order');
    const before = await count(id);
    const db = app.db.getRepository(tables.template);
    const active = await live({ name: '可用版式', typeCode, template });
    const request = { typeCode, collectionName: 'testOrders', ids: [id] };
    for (const invalid of [{ panels: [] }, { schemaVersion: 1, pages: [{ width: 10, height: 5 }] }]) {
      expect((await post('create', { name: '禁止导入', typeCode, template: invalid })).status).toBe(400);
      const old = await live({ name: '历史记录', typeCode, priority: 20, template });
      await db.update({ filterByTk: old.id, values: { template: invalid } });
      const list = (await root.resource('printer').list({ ...page, typeCode })).body.data;
      expect(list).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: old.code, unsupported: true }),
          expect.objectContaining({ code: active.code, elementCount: 1 }),
        ]),
      );
      const fixed = { ...request, printMode: 'fixed', templateCode: old.code };
      expect((await post('prepare', fixed)).status).toBe(400);
      expect((await ok('prepare', { ...request, printMode: 'auto' })).groups.map((g) => g.code)).toEqual([active.code]);
      expect((await ok('match', { ...request, printMode: 'manual' })).map((g) => g.code)).toEqual([active.code]);
      expect((await archiveTemplate(old)).archived).toBe(true);
      expect((await db.findOne({ filterByTk: old.id })).get('template')).toEqual(invalid);
    }
    expect(await count(id)).toBe(before);
  });

  it('保存草稿隔离业务取数，历史恢复再发布递增版本号并拦截同版式的旧预览', async () => {
    const { code: typeCode } = await addType('v1Release');
    const orderId = await addOrder('v1-a');
    const draft = await ok('create', { name: '首版测试', enabled: true, typeCode, template });
    const { code } = draft;
    expect(draft).toMatchObject({ publishedVersion: 0, enabled: false, hasDraft: true });
    const input = { collectionName: 'testOrders', printMode: 'fixed', templateCode: code, ids: [orderId] };
    expect((await post('prepare', input)).status).toBe(404);
    const first = await ok('publish', { ...ref(draft), enableOnPublish: true });
    expect(first).toMatchObject({ publishedVersion: 1, enabled: true, hasDraft: false });
    const preview = await ok('prepare', input);
    expect(preview.groups[0]).toMatchObject({ publishedVersion: 1, template });
    const changed = {
      schemaVersion: 1,
      pages: [
        {
          width: 5,
          height: 5,
          elements: [{ id: 'a', type: 'text', width: 5, height: 5, value: { field: 'code' }, required: true }],
        },
      ],
    };
    const edited = await ok('update', { ...ref(first), template: changed });
    expect(edited).toMatchObject({
      publishedVersion: 1,
      template: changed,
      publishedTemplate: template,
      hasDraft: true,
    });
    expect((await ok('prepare', input)).groups[0]).toMatchObject({ template, publishedVersion: 1 });
    const stale = await post('publish', { ...ref(first), note: '过期' });
    expect(stale.status).toBe(409);
    expect(stale.body.errors[0].message).toContain(edited.editedBy);
    expect((await post('publish', { ...ref(edited), note: '  ', name: '不应写入' })).status).toBe(400);
    const second = await ok('publish', { ...ref(edited), note: '打印编号' });
    expect(second).toMatchObject({
      name: '首版测试',
      publishedVersion: 2,
      enabled: true,
      hasDraft: false,
      requiredFields: ['code'],
    });
    expect((await post('publish', { ...ref(second), template: structuredClone(changed), note: '未改' })).status).toBe(
      400,
    );
    const restored = await ok('restoreVersion', { ...ref(second), publishedVersion: 1 });
    expect(restored).toMatchObject({ restoredFrom: 1, hasDraft: true, template, publishedTemplate: changed });
    expect((await ok('prepare', input)).groups[0]).toMatchObject({ publishedVersion: 2, template: changed });
    const configured = await ok('update', { ...ref(restored), priority: 9, enabled: false });
    expect(configured).toMatchObject({
      publishedVersion: 2,
      hasDraft: true,
      priority: 9,
      restoredFrom: 1,
      template,
      publishedTemplate: changed,
    });
    expect((await post('prepare', input)).status).toBe(404);
    expect((await post('update', { ...ref(restored), enabled: true })).status).toBe(409);
    const enabled = await ok('update', { ...ref(configured), enabled: true });
    expect((await ok('prepare', input)).groups[0]).toMatchObject({ publishedVersion: 2, template: changed });
    const clean = await ok('discardDraft', ref(enabled));
    expect(clean).toMatchObject({ hasDraft: false, template: changed });
    const third = await ok('publish', { ...ref(clean), template, note: '恢复自 V1' });
    expect(third.publishedVersion).toBe(3);
    expect((await post('issue', { ...input, snapshot: preview.snapshot })).status).toBe(409);
    expect(await count(orderId)).toBeNull();
    const { batchId } = await ok('issue', { ...input, snapshot: (await ok('prepare', input)).snapshot });
    expect((await ok('record', { id: batchId })).details[0].publishedVersion).toBe(3);
    const history = await ok('versions', { code, page: 2, pageSize: 1 });
    expect(history).toMatchObject({ count: 3, versions: [{ publishedVersion: 2, note: '打印编号' }] });
    expect(history.versions[0]).not.toHaveProperty('template');
    expect((await ok('versionDetail', { code, publishedVersion: 2 })).template).toEqual(changed);
    expect((await post('versionDetail', { code, publishedVersion: 4 })).status).toBe(404);
    expect(
      (await member.resource('printer').versions({ ...page, blockUid: 'printAction', values: { code } })).status,
    ).toBe(403);
  });

  it('未发布的必填字段不阻止当前打印。发布后旧预览失效，新预览按新版检查', async () => {
    const { code: typeCode } = await addType('releaseRequired');
    const id = await addOrder('release-required');
    const other = await addOrder('release-control');
    const initial = await live({ name: '发布必填', template, typeCode });
    const input = { collectionName: 'testOrders', printMode: 'auto', typeCode, ids: [id] };
    const pending = await ok('prepare', input);
    const control = { ...input, ids: [other] };
    const draft = await ok('update', {
      ...ref(initial),
      template: {
        schemaVersion: 1,
        pages: [
          {
            width: 5,
            height: 5,
            elements: [{ id: 'a', type: 'text', width: 5, height: 5, value: { field: 'buyer.title' }, required: true }],
          },
        ],
      },
    });
    const preview = await ok('prepare', control);
    expect(preview.groups[0]).not.toHaveProperty('draftTemplate');
    expect((await ok('issue', { ...input, snapshot: pending.snapshot })).batchId).toBeTruthy();
    await ok('publish', { ...ref(draft), note: '新增客户名称必填' });
    expect((await post('issue', { ...control, snapshot: preview.snapshot })).status).toBe(409);
    const latest = await post('prepare', control);
    expect(latest.status).toBe(400);
    expect(JSON.stringify(latest.body.errors)).toContain('buyer.title');
    expect(await count(other)).toBeNull();
  });

  it('复制模板取消拼版，不更改版式与原件', async () => {
    const source = { ...template, variables: { customer: '保留' } };
    const original = await ok('create', { name: '外部模板', template: source, layout });
    const copy = await ok('copy', { ...ref(original), copyLayout: false });
    expect(copy.layout).toBeNull();
    expect(copy.template).toEqual(source);
    const saved = await root.resource('printer').get({ ...page, id: original.id });
    expect(saved.body.data).toMatchObject({ template: source, layout });
  });

  it('拼版按正式版校验，草稿尺寸可以不同，发布时重新核对所有画板', async () => {
    const large = {
      schemaVersion: 1,
      pages: [
        { ...template.pages[0], width: 10, height: 10, elements: [{ ...template.pages[0].elements[0], id: 'wide' }] },
      ],
    };
    const first = await ok('publish', { name: '未绑定', template, layout });
    expect(first).toMatchObject({ enabled: false, publishedVersion: 1 });
    const edited = await ok('update', { ...ref(first), template: large });
    const saved = await ok('saveLayout', { ...ref(edited), layout });
    expect((await post('publish', { ...ref(saved), note: '超宽' })).status).toBe(400);
    expect(
      (
        await post('publish', {
          ...ref(saved),
          template: { schemaVersion: 1, pages: [...template.pages, ...large.pages] },
          note: '第二页超宽',
        })
      ).status,
    ).toBe(400);
    const off = await ok('saveLayout', { ...ref(saved), layout: { ...layout, enabled: false } });
    const second = await ok('publish', { ...ref(off), note: '新尺寸' });
    expect((await post('saveLayout', { ...ref(second), layout })).status).toBe(400);
    expect(
      (
        await post('publish', {
          name: '空白',
          template: { schemaVersion: 1, pages: [{ width: 10, height: 5, elements: [] }] },
        })
      ).status,
    ).toBe(400);
  });

  it('可复制正式版或草稿。归档前核对固定按钮，恢复后默认停用', async () => {
    const { code: typeCode } = await addType('copyRelease');
    const first = await live({
      code: 'TEST-FIXED',
      name: '固定',
      template,
      layout,
      typeCode,
      priority: 3,
      extraFields: ['code'],
      rules: { code: { $eq: 'x' } },
    });
    const changed = { schemaVersion: 1, pages: [{ ...template.pages[0], height: 4 }] };
    const item = await ok('update', { ...ref(first), template: changed });
    const copy = await ok('copy', { ...ref(item), name: '复制' });
    expect(copy).toMatchObject({
      enabled: false,
      publishedVersion: 0,
      template,
      layout,
      typeCode,
      priority: 3,
      extraFields: ['code'],
    });
    expect(copy.code).not.toBe(item.code);
    const bare = await ok('copy', {
      ...ref(item),
      source: 'draft',
      copyType: false,
      copyLayout: false,
      name: '只要版式',
    });
    expect(bare).toMatchObject({
      template: changed,
      typeCode: null,
      layout: null,
      priority: 0,
      extraFields: [],
      rules: null,
    });
    expect((await post('destroy', ref(item))).status).toBe(409);
    const impact = await ok('archiveImpact', ref(item));
    expect(impact.bindings).toEqual([expect.stringContaining('固定打印')]);
    expect((await post('archive', { ...ref(item), bindings: [] })).status).toBe(409);
    const archived = await archiveTemplate(item);
    expect(archived).toMatchObject({ enabled: false, archived: true, hasDraft: true });
    const search = item.code;
    expect((await root.resource('printer').list({ ...page, search })).body.data).toEqual([]);
    expect((await root.resource('printer').list({ ...page, search, archived: true })).body.data).toHaveLength(1);
    expect((await post('update', { ...ref(archived), enabled: true })).status).toBe(409);
    const back = await ok('unarchive', ref(archived));
    expect(back).toMatchObject({ archived: false, enabled: false, hasDraft: true, publishedVersion: 1 });
    expect((await ok('archiveImpact', ref(back))).bindings).toEqual(impact.bindings);
  });

  it('模型、类型、映射及明细原子保存并防止删除被引用的配置', async () => {
    const fields = [{ path: 'detail.sku', title: '品号', type: 'string' }];
    const model = await setting('model', { code: 'sku', name: '物料', fields });
    const type = await setting('type', { code: 'type-sku', name: '物料标签', mode: 'MODEL', sourceName: model.code });
    const details = [{ modelField: 'detail.sku', collectionField: 'lines.part' }];
    const mapping = await setting('mapping', {
      code: 'map',
      name: '订单映射',
      typeCode: type.code,
      collectionName: 'testOrders',
      details,
    });
    const all = await ok('settings', {});
    expect(all.models).toContainEqual(expect.objectContaining({ code: model.code, fields }));
    expect(all.mappings).toContainEqual(expect.objectContaining({ code: mapping.code, details }));
    expect(
      (await post('saveSetting', { kind: 'mapping', item: { ...mapping, id: undefined, code: 'other-map' } })).status,
    ).toBe(409);
    expect(
      (
        await post('saveSetting', {
          kind: 'mapping',
          item: { ...mapping, details: [{ ...details[0], collectionField: 'lines.noSuchField' }] },
        })
      ).status,
    ).toBe(400);
    expect((await post('deleteSetting', { kind: 'model', id: model.id })).status).toBe(409);
    expect((await post('deleteSetting', { kind: 'type', id: type.id })).status).toBe(409);
    const orderId = await addOrder('model');
    await app.db.getRepository('testLines').create({
      values: [
        { orderId, part: 'P1' },
        { orderId, part: 'P2' },
      ],
    });
    const tpl = await live({
      typeCode: type.code,
      name: '映射表格',
      category: 'DOCUMENT',
      rules: { 'detail.sku': { $eq: 'P2' } },
      template: {
        schemaVersion: 1,
        pages: [
          {
            width: 5,
            height: 5,
            elements: [{ id: 'a', type: 'text', width: 5, height: 5, value: { field: 'detail.sku' }, required: true }],
          },
        ],
      },
    });
    expect(tpl.requiredFields).toEqual(['detail.sku']);
    const out = await ok('prepare', {
      ids: [orderId],
      collectionName: 'testOrders',
      typeCode: type.code,
      printMode: 'auto',
    });
    expect(out.groups[0].data).toHaveLength(1);
    expect(out.groups[0].data[0].detail).toEqual([{ sku: 'P1' }, { sku: 'P2' }]);
    await ok('update', { id: tpl.id, version: tpl.version, typeCode: null, enabled: false, rules: null });
    await ok('deleteSetting', { kind: 'mapping', id: mapping.id });
    await ok('deleteSetting', { kind: 'type', id: type.id });
    await ok('deleteSetting', { kind: 'model', id: model.id });
  });

  it('打印记录同时按关键词、业务表和绝对时间筛选，翻页前过滤', async () => {
    const record = app.db.getModel(tables.record);
    for (const [i, collectionName] of ['testOrders', 'testOrders', 'testLines'].entries()) {
      // 仅准备历史样本时关闭自动时间戳钩子，避免 createdAt 被改为当前时间。
      await record.create(
        {
          collectionName,
          code: 'BATCH-FILTER-' + i,
          source: '批次筛选',
          count: 1,
          printedBy: '筛选测试员',
          createdAt: new Date(Date.UTC(2026, 11, 11 + i, 16)),
        },
        { hooks: false },
      );
    }
    const query = { collectionName: 'testOrders', search: '筛选测试员', page: 2, pageSize: 1 };
    const pageTwo = await ok('records', query);
    expect(pageTwo.total).toBe(2);
    expect(pageTwo.items[0].code).toBe('BATCH-FILTER-0');
    expect(pageTwo.items[0].createdAt).toBe('2026-12-11T16:00:00.000Z');
    const printedAt = ['2026-12-12T16:00:00.000Z', '2026-12-13T16:00:00.000Z'];
    const filtered = await ok('records', { ...query, page: 1, printedAt });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0].code).toBe('BATCH-FILTER-1');
    expect((await post('records', { printedAt: [...printedAt].reverse() })).status).toBe(400);
    expect((await post('records', { printedAt: ['bad', 'range'] })).status).toBe(400);
    expect((await post('records', { collectionName: { $ne: '' } })).status).toBe(400);
  });

  it('自动预览改选只允许整批适用的模板，拒绝过期快照，归档所选版本及拼版', async () => {
    const { code: typeCode } = await addType('switchTest');
    const a = await addOrder('switch-a');
    const b = await addOrder('switch-b');
    const common = await live({ typeCode, name: '常规', template, priority: 2 });
    const joined = await live({ typeCode, name: '拼版', template, layout, priority: 1 });
    const special = await live({ typeCode, name: '特选', template, priority: 3, rules: { code: { $eq: 'switch-a' } } });
    const disabled = await live({ typeCode, name: '停用', template, priority: 4, enabled: false });
    const button = { ...page, blockUid: 'switchAction' };
    const send = (action: string, values: any) => root.resource('printer')[action]({ ...button, values });
    const input = { typeCode, ids: [a, b], collectionName: 'testOrders', printMode: 'auto' };
    const preview = (await send('prepare', input)).body.data;
    expect(preview.groups.map((g) => g.code)).toEqual([special.code, common.code]);
    expect(preview.matches.map((m) => m.code)).toEqual([common.code, joined.code]);
    const single = (await send('prepare', { ...input, ids: [a] })).body.data;
    expect(single.matches.map((m) => m.code)).toEqual([special.code, common.code, joined.code]);
    for (const templateCode of [special.code, disabled.code, 'missing']) {
      expect((await send('prepare', { ...input, templateCode })).status).toBe(400);
    }
    const selected = { ...input, templateCode: joined.code };
    const next = (await send('prepare', selected)).body.data;
    expect(next.groups).toHaveLength(1);
    expect(next.groups[0]).toMatchObject({ code: joined.code, ids: [a, b], layout });
    expect((await send('issue', selected)).status).toBe(400);
    expect((await send('issue', { ...selected, snapshot: preview.snapshot })).status).toBe(409);
    expect((await send('issue', { ...input, snapshot: next.snapshot })).status).toBe(409);
    expect(await count(a)).toBeNull();
    expect(await count(b)).toBeNull();
    const printed = await send('issue', { ...selected, snapshot: next.snapshot });
    expect(printed.status).toBe(200);
    const { details } = await ok('record', { id: printed.body.data.batchId });
    expect(details.map((row) => row.code)).toEqual([joined.code, joined.code]);
    expect(details[0]).toMatchObject({ layout, publishedVersion: 1 });
    expect(await count(a)).toBe(1);
    expect(await count(b)).toBe(1);
    const stale = (await send('prepare', selected)).body.data;
    await archiveTemplate(joined);
    expect((await send('issue', { ...selected, snapshot: stale.snapshot })).status).toBe(409);
    expect(await count(a)).toBe(1);
  });

  it('自动按优先级分组，手动允许部分命中，固定跳过规则，预览不留痕，正式打印归档后可独立补打', async () => {
    const { code: typeCode } = await addType('auto');
    const buyer = await app.db.getRepository('testBuyers').create({ values: { title: '预览专用' } });
    const a = await addOrder('auto-a', buyer.get('id'));
    const b = await addOrder('auto-b');
    const fallback = await live({ typeCode, name: '通用', template });
    const special = await live({
      typeCode,
      name: '指定',
      template,
      layout,
      priority: 2,
      rules: { code: { $eq: 'auto-a' } },
    });
    const disabled = await live({ typeCode, name: '禁用', template, priority: 5, enabled: false });
    const input = {
      typeCode,
      collectionName: 'testOrders',
      ids: [a, b, a],
      source: '测试来源',
      previewFields: ['buyer.title'],
    };
    const auto = { ...input, printMode: 'auto' };
    const manual = { ...input, printMode: 'manual' };
    const candidates = await ok('match', manual);
    expect(candidates).toEqual([
      { code: special.code, name: special.name, count: 1, total: 2 },
      { code: fallback.code, name: fallback.name, count: 2, total: 2 },
    ]);
    const preview = await ok('prepare', auto);
    expect(preview.groups.map((t) => t.code)).toEqual([special.code, fallback.code]);
    expect(preview.groups[0].display[0].buyer.title).toBe('预览专用');
    expect(preview.groups[0].data[0]).not.toHaveProperty('buyer');
    expect(preview.groups[0].data[0].systemPrintedAt).toBeTruthy();
    const partial = await ok('prepare', { ...manual, templateCode: special.code });
    expect(partial.groups[0].ids).toEqual([a, b]);
    const fixed = { ...input, printMode: 'fixed', templateCode: special.code };
    expect((await ok('prepare', fixed)).groups[0].ids).toEqual([a, b]);
    expect((await post('prepare', { ...fixed, templateCode: disabled.code })).status).toBe(404);
    expect((await ok('records', { search: '测试来源' })).total).toBe(0);
    expect(await count(a)).toBeNull();
    expect((await post('issue', { ...auto, snapshot: { ...preview.snapshot, digest: 'changed' } })).status).toBe(409);
    const repo = app.db.getRepository('testOrders');
    await repo.update({ filterByTk: a, values: { code: 'new-a' } });
    expect((await post('issue', { ...auto, snapshot: preview.snapshot })).status).toBe(409);
    expect((await ok('records', { search: '测试来源' })).total).toBe(0);
    expect(await count(a)).toBeNull();
    expect(await count(b)).toBeNull();
    await repo.update({ filterByTk: a, values: { code: 'auto-a' } });
    const refreshed = await ok('prepare', auto);
    const result = await ok('issue', { ...auto, snapshot: refreshed.snapshot });
    expect(await count(a)).toBe(1);
    expect(await count(b)).toBe(1);
    const history = await ok('records', { search: '测试来源', page: 1, pageSize: 1 });
    expect(history.total).toBe(1);
    expect(history.items[0]).toMatchObject({ id: result.batchId, count: 2 });
    const batch = await ok('record', { id: result.batchId });
    expect(batch.details).toHaveLength(2);
    expect(batch.details[0].data.systemPrintedAt).toEqual(refreshed.groups[0].data[0].systemPrintedAt);
    expect(batch.details[0]).toMatchObject({ template, layout, data: { code: 'auto-a' } });
    expect(batch.details[0].data).not.toHaveProperty('buyer');
    const compact = await ok('record', { id: result.batchId, compact: true });
    expect(compact.snapshots).toEqual([
      { template, layout },
      { template, layout: null },
    ]);
    expect(compact.details.map((row) => row.snapshotIndex)).toEqual([0, 1]);
    await archiveTemplate(special);
    await app.db.getRepository('testOrders').update({ filterByTk: a, values: { code: '新值' } });
    const detailIds = [batch.details[0].id];
    const reprinted = await ok('reprint', { id: result.batchId, detailIds });
    expect(reprinted.groups[0]).toMatchObject({ code: special.code, layout, data: [{ code: 'auto-a' }] });
    expect(await count(a)).toBe(1);
    const logs = (await ok('record', { id: result.batchId })).logs;
    expect(logs[0]).toMatchObject({ count: 1, detailIds });
    expect((await post('reprint', { id: result.batchId, detailIds: [999999] })).status).toBe(404);
  });

  it('未命中或缺必填字段整批阻止，不写计数和历史', async () => {
    const { code: typeCode } = await addType('required');
    const a = await addOrder('match');
    const b = await addOrder('unmatched');
    const input = { ids: [a, b], typeCode, collectionName: 'testOrders', printMode: 'auto', source: '失败测试' };
    const strict = {
      schemaVersion: 1,
      pages: [
        {
          width: 5,
          height: 5,
          elements: [{ id: 'a', type: 'text', width: 5, height: 5, value: { field: 'buyer.title' }, required: true }],
        },
      ],
    };
    const tpl = await live({
      name: '必填',
      template: strict,
      typeCode,
      extraFields: ['lines.part'],
      rules: { code: { $eq: 'match' } },
    });
    expect(tpl.templateFields).toEqual(['buyer.title', 'lines.part']);
    expect((await post('issue', input)).status).toBe(400);
    const required = await post('issue', { ...input, ids: [a] });
    expect(required.status).toBe(400);
    expect(JSON.stringify(required.body.errors)).toContain('buyer.title');
    expect(await count(a)).toBeNull();
    expect((await ok('records', { search: input.source })).total).toBe(0);
  });

  it('按钮只允许持久配置的操作，源表和关联表行列权限各自生效', async () => {
    const { code: typeCode } = await addType('button');
    const a = await addOrder('visible');
    const b = await addOrder('hidden');
    await app.db.getRepository('testLines').create({
      values: [
        { orderId: a, part: 'visible', secret: '不可见' },
        { orderId: a, part: 'hidden' },
      ],
    });
    await live({ typeCode, name: '按钮', template, rules: { 'lines.part': { $eq: 'visible' } } });
    const role = app.acl.getRole('member');
    role.grantAction('testOrders:view', { fields: ['code', 'lines'], filter: { code: 'visible' } });
    role.grantAction('testLines:view', { fields: ['part'], filter: { part: 'visible' } });
    const action = (name: string, values: any = {}, blockUid = 'printAction') =>
      member.resource('printer')[name]({ ...page, blockUid, values });
    const input = { ids: [a], collectionName: 'testOrders', printMode: 'auto', typeCode };
    expect((await action('settings', {}, 'emptyAction')).status).toBe(200);
    expect((await action('prepare', input, 'emptyAction')).status).toBe(403);
    expect((await action('records')).status).toBe(403);
    expect((await action('deleteSetting', { kind: 'type', id: 1 })).status).toBe(403);
    expect((await action('prepare', { ...input, ids: [a, b] })).status).toBe(403);
    expect((await action('prepare', { ...input, typeCode: 'other' })).status).toBe(403);
    expect((await action('prepare', { ...input, ids: [b] })).status).toBe(403);
    const allowed = await action('prepare', input);
    expect(allowed.status, JSON.stringify(allowed.body.errors)).toBe(200);
    const data = allowed.body.data.groups[0].data[0];
    expect(data).not.toHaveProperty('privateNote');
    expect(data.lines).toHaveLength(1);
    expect(data.lines[0].part).toBe('visible');
    expect(data.lines[0]).not.toHaveProperty('secret');
    const output = { format: 'pdf' };
    const templateCode = allowed.body.data.groups[0].code;
    expect(allowed.body.data.matches).toBeUndefined();
    expect((await action('prepare', { ...input, previewBeforePrint: true, templateCode })).status).toBe(403);
    const exported = await member
      .resource('printer')
      .render({ ...page, values: { templateCode, recordIds: [b], output } });
    expect(exported.status).toBe(403);
    expect(await count(b)).toBeNull();
  });

  it('只为有效模板幂等回填依赖，保留版本、手写函数和无法解析的原始记录', async () => {
    const template = {
      schemaVersion: 1,
      pages: [
        {
          width: 100,
          height: 70,
          elements: [
            {
              id: 'a',
              type: 'text',
              width: 80,
              height: 10,
              value: { field: 'code' },
              required: true,
              formatter: 'function(t,v){return "编号 "+v}',
              styler: 'function(){return {color:"red"}}',
            },
          ],
        },
      ],
    };
    const row = await app.db
      .getRepository(tables.template)
      .create({ values: { code: 'legacy', name: '旧模板', version: 7, template } });
    const invalid = { panels: [{ width: 10, height: 10 }] };
    await app.db
      .getRepository(tables.template)
      .create({ values: { code: 'legacy-invalid', name: '需修复', template: invalid } });
    const { sequelize } = app.db;
    const migration = new UpgradePrinter({ db: app.db, sequelize, queryInterface: sequelize.getQueryInterface() });
    await migration.up();
    await migration.up();
    const upgraded = await app.db.getRepository(tables.template).findOne({ filterByTk: row.get('id') });
    expect(upgraded.toJSON()).toMatchObject({
      code: 'legacy',
      version: 7,
      template,
      templateFields: ['code'],
      requiredFields: ['code'],
      enabled: true,
      category: 'LABEL',
      priority: 0,
    });
    expect(upgraded.get('typeCode')).toBeNull();
    const broken = await root.resource('printer').get({ ...page, code: 'legacy-invalid' });
    expect(broken.body.data.template).toEqual(invalid);
    expect((await post('create', { name: '错误', template: invalid })).status).toBe(400);
  });

  it('跨批次共用相同版式，版式或拼版变化时新建快照，改名和归档不影响原流水号', async () => {
    const { code: typeCode } = await addType('snapshot');
    const rows = await app.db
      .getModel('testOrders')
      .bulkCreate(
        Array.from({ length: 100 }, (_, i) => ({ code: String(i + 1).padStart(3, '0'), privateNote: '保留字段' })),
      );
    const ids = rows.map((row) => row.get('id'));
    const source = { ...template, variables: { note: '快照测试'.repeat(500) } };
    const tpl = await live({ typeCode, name: '原名', template: source, layout });
    const print = async (code: string, selected = [ids[0]]) => {
      const { batchId } = await ok('issue', {
        collectionName: 'testOrders',
        printMode: 'fixed',
        templateCode: code,
        ids: selected,
      });
      const details = await app.db
        .getRepository(tables.recordDetail)
        .find({ filter: { recordId: batchId }, sort: ['id'] });
      return { id: batchId, snapshotId: details[0].get('snapshotId'), details };
    };
    const first = await print(tpl.code, ids);
    expect(first.snapshotId).toBeTruthy();
    expect(first.details).toHaveLength(100);
    expect(first.details.every((d) => d.get('snapshotId') === first.snapshotId)).toBe(true);
    expect(first.details[36].toJSON()).not.toHaveProperty('template');
    expect(first.details[36].toJSON()).not.toHaveProperty('layout');
    expect(first.details[36].get('data')).toMatchObject({ code: '037', privateNote: '保留字段' });
    const renamed = await ok('update', {
      id: tpl.id,
      version: tpl.version,
      name: '改名',
      template: { variables: source.variables, pages: source.pages, schemaVersion: 1 },
    });
    expect((await print(tpl.code)).snapshotId).toBe(first.snapshotId);
    const other = await live({ typeCode, name: '相同版式的新模板', template: source, layout });
    expect((await print(other.code)).snapshotId).not.toBe(first.snapshotId);
    const moved = await ok('update', { id: tpl.id, version: renamed.version, layout: { ...layout, offsetX: 0.1 } });
    const second = await print(tpl.code);
    expect(second.snapshotId).not.toBe(first.snapshotId);
    const edited = await ok('publish', { id: tpl.id, version: moved.version, template, note: '修改版式' });
    const third = await print(tpl.code);
    expect(new Set([first.snapshotId, second.snapshotId, third.snapshotId]).size).toBe(3);
    const snapshots = app.db.getRepository(tables.templateSnapshot);
    expect(await snapshots.count({ filter: { code: tpl.code } })).toBe(3);
    await archiveTemplate(edited);
    await app.db.getRepository('testOrders').update({ filterByTk: ids[36], values: { code: '已改' } });
    const compact = await ok('record', { id: first.id, compact: true });
    expect(compact.snapshots).toEqual([{ template: source, layout }]);
    expect(compact.details.map((d) => d.data.code)).toEqual(rows.map((row) => row.get('code')));
    expect(compact.details.every((d) => d.snapshotIndex === 0 && !('template' in d) && !('layout' in d))).toBe(true);
    const expanded = await ok('record', { id: first.id });
    expect(expanded.details[36]).toMatchObject({ name: '原名', template: source, layout, data: { code: '037' } });
    expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(expanded).length / 3);
    const detailIds = [compact.details[36].id];
    const again = await ok('reprint', { id: first.id, detailIds });
    expect(again.groups[0]).toMatchObject({ template: source, layout, name: '原名', data: [{ code: '037' }] });
    const justLogs = await ok('reprint', { id: first.id, detailIds, logsOnly: true });
    expect(Object.keys(justLogs)).toEqual(['logs']);
    expect(justLogs.logs).toHaveLength(2);
    expect(justLogs.logs[0].detailIds).toEqual(detailIds);
    expect(await count(ids[36])).toBe(1);
  }, 30000);

  it('清理旧版字段登记，保留快照引用及其他字段的标识', async () => {
    const collectionName = tables.recordDetail;
    const fields = app.db.getModel('fields');
    const where = { collectionName, name: 'snapshotId' };
    const ref = await fields.findOne({ where });
    const opts = { hooks: false, individualHooks: false };
    const original = ref.getDataValue('options');
    await fields.update({ options: { ...original, allowNull: true } }, { where, ...opts });
    for (const name of ['template', 'layout']) {
      await fields.create({ key: 'test-' + name, name, collectionName, type: 'json', options: {} }, { hooks: false });
    }
    const { sequelize } = app.db;
    const migration = new NormalizeDetails({ db: app.db, sequelize, queryInterface: sequelize.getQueryInterface() });
    await migration.up();
    await migration.up();
    expect(await fields.count({ where: { collectionName, name: ['template', 'layout'] } })).toBe(0);
    const current = await fields.findOne({ where });
    expect(current.get('key')).toBe(ref.get('key'));
    expect(current.getDataValue('options')).toEqual({ ...original, allowNull: false });
  });

  it('旧版快照可查阅，直接调用补打也不会生成履历，新的版本仍能补打', async () => {
    const { code: typeCode } = await addType('old-print');
    const id = await addOrder('old-print');
    const item = await live({ typeCode, name: '历史复印', template });
    const print = () => ok('issue', { printMode: 'auto', typeCode, collectionName: 'testOrders', ids: [id] });
    const { batchId } = await print();
    const details = app.db.getRepository(tables.recordDetail);
    const old = await details.findOne({ filter: { recordId: batchId } });
    const snapshots = app.db.getRepository(tables.templateSnapshot);
    const archived = { template: { panels: [{}] }, layout: null };
    const entry = await snapshots.create({
      values: { ...archived, code: item.code, digest: fingerprint(item.code, archived) },
    });
    await details.update({ filterByTk: old.get('id'), values: { snapshotId: entry.get('id') } });
    const record = await ok('record', { id: batchId, compact: true });
    expect(record.snapshots[0]).toEqual(archived);
    for (const logsOnly of [false, true]) {
      expect((await post('reprint', { id: batchId, detailIds: [old.get('id')], logsOnly })).status).toBe(400);
    }
    expect(await app.db.getRepository(tables.reprintLog).count({ filter: { recordId: batchId } })).toBe(0);
    expect(await count(id)).toBe(1);
    const next = await print();
    const current = await details.findOne({ filter: { recordId: next.batchId } });
    const result = await ok('reprint', { id: next.batchId, detailIds: [current.get('id')] });
    expect(result.groups[0].template).toEqual(template);
    expect(await count(id)).toBe(2);
  });

  it('缺失或损坏的历史快照不回退到现有模板，补打失败不写履历', async () => {
    const { code: typeCode } = await addType('missing-snapshot');
    const id = await addOrder('missing-snapshot');
    await live({ typeCode, name: '仍存在的模板', template });
    const { batchId } = await ok('issue', { printMode: 'auto', typeCode, collectionName: 'testOrders', ids: [id] });
    const detail = await app.db.getRepository(tables.recordDetail).findOne({ filter: { recordId: batchId } });
    const snapshots = app.db.getRepository(tables.templateSnapshot);
    const filterByTk = detail.get('snapshotId');
    expect(filterByTk).toBeTruthy();
    await snapshots.update({ filterByTk, values: { layout } });
    expect((await post('record', { id: batchId })).status).toBe(409);
    const repeat = await post('issue', { printMode: 'auto', typeCode, collectionName: 'testOrders', ids: [id] });
    expect(repeat.status).toBe(409);
    expect(await count(id)).toBe(1);
    await snapshots.destroy({ filterByTk });
    expect((await post('record', { id: batchId, compact: true })).status).toBe(409);
    expect((await post('reprint', { id: batchId, detailIds: [detail.get('id')], logsOnly: true })).status).toBe(409);
    expect(await app.db.getRepository(tables.reprintLog).count({ filter: { recordId: batchId } })).toBe(0);
  });

  it('明细写入失败时批次、快照、明细和来源计数整体回滚', async () => {
    const { code: typeCode } = await addType('rollback');
    const id = await addOrder('rollback');
    await live({ typeCode, name: '事务测试', template });
    const detail = app.db.getModel(tables.recordDetail);
    const before = await detail.count();
    const snapshots = app.db.getModel(tables.templateSnapshot);
    const beforeSnapshots = await snapshots.count();
    detail.addHook('beforeCreate', 'printer-test-failure', () => {
      throw new Error('模拟明细写入失败');
    });
    try {
      const result = await post('issue', {
        printMode: 'auto',
        typeCode,
        collectionName: 'testOrders',
        ids: [id],
        source: '打印回滚验证',
      });
      expect(result.status).toBeGreaterThanOrEqual(400);
      expect(await count(id)).toBeNull();
      expect(await detail.count()).toBe(before);
      expect(await snapshots.count()).toBe(beforeSnapshots);
      expect((await ok('records', { search: '打印回滚验证' })).total).toBe(0);
    } finally {
      detail.removeHook('beforeCreate', 'printer-test-failure');
    }
  });

  describe('平台文件导出', () => {
    const source = {
      width: 5,
      height: 5,
      pageNumber: { enabled: false },
      elements: [{ id: 'code', type: 'qr', x: 0.33, y: 0.33, size: 4.2, value: { field: 'code' }, required: true }],
    };
    const pdf = { format: 'pdf' };
    const png = { format: 'png', dpi: 300, encoding: 'base64' };
    const trial = {
      kind: 'trial',
      category: 'LABEL',
      template: { schemaVersion: 1, pages: [source] },
      data: [{ code: 'T00001' }],
      layout,
      output: pdf,
    };
    const send = (actor: ExtendedAgent, input: object, scope = page) =>
      actor
        .post((app.resourceManager.options.prefix || '').replace(/\/+$/, '') + '/printer:render')
        .query(scope)
        .send(input);

    it('校验页面、来源、输出格式、时区、记录数和纸型，不把试印或历史权限授予业务按钮', async () => {
      expect([401, 403]).toContain((await send(app.agent(), trial)).status);
      expect((await send(other, trial)).status).toBe(403);
      expect((await send(root, trial, { ...page, pageUid: 'other' })).status).toBe(403);
      const button = { ...page, blockUid: 'exportAction' };
      for (const kind of ['trial', 'published', 'history']) {
        expect(
          (
            await send(
              root,
              { ...trial, kind, collectionName: 'testOrders', printMode: 'fixed', templateCode: 'PDF-TEST' },
              button,
            )
          ).status,
        ).toBe(403);
      }
      for (const output of [
        { format: 'webp' },
        { ...png, dpi: 1200 },
        { ...pdf, scope: 'all' },
        { ...pdf, encoding: 'link' },
      ]) {
        expect((await send(root, { ...trial, output })).status).toBe(400);
      }
      expect((await send(root, { ...trial, timeZone: 'invalid/zone' })).status).toBe(400);
      expect((await send(root, { ...trial, category: 'DOCUMENT', output: { ...png, scope: 'label' } })).status).toBe(
        400,
      );
      expect((await send(root, { ...trial, copies: 1001 })).status).toBe(413);
      expect(
        (
          await send(root, {
            ...trial,
            template: { schemaVersion: 1, pages: [{ ...source, width: 2500 }] },
            layout: null,
          })
        ).status,
      ).toBe(413);
      expect((await send(root, { output: pdf, templateCode: 'T', recordIds: [1], data: {} })).status).toBe(400);
      expect((await send(root, { output: pdf, templateCode: 'T' })).status).toBe(400);
      const draft = await ok('create', { name: '导出仅草稿', template: { schemaVersion: 1, pages: [source] } });
      expect((await send(root, { output: pdf, templateCode: draft.code, data: {} })).status).toBe(404);
    });

    it.runIf(process.env.PRINTER_TEST_CHROME === '1')(
      '真实 HTTP 导出 HTML、PDF、PNG、ZIP、Base64，隔离正式版、草稿和原快照',
      async () => {
        const requestFile = async (input: any, scope = page) => {
          const response = await send(root, input, scope);
          expect(response.status, String(response.body?.errors?.[0]?.message)).toBe(200);
          expect(response.headers['cache-control']).toContain('no-store');
          expect(response.headers['x-printer-job']).toBeTruthy();
          return response;
        };
        const trialHtml = await requestFile({ ...trial, copies: 7, output: { format: 'html' } });
        expect(trialHtml.headers['content-type']).toContain('text/html');
        expect(trialHtml.headers['x-printer-pages']).toBe('2');
        expect(trialHtml.headers['x-printer-batch']).toBeUndefined();
        expect(trialHtml.text.match(/class="sheet"/g)).toHaveLength(2);
        const trialPdf = await requestFile({ ...trial, copies: 7 });
        expect(trialPdf.headers['content-type']).toContain('application/pdf');
        expect(trialPdf.headers['x-printer-pages']).toBe('2');
        const trialPng = await requestFile({ ...trial, output: { format: 'png' }, timeZone: 'Asia/Shanghai' });
        expect(trialPng.body.subarray(1, 4).toString()).toBe('PNG');
        expect(trialPng.body.readUInt32BE(16)).toBe(413);
        const zip = await requestFile({ ...trial, copies: 7, output: { format: 'png', dpi: 600 } });
        expect(zip.headers['content-type']).toContain('application/zip');
        expect(zip.headers['x-printer-pages']).toBe('2');
        expect(zip.headers['content-disposition']).toContain('.zip');

        const { code: typeCode } = await addType('httpExport');
        const first = await live({
          name: '导出测试',
          code: 'PDF-TEST',
          typeCode,
          template: { schemaVersion: 1, pages: [source] },
          layout,
        });
        const code = first.code;
        const plain = await live({
          name: '改选单张',
          typeCode,
          template: { schemaVersion: 1, pages: [source] },
          priority: 50,
        });
        const data = Array.from({ length: 7 }, (_, i) => ({ code: 'T0000' + i }));
        const modified = { schemaVersion: 1, pages: [{ ...source, width: 4 }] };
        await ok('update', { ...ref(first), template: modified });
        const multi = (await requestFile({ templateCode: code, data, output: png })).body.data;
        expect(multi).toMatchObject({
          pageCount: 2,
          mimeType: 'image/png',
          dpi: 300,
          templates: [{ code, publishedVersion: 1 }],
        });
        expect(multi.files).toHaveLength(2);
        for (const file of multi.files)
          expect(Buffer.from(file.base64, 'base64').subarray(1, 4).toString()).toBe('PNG');
        const single = (
          await requestFile({ templateCode: code, data: data[0], output: { ...png, scope: 'label', dpi: 203 } })
        ).body.data;
        expect(single.pages).toEqual([{ width: 5, height: 5, widthPx: 40, heightPx: 40 }]);
        expect((await send(root, { templateCode: code, data: {}, output: pdf })).status).toBe(400);

        const id = await addOrder('HTTP-1');
        const fromIds = { templateCode: code, recordIds: [id], output: { ...pdf, encoding: 'base64' } };
        const saved = (await requestFile(fromIds)).body.data;
        expect(Buffer.from(saved.files[0].base64, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
        expect(saved.pages).toEqual([{ width: 35, height: 5 }]);
        const input = { ids: [id], printMode: 'fixed', templateCode: code, collectionName: 'testOrders' };
        const button = { ...page, blockUid: 'exportAction' };
        const { snapshot } = await ok('prepare', input);
        const business = { ...input, snapshot, kind: 'business', output: pdf };
        expect((await requestFile(business, button)).headers['x-printer-version']).toBe('1');
        expect((await send(root, { ...business, templateCode: 'WRONG' }, button)).status).toBe(403);
        expect((await send(root, { ...business, data }, button)).status).toBe(400);
        expect((await send(root, { ...business, snapshot: { ...snapshot, digest: 'changed' } }, button)).status).toBe(
          409,
        );
        expect(await count(id)).toBeNull();
        const auto = { ids: [id], printMode: 'auto', previewBeforePrint: true, typeCode, collectionName: 'testOrders' };
        const original = await ok('prepare', auto);
        expect(original.groups[0].code).toBe(plain.code);
        const selected = { ...auto, templateCode: code };
        const next = await ok('prepare', selected);
        const changed = { ...selected, snapshot: next.snapshot, kind: 'business', output: png };
        const chosenFile = (await requestFile(changed)).body.data;
        expect(chosenFile.templates).toEqual([{ code, publishedVersion: 1 }]);
        expect(chosenFile.pages[0].width).toBe(35);
        expect((await send(root, { ...changed, snapshot: original.snapshot })).status).toBe(409);
        expect(await count(id)).toBeNull();
        const { batchId } = await ok('issue', input);
        const { details } = await ok('record', { id: batchId });
        const historical = { kind: 'history', recordId: batchId, detailIds: [details[0].id], output: png };
        await app.db.getRepository('testOrders').update({ filterByTk: id, values: { code: 'CHANGED' } });
        expect((await send(root, business, button)).status).toBe(409);
        expect((await requestFile(historical)).body.data.pages[0].width).toBe(35);
        expect((await ok('record', { id: batchId })).logs).toEqual([]);
        expect(await count(id)).toBe(1);
        const bad = {
          ...source,
          elements: [{ id: 'bad', type: 'image', width: 4, height: 4, value: 'https://example.invalid/picture' }],
        };
        expect((await send(root, { ...trial, template: { schemaVersion: 1, pages: [bad] } })).status).toBe(422);
      },
      120000,
    );
  });

  describe('远程标签草稿', () => {
    const origin = 'http://localhost:13000';
    const pageUrl = origin + '/admin/printPage';
    const identity = {
      customerCode: 'demoa',
      customerName: '示例甲厂',
      environmentCode: 'test',
      environmentName: '测试环境',
      production: false,
    };
    const target = 'orchisky_printer_demoa_test';
    const uri = (action = 'mcp', connection = target) => {
      const base = (app.resourceManager.options.prefix || '').replace(/\/+$/, '') + '/printer:' + action;
      return action === 'mcp' && connection ? base + '?printerTarget=' + connection : base;
    };
    const manage = (actor: ExtendedAgent, action: string, values = {}) =>
      actor.post(uri(action)).set('Origin', origin).query(page).send(values);
    const issue = async (actor: ExtendedAgent, name: string) => {
      const res = await manage(actor, 'mcpCreateKey', { name, pageUrl });
      expect(res.status, JSON.stringify(res.body.errors)).toBe(200);
      return res.body.data;
    };
    const rpc = (token: string, method: string, params = {}, connection = target) =>
      app
        .agent()
        .post(uri('mcp', connection))
        .set('Accept', 'application/json, text/event-stream')
        .set('Authorization', 'Bearer ' + token)
        .send({ jsonrpc: '2.0', id: 1, method, params });
    const args = {
      name: '标签导入用例',
      widthMm: 50,
      heightMm: 30,
      elements: [
        { kind: 'text', text: '物料示例', xMm: 1, yMm: 1, widthMm: 30, heightMm: 6 },
        { kind: 'qrcode', xMm: 2, yMm: 9, widthMm: 15, heightMm: 15 },
      ],
    };
    const invoke = (token: string, input: any, connection = target) =>
      rpc(token, 'tools/call', { name: 'create_label_draft', arguments: input }, connection);
    const preview = (token: string, input: any, connection = target) =>
      rpc(
        token,
        'tools/call',
        { name: 'preview_label_draft', arguments: { target: connection, ...input } },
        connection,
      );
    const call = (token: string, input: any, connection = target) =>
      invoke(token, { operation: 'create', target: connection, ...input }, connection);
    afterEach(async () => {
      // 独立内存库中还原每个实例的初始状态，包含已失去 root 权限的测试用户。
      await app.db.getRepository(mcpTables.keys).destroy({ filter: { id: { $gt: 0 } } });
      await app.db.getRepository(mcpTables.settings).destroy({ filterByTk: 'labelDraft' });
    });

    it('总开关默认关闭，普通角色和业务按钮不能管理密钥', async () => {
      const settings = await post('mcpSettings', {});
      expect(settings.body.data).toEqual({ enabled: false, keys: [], identity: null });
      expect((await post('mcpToggle', { enabled: true })).status).toBe(400);
      expect((await post('settings', {})).body.data.canManageMcp).toBe(true);
      expect((await member.resource('printer').settings(page)).body.data.canManageMcp).toBe(false);
      expect((await manage(root, 'mcpCreateKey', { name: '未启用', pageUrl })).status).toBe(403);
      for (const action of ['mcpSettings', 'mcpSaveIdentity', 'mcpToggle', 'mcpCreateKey', 'mcpRevokeKey']) {
        expect((await manage(member, action, { enabled: true })).status).toBe(403);
      }
      expect(
        (await root.resource('printer').mcpToggle({ ...page, blockUid: 'printAction', values: { enabled: true } }))
          .status,
      ).toBe(403);
      expect((await app.agent().post(uri()).send({})).status).toBe(401);
      expect((await root.post(uri()).send({})).status).toBe(401);
    });

    it('本机 Umi 代理改写 Origin 和 Host 时核对原始页面来源，草稿链接仍使用前端地址', async () => {
      await post('mcpSaveIdentity', identity);
      await post('mcpToggle', { enabled: true });
      const host = '127.0.0.1:13001';
      const proxied = (url = pageUrl) =>
        manage(root, 'mcpCreateKey', { name: '本机代理', pageUrl: url })
          .set('Host', host)
          .set('Origin', 'http://' + host)
          .set('Sec-Fetch-Site', 'same-origin');
      try {
        vi.stubEnv('IS_DEV_CMD', 'false');
        expect((await proxied().set('Referer', pageUrl)).status).toBe(400);
        vi.stubEnv('IS_DEV_CMD', 'true');
        expect((await proxied()).status).toBe(400);
        expect((await proxied().set('Referer', 'http://localhost:13002/admin')).status).toBe(400);
        expect((await proxied().set('Referer', pageUrl).set('Origin', 'null')).status).toBe(400);
        expect((await proxied().set('Referer', pageUrl).set('Host', 'other.example')).status).toBe(400);
        expect((await proxied().set('Referer', pageUrl).set('Sec-Fetch-Site', 'cross-site')).status).toBe(400);
        const external = 'https://other.example/admin';
        expect((await proxied(external).set('Referer', external)).status).toBe(400);
        expect((await post('mcpSettings', {})).body.data.keys).toEqual([]);
        const key = await proxied().set('Referer', pageUrl + '?tab=mcp');
        expect(key.status).toBe(200);
        const res = await call(key.body.data.token, { ...args, name: '本机代理回链' });
        const link = new URL(res.body.result.structuredContent.previewUrl);
        expect(link.origin + link.pathname).toBe(pageUrl);
        expect([...link.searchParams.keys()]).toEqual(['printerDraft']);
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it('旧实例先补身份，保留开关和密钥。显示名可改，变更目标前必须停用并撤销密钥', async () => {
      await app.db.getRepository(mcpTables.settings).create({ values: { name: 'labelDraft', enabled: true } });
      expect((await post('mcpSettings', {})).body.data).toMatchObject({ enabled: true, identity: null });
      expect((await manage(root, 'mcpCreateKey', { name: '无目标', pageUrl })).status).toBe(403);
      for (const invalid of [{ customerCode: 'a_b' }, { environmentCode: '123' }, { production: 'false' }]) {
        expect((await post('mcpSaveIdentity', { ...identity, ...invalid })).status).toBe(400);
      }
      expect((await post('mcpSaveIdentity', { ...identity, customerCode: ' DEMOA ' })).body.data.identity).toEqual(
        identity,
      );
      const key = await issue(root, '旧密钥');
      const settings = await app.db.getRepository(mcpTables.settings).findOne({ filterByTk: 'labelDraft' });
      await settings.update({ identity: null });
      expect((await rpc(key.token, 'tools/list')).status).toBe(401);
      expect((await post('mcpSaveIdentity', identity)).status).toBe(200);
      expect((await rpc(key.token, 'tools/list')).status).toBe(200);
      expect((await post('mcpSaveIdentity', { ...identity, customerName: '新名称' })).status).toBe(200);
      const other = { ...identity, customerCode: 'demob' };
      expect((await post('mcpSaveIdentity', other)).status).toBe(409);
      expect((await post('mcpSaveIdentity', { ...identity, production: true })).status).toBe(409);
      await post('mcpToggle', { enabled: false });
      expect((await post('mcpSaveIdentity', other)).status).toBe(409);
      await post('mcpRevokeKey', { id: key.id });
      expect((await post('mcpSaveIdentity', other)).status).toBe(200);
    });

    it('核对身份不写库。拒绝空目标、跨客户、跨环境和旧配置，不改用其他连接', async () => {
      await post('mcpSaveIdentity', identity);
      await post('mcpToggle', { enabled: true });
      const { token } = await issue(root, 'Agent');
      const count = () => app.db.getRepository(tables.template).count();
      const before = await count();
      const check = { operation: 'identify', target };
      expect((await rpc(token, 'tools/list')).body.result.tools[0].title).toContain('示例甲厂 / 测试环境');
      expect((await invoke(token, check)).body.result.structuredContent).toEqual({ identity, target });
      expect((await invoke(token, { ...check, ...args })).body.result.isError).toBe(true);
      expect((await invoke(token, { ...check, previewId: 'invalid' })).body.result.isError).toBe(true);
      expect((await invoke(token, args)).body.result.isError).toBe(true);
      for (const other of ['', 'orchisky_printer_demoa_prod', 'orchisky_printer_demob_test']) {
        expect((await rpc(token, 'tools/list', {}, other)).status).toBe(403);
        expect((await call(token, { ...args, target: other })).body.result.isError).toBe(true);
        expect((await invoke(token, { ...check, target: other })).body.result.isError).toBe(true);
      }
      expect((await call(token, { ...args, productionConfirmation: 'yes' })).body.result.isError).toBe(true);
      expect(await count()).toBe(before);
    });

    it('预览只接受目标实例的静态布局，拒绝错误目标、写入参数、原图和脚本', async () => {
      await post('mcpSaveIdentity', identity);
      await post('mcpToggle', { enabled: true });
      const { token } = await issue(root, '只读试排');
      const before = await app.db.getRepository(tables.template).count();
      const other = 'orchisky_printer_demob_test';
      expect((await preview(token, args, other)).status).toBe(403);
      for (const patch of [
        { target: other },
        { productionConfirmation: 'no' },
        { operation: 'create' },
        { previewId: 'no' },
        { template },
        { image: 'data:image/png;base64,abc' },
        { typeCode: 'demo' },
        { elements: [{ ...args.elements[0], field: 'code' }] },
        { elements: [{ ...args.elements[0], formatter: 'function(){}' }] },
        { elements: [{ ...args.elements[0], xMm: 48 }] },
        { elements: Array(126).fill({ kind: 'rect', xMm: 0, yMm: 0, widthMm: 5, heightMm: 5 }) },
        { widthMm: 1800 },
      ]) {
        expect((await preview(token, { ...args, ...patch })).body.result.isError).toBe(true);
      }
      expect((await call(token, { ...args, previewId: 'invalid' })).body.result.isError).toBe(true);
      expect(await app.db.getRepository(tables.template).count()).toBe(before);
    });

    it.runIf(process.env.PRINTER_TEST_CHROME === '1')(
      'MCP 原生 PNG 试排、定位并修正版式，只保存经过核对的最终一版',
      async () => {
        await post('mcpSaveIdentity', identity);
        await post('mcpToggle', { enabled: true });
        const { token } = await issue(root, '标签校对');
        const other = await issue(root, '其他连接');
        const counts = () =>
          Promise.all([tables.template, mcpTables.drafts].map((table) => app.db.getRepository(table).count()));
        const before = await counts();
        const frame = { kind: 'rect', xMm: 0, yMm: 0, widthMm: 50, heightMm: 30 };
        const label = { ...args.elements[0], text: 'PART-0123456789', fontSizePt: 9 };
        const bar = { kind: 'barcode', xMm: 2, yMm: 10, widthMm: 45, heightMm: 12 };
        const wrong = { ...args, elements: [frame, { ...label, widthMm: 8, heightMm: 3, yMm: 11 }, bar] };
        const layout = { ...args, elements: [frame, { ...label, widthMm: 45, heightMm: 6, xMm: 2, yMm: 2 }, bar] };
        const render = async (input: object) => {
          const res = await preview(token, input);
          expect(res.headers['cache-control']).toContain('no-store');
          const result = res.body.result;
          expect(result.isError, result.content[0].text).toBeFalsy();
          const meta = result.structuredContent;
          expect(meta).toMatchObject({ identity, target, saved: false, widthMm: 50, heightMm: 30, elementCount: 6 });
          expect(meta.previewId).toMatch(/^[\w-]{43}$/);
          expect(meta).not.toHaveProperty('previewUrl');
          expect(JSON.parse(result.content[0].text)).toEqual(meta);
          expect(result.content).toHaveLength(2);
          expect(result.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png' });
          const png = Buffer.from(result.content[1].data, 'base64');
          expect(png.subarray(1, 4).toString()).toBe('PNG');
          expect(png.readUInt32BE(16)).toBe(meta.widthPx);
          expect(png.readUInt32BE(20)).toBe(meta.heightPx);
          expect(meta.widthPx).toBeLessThanOrEqual(1600);
          return { ...meta, png };
        };
        const first = await render(wrong);
        expect(first.issues.find((issue) => issue.kind === 'wrap')?.unwrappedWidthMm).toBeGreaterThan(8);
        expect(first.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ element: 2, kind: 'wrap' }),
            expect.objectContaining({ element: 2, kind: 'overflow' }),
            expect.objectContaining({ element: 2, other: 3, kind: 'overlap' }),
          ]),
        );
        const last = await render(layout);
        expect(last.issues).toEqual([]);
        expect(first.png.equals(last.png)).toBe(false);
        expect(last.previewId).not.toBe(first.previewId);
        const reviewed = { ...layout, previewId: last.previewId };
        expect((await call(token, { ...reviewed, previewId: first.previewId })).body.result.isError).toBe(true);
        expect((await call(token, { ...reviewed, name: '另一张' })).body.result.isError).toBe(true);
        expect((await call(other.token, reviewed)).body.result.isError).toBe(true);
        expect(await counts()).toEqual(before);
        const result = (await call(token, reviewed)).body.result.structuredContent;
        expect(result).toMatchObject({ target, previewId: last.previewId, elementCount: 6 });
        expect((await call(token, reviewed)).body.result.structuredContent.code).toBe(result.code);
        expect(await counts()).toEqual(before.map((n) => n + 1));
        const saved = (await root.resource('printer').get({ ...page, code: result.code })).body.data;
        expect(saved).toMatchObject({
          category: 'LABEL',
          enabled: false,
          typeCode: null,
          publishedVersion: 0,
          templateFields: [],
        });
        expect(saved.template.pages[0].elements[4].width).toBeCloseTo(45, 2);
        await post('destroy', { id: saved.id, version: 1 });
      },
      120000,
    );

    it('试排队列繁忙时只返回可读提示，不创建草稿或回传未完成的标识', async () => {
      await post('mcpSaveIdentity', identity);
      await post('mcpToggle', { enabled: true });
      const { token } = await issue(root, '队列测试');
      const before = await app.db.getRepository(tables.template).count();
      const enqueue = vi.spyOn(RenderQueue.prototype, 'enqueue').mockImplementationOnce(() => {
        throw new RenderFailure('Export.Busy', 429);
      });
      try {
        const res = await preview(token, args);
        expect(res.body.result).toMatchObject({
          isError: true,
          content: [{ type: 'text', text: expect.stringContaining('未保存') }],
        });
        expect(res.body.result.structuredContent).toBeUndefined();
        expect(await app.db.getRepository(tables.template).count()).toBe(before);
      } finally {
        enqueue.mockRestore();
      }
    });

    it('生产实例要求同一密钥的本次确认，切换客户后同名同布局不复用另一客户的模板', async () => {
      const production = { ...identity, environmentCode: 'prod', environmentName: '线上' };
      const connection = 'orchisky_printer_demoa_prod';
      await post('mcpSaveIdentity', production);
      await post('mcpToggle', { enabled: true });
      const one = await issue(root, '电脑甲');
      const two = await issue(root, '电脑乙');
      const check = { operation: 'identify', target: connection };
      const result = (await invoke(one.token, check, connection)).body.result.structuredContent;
      expect(result.identity).toEqual({ ...production, production: true });
      const approved = { ...args, productionConfirmation: result.productionChallenge };
      const before = await app.db.getRepository(tables.template).count();
      expect((await preview(one.token, args, connection)).body.result.isError).toBe(true);
      expect((await preview(two.token, approved, connection)).body.result.isError).toBe(true);
      expect((await call(one.token, args, connection)).body.result.isError).toBe(true);
      expect((await call(two.token, approved, connection)).body.result.isError).toBe(true);
      expect(await app.db.getRepository(tables.template).count()).toBe(before);
      const saved = (await call(one.token, approved, connection)).body.result.structuredContent;
      expect(saved.target).toBe(connection);
      await post('mcpToggle', { enabled: false });
      for (const { id } of [one, two]) await post('mcpRevokeKey', { id });
      await post('mcpSaveIdentity', { ...identity, customerCode: 'other' });
      await post('mcpToggle', { enabled: true });
      const next = await issue(root, '新目标');
      const second = (await call(next.token, args, 'orchisky_printer_other_test')).body.result.structuredContent;
      expect(second.code).not.toBe(saved.code);
    });

    it('验证请求与工具白名单，重复导入只生成一条停用标签，保留后续手动修改', async () => {
      expect((await post('mcpSaveIdentity', identity)).status).toBe(200);
      expect((await post('mcpToggle', { enabled: true })).status).toBe(200);
      expect((await manage(root, 'mcpCreateKey', { name: '错误地址', pageUrl: 'https://other.example/' })).status).toBe(
        400,
      );
      const key = await issue(root, '设计端');
      const { token } = key;
      expect((await post('mcpSettings', {})).body.data.keys).toEqual([
        { id: key.id, name: '设计端', createdAt: expect.any(String) },
      ]);
      expect(
        (
          await app
            .agent()
            .get(uri())
            .set('Authorization', 'Bearer ' + token)
        ).status,
      ).toBe(405);
      expect((await rpc(token, 'tools/list').set('Origin', 'https://other.example')).status).toBe(403);
      const version = '2026-07-28';
      const modern = (method: string) =>
        rpc(token, method, { _meta: { 'io.modelcontextprotocol/protocolVersion': version } })
          .set('Mcp-Method', method)
          .set('MCP-Protocol-Version', version);
      expect((await modern('server/discover')).body.result).toMatchObject({
        supportedVersions: expect.arrayContaining([version]),
        resultType: 'complete',
      });
      expect((await modern('tools/list')).body.result).toMatchObject({
        resultType: 'complete',
        cacheScope: 'private',
        ttlMs: 0,
      });
      expect((await modern('tools/list').set('Mcp-Method', 'ping')).status).toBe(400);
      expect((await rpc(token, 'tools/list', { data: 'x'.repeat(1024 * 1024) })).status).toBe(413);
      const invalid = await app
        .agent()
        .post(uri())
        .set('Authorization', 'Bearer ' + token)
        .set('Content-Type', 'application/json')
        .send('{');
      expect(invalid.body.error.code).toBe(-32700);
      expect((await rpc(token, 'initialize', { protocolVersion: '2025-11-25' })).body.result).toMatchObject({
        protocolVersion: '2025-11-25',
        serverInfo: { name: target },
        capabilities: { tools: {} },
      });
      expect(
        (
          await app
            .agent()
            .post(uri())
            .set('Authorization', 'Bearer ' + token)
            .send({ jsonrpc: '2.0', method: 'notifications/initialized' })
        ).status,
      ).toBe(202);
      const tools = (await rpc(token, 'tools/list')).body.result.tools;
      expect(tools.map((t) => t.name)).toEqual(['create_label_draft', 'preview_label_draft']);
      expect(tools[1].annotations.readOnlyHint).toBe(true);
      expect(tools[1].inputSchema.required).toEqual(['target', 'name', 'widthMm', 'heightMm', 'elements']);
      expect(tools[1].inputSchema.properties).not.toHaveProperty('operation');
      expect(tools[0].inputSchema.properties.previewId.type).toBe('string');
      expect((await rpc(token, 'tools/call', { name: 'update_template' })).body.error.code).toBe(-32602);
      expect((await call(token, { ...args, typeCode: 'T' })).body.result.isError).toBe(true);
      expect(
        (await call(token, { ...args, elements: [{ ...args.elements[0], formatter: 'function(){}' }] })).body.result
          .isError,
      ).toBe(true);
      const res = await call(token, args);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const draft = res.body.result.structuredContent;
      expect(draft).toMatchObject({ identity, target });
      expect(draft.elementCount).toBe(2);
      const link = new URL(draft.previewUrl);
      expect(link.origin + link.pathname).toBe(pageUrl);
      expect(JSON.parse(link.searchParams.get('printerDraft'))).toEqual(['printBlock', draft.code]);
      expect(draft.warnings).toHaveLength(1);
      const saved = (await root.resource('printer').get({ ...page, code: draft.code })).body.data;
      expect(saved).toMatchObject({
        name: args.name,
        category: 'LABEL',
        publishedVersion: 0,
        hasDraft: true,
        enabled: false,
        typeCode: null,
        templateFields: [],
        requiredFields: [],
      });
      expect(saved.template.pages[0].elements[0].style.verticalAlign).toBe('middle');
      expect(saved.template.pages[0].elements[1].value).toBe('DEMO-QR');
      expect((await post('update', { id: saved.id, name: '人工改名', version: 1 })).status).toBe(200);
      const again = (await call(token, { ...args, notes: ['换备注'] })).body.result.structuredContent;
      expect(again).toMatchObject({ id: saved.id, code: saved.code, name: '人工改名' });
      expect((await post('destroy', { id: saved.id, version: 2 })).status).toBe(200);
      const hashKey = await manage(root, 'mcpCreateKey', { name: 'Hash 路由', pageUrl: origin + '/#/admin/printPage' });
      const next = (await call(hashKey.body.data.token, args)).body.result.structuredContent;
      expect(next.code).not.toBe(saved.code);
      expect(next.previewUrl).toContain('/#/admin/printPage?printerDraft=');
    });

    it('每把密钥独立撤销，跨用户隔离，关停和失去 root 后原密钥立即失效', async () => {
      await post('mcpSaveIdentity', identity);
      await post('mcpToggle', { enabled: true });
      const user = await app.db.getRepository('users').create({ values: { roles: ['root'] } });
      const admin = await app.agent().login(user);
      const first = await issue(admin, '电脑一');
      const second = await issue(admin, '电脑二');
      expect((await post('mcpRevokeKey', { id: first.id })).status).toBe(403);
      expect((await manage(admin, 'mcpRevokeKey', { id: first.id })).status).toBe(200);
      expect((await rpc(first.token, 'tools/list')).status).toBe(401);
      expect((await rpc(second.token, 'tools/list')).status).toBe(200);
      await post('mcpToggle', { enabled: false });
      expect((await call(second.token, args)).status).toBe(401);
      await post('mcpToggle', { enabled: true });
      expect((await rpc(second.token, 'ping')).status).toBe(200);
      await app.db.getRepository<BelongsToManyRepository>('users.roles', user.get('id')).set(['member']);
      expect((await call(second.token, args)).status).toBe(401);
    });
  });
});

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
import type { BelongsToManyRepository } from '@nocobase/database';
import { registerPrinterCollections } from '../catalog';
import UpgradePrinter from '../migrations/20261216000001-print-settings';
import { mcpTables, tables } from '../tables';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const page = { pageUid: 'printPage', blockUid: 'printBlock' };
const template = {
  panels: [{ width: '5', height: '5', printElements: [{ options: { formatter: 'function(){return 42}' } }] }],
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
      expect(res.body.data).toHaveLength(10);
      const keys: string[] = [];
      for (const name of names) {
        const entry = res.body.data.find((row) => row.name === name);
        expect(entry).toMatchObject({ from: 'db2cm', hidden: false, title: expect.stringMatching(/\S/) });
        keys.push(name + ':' + entry.key);
        const fields = Object.keys(app.db.getModel(name).rawAttributes);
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
    const old = { panels: [{ width: 100, height: 70, printElements: [] }] };
    const { id, version } = (await post('create', { name: '旧尺寸', template: old })).body.data;
    const changes = { id, version, name: '新尺寸', template, layout };
    expect((await post('update', { ...changes, layout: { ...layout, width: 25 } })).status).toBe(400);
    const record = await root.resource('printer').get({ ...page, id });
    expect(record.body.data).toMatchObject({ name: '旧尺寸', template: old, layout: null, version });
    const saved = await post('update', changes);
    expect(saved.body.data).toMatchObject({ name: '新尺寸', template, layout, version: version + 1 });
    expect((await post('update', changes)).status).toBe(409);
  });

  it('校验模板结构、拼版几何及活动画板，保留外层业务封装', async () => {
    expect((await post('create', { name: '无效', template: {} })).status).toBe(400);
    const wrapped = {
      template: JSON.stringify({ panels: [{ width: 100, height: 70, printElements: [] }, ...template.panels] }),
    };
    expect((await post('create', { name: '超宽', template: wrapped, layout })).status).toBe(400);
    const result = await post('create', { name: '多画板', template: wrapped, layout, panelIndex: 1 });
    expect(result.body.data).toMatchObject({ template: wrapped, layout });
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
    const tpl = await ok('create', {
      typeCode: type.code,
      name: '映射表格',
      category: 'DOCUMENT',
      rules: { 'detail.sku': { $eq: 'P2' } },
      template: {
        panels: [{ width: 5, height: 5, printElements: [{ options: { field: 'detail.sku', required: true } }] }],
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
    await ok('destroy', { id: tpl.id, version: tpl.version });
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

  it('自动按优先级分组，手动允许部分命中，固定跳过规则，预览不留痕，正式打印归档后可独立补打', async () => {
    const { code: typeCode } = await addType('auto');
    const buyer = await app.db.getRepository('testBuyers').create({ values: { title: '预览专用' } });
    const a = await addOrder('auto-a', buyer.get('id'));
    const b = await addOrder('auto-b');
    const fallback = await ok('create', { typeCode, name: '通用', template });
    const special = await ok('create', {
      typeCode,
      name: '指定',
      template,
      layout,
      priority: 2,
      rules: { code: { $eq: 'auto-a' } },
    });
    const disabled = await ok('create', { typeCode, name: '禁用', template, priority: 5, enabled: false });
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
    await ok('destroy', { id: special.id, version: special.version });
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
      panels: [{ width: 5, height: 5, printElements: [{ options: { field: 'buyer.title', required: true } }] }],
    };
    const tpl = await ok('create', {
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
    await ok('create', { typeCode, name: '按钮', template, rules: { 'lines.part': { $eq: 'visible' } } });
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
  });

  it('为旧版模板幂等回填依赖，保留版本、封装与手写函数', async () => {
    const template = {
      template: JSON.stringify({
        panels: [
          {
            height: 70,
            width: 100,
            printElements: [
              {
                options: {
                  field: 'code',
                  required: true,
                  formatter: 'function (t, v) { return "编号 " + v; }',
                  styler: 'function () { return {color:"red"}; }',
                },
              },
            ],
          },
        ],
      }),
    };
    const row = await app.db
      .getRepository(tables.template)
      .create({ values: { code: 'legacy', name: '旧模板', version: 7, template } });
    const invalid = {
      panels: [{ width: 10, height: 10, printElements: [{ options: { dataType: 'format', format: '[bad' } }] }],
    };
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

  it('明细写入失败时批次、明细和来源计数整体回滚', async () => {
    const { code: typeCode } = await addType('rollback');
    const id = await addOrder('rollback');
    await ok('create', { typeCode, name: '事务测试', template });
    const detail = app.db.getModel(tables.recordDetail);
    const before = await detail.count();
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
      expect((await ok('records', { search: '打印回滚验证' })).total).toBe(0);
    } finally {
      detail.removeHook('beforeCreate', 'printer-test-failure');
    }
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
      expect((await invoke(token, args)).body.result.isError).toBe(true);
      for (const other of ['', 'orchisky_printer_demoa_prod', 'orchisky_printer_demob_test']) {
        expect((await rpc(token, 'tools/list', {}, other)).status).toBe(403);
        expect((await call(token, { ...args, target: other })).body.result.isError).toBe(true);
        expect((await invoke(token, { ...check, target: other })).body.result.isError).toBe(true);
      }
      expect((await call(token, { ...args, productionConfirmation: 'yes' })).body.result.isError).toBe(true);
      expect(await count()).toBe(before);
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
      expect((await rpc(token, 'tools/list')).body.result.tools.map((t) => t.name)).toEqual(['create_label_draft']);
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
        enabled: false,
        typeCode: null,
        templateFields: [],
        requiredFields: [],
      });
      expect(saved.template.panels[0].printElements[0].options.textContentVerticalAlign).toBe('middle');
      expect(saved.template.panels[0].printElements[1].options.testData).toBe('DEMO-QR');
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

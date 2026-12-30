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

import { mockServer, type ExtendedAgent, type MockServer } from '@nocobase/test';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AfterPrintContext, BeforePrintHook, PrinterHookAPI } from '..';
import { tables } from '../tables';
import { RenderQueue } from '../render-queue';
import { singleLabel } from '../../common/serial';
import RegisterHookFields from '../migrations/20261230000001-print-hooks';
import { registerPackingHooks, splitPackages, recordPackages } from '../../../docs/hooks/examples/packingHooks';
import packingPrintEvents from '../../../docs/hooks/examples/packingPrintEvents';

const page = { pageUid: 'hookPage', blockUid: 'hookBlock' };
const template = structuredClone(require('../../../docs/examples/BOX_PRINT.json'));
template.pages[0].elements.find((el: any) => el.id === 'remark').value = { field: 'qty' };
const table = 'hookBoxes';
const definition = { code: 'BOX', name: '装箱', mode: 'DATABASE', sourceName: table };
const input = { printMode: 'auto', typeCode: definition.code, collectionName: table, ids: [1] };
const scene = { sceneCode: 'BOX_SCENE', recordIds: [1] };
const ok = (res: any) => {
  expect(res.status, JSON.stringify(res.body?.errors)).toBe(200);
  return res.body.data;
};

describe('业务打印 Hook', () => {
  let app: MockServer, root: ExtendedAgent, member: ExtendedAgent, printer: PrinterHookAPI;
  const post = (action: string, values: any = {}) => root.resource('printer')[action]({ ...page, values });
  const web = (action: string, values: any, agent = root) => agent.post('/printerScene:' + action).send(values);
  const api = (action: string, values: any) => root.post('/printerApi:' + action).send(values);
  const update = (patch: any) => post('saveSetting', { kind: 'type', item: { ...definition, id: 1, ...patch } });
  const count = async (id = 1) =>
    Number((await app.db.getRepository(table).findOne({ filterByTk: id })).get('printCount') ?? 0);
  const rowCounts = () =>
    Promise.all(
      [tables.record, tables.recordDetail, tables.reprintLog, 'hookLog'].map((t) => app.db.getRepository(t).count()),
    );
  const disposers: (() => void)[] = [];
  const split: BeforePrintHook = {
    code: 'box.split',
    name: '拆分',
    collections: [table],
    inputFields: ['qty', 'pack'],
    outputFields: [{ name: 'tail', title: '尾箱', type: 'boolean' }],
    handler: ({ records }) =>
      records.flatMap(({ sourceId, data }) => {
        const size = data.pack;
        return Array.from({ length: Math.ceil(data.qty / size) }, (_, i) => {
          const qty = Math.min(size, data.qty - i * size);
          return { sourceId, data: { qty, tail: qty < size } };
        });
      }),
  };
  const events: Omit<AfterPrintContext, 'ctx' | 'transaction'>[] = [];
  const write = async ({ ctx, transaction, ...event }: AfterPrintContext) => {
    expect(!!transaction && Object.is(transaction, ctx.transaction)).toBe(true);
    events.push(event);
    const repo = ctx.db.getRepository('hookLog');
    for (const { detailId, data } of event.details) {
      await repo.create({
        context: ctx,
        transaction,
        values: { detailId, supplier: data.supplier, action: event.action },
      });
    }
  };
  async function bind(before = split, handler = write) {
    disposers.push(printer.registerBeforeHook(before));
    disposers.push(
      printer.registerAfterHook({
        code: 'box.save',
        name: '登记',
        collections: [table],
        inputFields: ['supplier'],
        inputs: ['records', 'data'],
        handler,
      }),
    );
    ok(await update({ beforeHook: before.code, afterHook: 'box.save' }));
  }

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
    if (app.db.sequelize.getDialect() !== 'sqlite' || app.db.options.storage !== ':memory:')
      throw new Error('测试只允许使用内存 SQLite');
    await app.runCommandThrowError('install');
    await app.runCommandThrowError('start');
    printer = app.pm.get('@orchisky/plugin-printer') as unknown as PrinterHookAPI;
    app.db.collection({
      name: table,
      fields: [
        { name: 'code', type: 'string' },
        { name: 'qty', type: 'integer' },
        { name: 'pack', type: 'integer' },
        { name: 'supplier', type: 'string' },
        { name: 'printUserName', type: 'string' },
        { name: 'assocOrder', type: 'belongsTo', target: 'hookOrders', foreignKey: 'orderId', interface: 'm2o' },
        { name: 'printCount', type: 'integer' },
        { name: 'orderId', type: 'integer' },
        { name: 'extraNote', type: 'string' },
      ],
    });
    app.db.collection({
      name: 'hookOrders',
      fields: [
        { name: 'number', type: 'string' },
        { name: 'supplierCode', type: 'string' },
        { name: 'boxes', type: 'hasMany', target: table, foreignKey: 'orderId', interface: 'o2m' },
      ],
    });
    app.db.collection({
      name: 'hookLog',
      fields: [
        { name: 'detailId', type: 'bigInt' },
        { name: 'supplier', type: 'string' },
        { name: 'action', type: 'string' },
      ],
    });
    app.db.collection(packingPrintEvents);
    app.db.collection({
      name: 'packingOrders',
      fields: [
        { name: 'qty', type: 'integer' },
        { name: 'packSize', type: 'integer' },
        { name: 'materialCode', type: 'string' },
        { name: 'supplierCode', type: 'string' },
      ],
    });
    await app.db.sync();
    const users = app.db.getRepository('users');
    root = await app.agent().login(await users.create({ values: { roles: ['root'] } }));
    member = await app.agent().login(await users.create({ values: { roles: ['member'] } }));
    app.acl.getRole('member').grantAction(table + ':view', { fields: ['code', 'qty', 'pack', 'extraNote'] });
    await app.db.getRepository('desktopRoutes').create({
      values: {
        type: 'page',
        schemaUid: page.pageUid,
        children: [{ type: 'tabs', schemaUid: 'hookTab', hidden: true }],
      },
    });
    await app.db.getRepository<any>('uiSchemas').insert({
      'x-uid': page.pageUid,
      'x-component': 'Page',
      properties: {
        tab: {
          'x-uid': 'hookTab',
          'x-component': 'Grid',
          'x-async': true,
          properties: { printer: { 'x-uid': page.blockUid, 'x-component': 'PrinterBlock' } },
        },
      },
    });
    await app.db
      .getRepository('hookOrders')
      .create({ values: [{ number: 'MO1', supplierCode: 'S08' }, { number: 'MO2' }] });
    await app.db.getRepository(table).create({
      values: [
        {
          code: 'A',
          qty: 103,
          pack: 20,
          supplier: '供应商甲',
          extraNote: '原值',
          orderId: 1,
          printUserName: '箱头手填人',
        },
        { code: 'B', qty: 2, pack: 2, supplier: '供应商乙', orderId: 2 },
      ],
    });
    ok(await post('saveSetting', { kind: 'type', item: definition }));
    await app.db.getRepository(tables.template).create({
      values: ['FULL', 'TAIL'].map((code, index) => ({
        code,
        name: code,
        typeCode: definition.code,
        template,
        enabled: true,
        priority: index,
        rules: index ? { tail: { $eq: true } } : {},
        publishedVersion: 1,
        templateFields: ['code', 'qty', 'extraNote'],
        extraFields: ['extraNote'],
        requiredFields: ['code'],
      })),
    });
    const config = {
      code: scene.sceneCode,
      typeCode: definition.code,
      name: '整箱',
      input: 'both',
      dataFields: ['code', 'supplier', 'pack', 'qty'],
      previewFields: ['code'],
      copies: 2,
      enabled: true,
    };
    ok(await post('saveIntegration', { kind: 'scene', item: config }));
    ok(
      await post('saveIntegration', {
        kind: 'scene',
        item: {
          ...config,
          code: 'HOOK_SERIAL',
          input: 'records',
          serial: { sourceCollection: 'hookOrders', fieldName: 'boxes.id', groupField: 'number', labelField: 'code' },
        },
      }),
    );
  }, 90000);

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const dispose of disposers.splice(0)) dispose();
    events.length = 0;
    ok(await update({ beforeHook: null, afterHook: null }));
  });
  afterAll(async () => {
    await app?.destroy();
  });

  it('注册声明、范围、停用与旧清理函数，保留部分更新并允许显式清除', async () => {
    const other = { ...split, code: 'other', collections: ['hookOrders'] };
    const remove = printer.registerBeforeHook(other);
    disposers.push(remove);
    expect(() => printer.registerBeforeHook(other)).toThrow('重复注册');
    expect(() => printer.registerBeforeHook({ ...split, outputFields: [{ name: 'id', title: '主键' }] })).toThrow();
    expect(() => printer.registerBeforeHook({ ...split, inputFields: ['constructor.flag'] })).toThrow();
    expect((await update({ beforeHook: other.code })).status).toBe(400);
    expect((await update({ beforeHook: 'unknown' })).status).toBe(400);
    await bind();
    const settings = ok(await post('settings'));
    expect(settings.hooks.before.find((h: any) => h.code === split.code)).toEqual({
      code: split.code,
      name: split.name,
      inputs: ['records'],
      inputFields: split.inputFields,
      outputFields: split.outputFields,
      collections: [table],
    });
    expect(ok(await update({ name: '只修改名称' }))).toMatchObject({ afterHook: 'box.save', beforeHook: split.code });
    const release = disposers[1];
    release();
    const error = await web('prepare', scene);
    expect(error.headers['x-printer-error']).toBe('Hook.Unavailable');
    disposers.push(printer.registerBeforeHook(split));
    release();
    expect((await web('prepare', scene)).status).toBe(200);
    expect(ok(await update({ beforeHook: null }))).toMatchObject({ beforeHook: null, afterHook: 'box.save' });
    expect((await web('prepare', scene, member)).status).toBe(403);
    expect(events).toHaveLength(0);
  });

  it('前后置没有共同取数方式时拒绝保存，部分更新也保留原绑定', async () => {
    const afterHook = 'box.dataOnly';
    disposers.push(printer.registerBeforeHook(split));
    disposers.push(
      printer.registerAfterHook({ code: afterHook, name: '传入数据登记', inputs: ['data'], handler: write }),
    );
    ok(await update({ beforeHook: split.code }));
    expect((await update({ afterHook })).status).toBe(400);
    const current = ok(await post('settings')).types.find((type) => type.code === definition.code);
    expect(current).toMatchObject({ beforeHook: split.code, afterHook: null });
    ok(await update({ beforeHook: null, afterHook }));
    expect((await update({ beforeHook: split.code })).status).toBe(400);
  });

  it('前置与后置分别独立使用，旧批次补打遵循原绑定', async () => {
    await bind();
    ok(await update({ afterHook: null }));
    const early = ok(await post('issue', input));
    const splitRecord = ok(await post('record', { id: early.batchId }));
    expect(splitRecord.details).toHaveLength(6);
    expect(splitRecord.details[5]).toMatchObject({ sourceId: '1', splitIndex: 6, copyIndex: 1, data: { qty: 3 } });
    expect(events).toHaveLength(0);

    ok(await update({ beforeHook: null, afterHook: 'box.save' }));
    ok(await post('reprint', { id: early.batchId, detailIds: [splitRecord.details[5].id] }));
    expect(events).toHaveLength(0);
    const { batchId } = ok(await post('issue', { ...input, ids: [1, 2] }));
    expect(events).toHaveLength(1);
    expect(events[0].details).toMatchObject([
      { sourceId: '1', splitIndex: 1, copyIndex: 1, data: { qty: 103, printPage: 1, supplier: '供应商甲' } },
      { sourceId: '2', splitIndex: 1, copyIndex: 1, data: { qty: 2, printPage: 1, supplier: '供应商乙' } },
    ]);
    const detail = events[0].details[1];
    ok(await post('reprint', { id: batchId, detailIds: [detail.detailId] }));
    expect(events[1]).toMatchObject({ batchId, action: 'reprint', details: [detail] });
  });

  it('场景按整批加工、逐张匹配、逐份归档，提交重放只写一次', async () => {
    const calls: any[] = [];
    await bind({
      ...split,
      handler: (c) => {
        calls.push(c.records.map((r) => r.sourceId));
        const result = split.handler(c);
        c.records[0].data.extraNote = '不能修改原值';
        return result;
      },
    });
    const before = await count();
    const request = { ...scene, recordIds: [1, 1, 2] };
    const prepared = ok(await web('prepare', request));
    expect(calls).toEqual([[1, 2]]);
    expect(events).toHaveLength(0);
    expect(prepared.groups.map((g: any) => [g.code, g.data.length])).toEqual([
      ['FULL', 12],
      ['TAIL', 2],
    ]);
    expect(prepared.groups[1].data[1]).toMatchObject({
      code: 'A',
      qty: 3,
      pack: 20,
      supplier: '供应商甲',
      tail: true,
      printPage: 2,
      extraNote: '原值',
    });
    expect(prepared.groups[0].display.at(-1).code).toBe('B');
    const submit = { ...request, snapshot: prepared.snapshot, requestId: 'all-labels' };
    const receipt = ok(await web('issue', submit));
    expect(ok(await web('issue', submit))).toMatchObject({ replayed: true, batchId: receipt.batchId });
    expect(calls).toHaveLength(2);
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event).toMatchObject({
      action: 'print',
      batchId: receipt.batchId,
      input: 'records',
      sceneCode: scene.sceneCode,
      collectionName: table,
    });
    expect(event.batchCode).toMatch(/^PR-/);
    expect(event.details).toHaveLength(14);
    expect(new Set(event.details.map((d) => d.detailId)).size).toBe(14);
    const tail = event.details.find((d) => d.splitIndex === 6 && d.copyIndex === 2);
    expect(tail).toMatchObject({ sourceId: '1', templateCode: 'TAIL', data: { qty: 3, printPage: 2 } });
    expect(
      (await app.db.getRepository(tables.recordDetail).findOne({ filterByTk: tail.detailId })).toJSON(),
    ).toMatchObject({ recordId: receipt.batchId, data: tail.data, copyIndex: 2, splitIndex: 6 });
    expect(await count()).toBe(before + 1);
    expect(
      (await app.db.getRepository('hookLog').findOne({ filter: { detailId: tail.detailId } })).get('supplier'),
    ).toBe('供应商甲');
  });

  it('只打尾箱第二份，改绑后补打仍只执行原后置，失效时回滚补打日志', async () => {
    await bind();
    const prepared = ok(await web('prepare', scene));
    const selection = { id: 1, copy: 12 };
    const selected = singleLabel(prepared.groups, selection);
    expect(selected.data).toHaveLength(1);
    expect(selected.origins).toEqual([{ splitIndex: 6, copyIndex: 2, ordinal: 12 }]);
    const job = { ...scene, selection, snapshot: prepared.snapshot, requestId: 'tail-only' };
    expect((await web('issue', { ...job, requestId: 'invalid-label', selection: { id: 1, copy: 13 } })).status).toBe(
      400,
    );
    const { batchId } = ok(await web('issue', job));
    expect(events[0].details).toHaveLength(1);
    const detail = events[0].details[0];
    expect(detail).toMatchObject({ copyIndex: 2, splitIndex: 6, data: { qty: 3, printPage: 2 } });
    disposers.push(
      printer.registerAfterHook({
        name: '新登记',
        code: 'box.new',
        handler: () => {
          throw new Error('不应触发');
        },
      }),
    );
    ok(await update({ afterHook: 'box.new', beforeHook: null }));
    disposers[0]();
    const request = { id: batchId, detailIds: [detail.detailId] };
    const before = await count();
    const logs = ok(await post('reprint', { ...request, logsOnly: true })).logs;
    expect(events[1]).toMatchObject({ action: 'reprint', batchId, details: [detail], reprintLogId: logs[0].id });
    expect(await count()).toBe(before);
    const saved = await rowCounts();
    disposers[1]();
    expect((await post('reprint', request)).status).toBe(400);
    expect(await rowCounts()).toEqual(saved);
    expect(ok(await post('record', { id: batchId })).details[0].data).toEqual(detail.data);
  });

  it('后置写业务表后报错，整批回滚，原请求号重试成功且无重复记账', async () => {
    let reject = true;
    await bind(split, async (c) => {
      await write(c);
      if (reject) c.ctx.throw(400, '业务写入失败');
    });
    const snapshot = ok(await web('prepare', scene)).snapshot;
    const request = { ...scene, snapshot, requestId: 'rollback' };
    const initial = await rowCounts();
    const before = await count();
    expect((await web('issue', request)).status).toBe(400);
    expect(await rowCounts()).toEqual(initial);
    expect(await count()).toBe(before);
    reject = false;
    const { batchId } = ok(await web('issue', request));
    expect(await count()).toBe(before + 1);
    expect(events[1].details).toHaveLength(12);
    const saved = await rowCounts();
    reject = true;
    expect((await post('reprint', { id: batchId, detailIds: [events[1].details[0].detailId] })).status).toBe(400);
    expect(await rowCounts()).toEqual(saved);
  });

  it('已生成的箱一对一加工，保留手填人和关联供应商，按箱份数展开且不重复计次', async () => {
    const beforeHook = 'box.header';
    disposers.push(
      printer.registerBeforeHook({
        code: beforeHook,
        name: '箱头',
        collections: [table],
        inputFields: ['assocOrder.supplierCode', 'printUserName'],
        outputFields: [{ name: 'boxPrintUserName', title: '箱头填写人' }],
        handler: ({ records }) =>
          records.map(({ sourceId, data }) => ({
            sourceId,
            data: { boxPrintUserName: data.printUserName, supplierCode: data.assocOrder.supplierCode },
          })),
      }),
    );
    disposers.push(printer.registerAfterHook({ code: 'box.header.save', name: '装箱登记', handler: write }));
    ok(await update({ beforeHook, afterHook: 'box.header.save' }));
    const args = { sceneCode: 'BOX_PER_SOURCE', recordIds: [1] };
    ok(
      await post('saveIntegration', {
        kind: 'scene',
        item: {
          code: args.sceneCode,
          typeCode: definition.code,
          name: '按来源份数',
          input: 'records',
          copiesField: 'pack',
          count: false,
          enabled: true,
        },
      }),
    );
    const start = await count();
    expect((await web('prepare', args, member)).status).toBe(403);
    const snapshot = ok(await web('prepare', args)).snapshot;
    ok(await web('issue', { ...args, snapshot, requestId: 'prebuilt-box', selection: { id: 1, copy: 20 } }));
    expect(events).toHaveLength(1);
    expect(events[0].details).toMatchObject([
      {
        sourceId: '1',
        splitIndex: 1,
        copyIndex: 20,
        data: {
          qty: 103,
          boxPrintUserName: '箱头手填人',
          printUserName: events[0].printedBy,
          printPage: 20,
          extraNote: '原值',
          supplierCode: 'S08',
          assocOrder: { supplierCode: 'S08' },
        },
      },
    ]);
    expect(events[0].details[0].data.assocOrder).not.toHaveProperty('number');
    expect(await count()).toBe(start);
  });

  it('前置计算结果变化时拒绝旧快照，前置抛错不计次、不写流水', async () => {
    let revision = 1;
    await bind({
      ...split,
      handler: ({ ctx, records }) => {
        if (!revision) ctx.throw(400, '包装规则未配置');
        return records.map(({ sourceId }) => ({ sourceId, data: { revision } }));
      },
    });
    const start = await count();
    const saved = await rowCounts();
    const snapshot = ok(await web('prepare', scene)).snapshot;
    revision++;
    expect((await web('issue', { ...scene, snapshot, requestId: 'rules-changed' })).status).toBe(409);
    revision = 0;
    expect((await post('issue', input)).status).toBe(400);
    expect(await count()).toBe(start);
    expect(await rowCounts()).toEqual(saved);
    expect(events).toHaveLength(0);
  });

  it('工单先展开序列号，保留分组并仅对选中的目标计次', async () => {
    await bind();
    const params = { sceneCode: 'HOOK_SERIAL', recordIds: [2, 1] };
    const job = ok(await web('prepare', params));
    expect(job.serial.groups).toMatchObject([
      { sourceId: 2, title: 'MO2', labels: [{ id: 2, text: 'B', copies: 2 }] },
      { sourceId: 1, title: 'MO1', labels: [{ id: 1, text: 'A', copies: 12 }] },
    ]);
    const before = await count();
    const other = await count(2);
    ok(
      await web('issue', {
        ...params,
        snapshot: job.snapshot,
        selection: { id: 1, copy: 12 },
        requestId: 'serial-tail',
      }),
    );
    expect(events[0].details).toMatchObject([{ sourceId: '1', splitIndex: 6, copyIndex: 2 }]);
    expect(await count()).toBe(before + 1);
    expect(await count(2)).toBe(other);
  });

  it('独立按钮校验绑定快照，禁用后置不可绕过，旧历史不补挂后置', async () => {
    const old = ok(await post('issue', input));
    const history = ok(await post('record', { id: old.batchId }));
    await bind();
    const before = await count();
    ok(await post('reprint', { id: old.batchId, detailIds: [history.details[0].id] }));
    expect(events).toHaveLength(0);
    const preview = ok(await post('prepare', input));
    const chosen = { ...input, snapshot: preview.snapshot, selection: { id: 1, copy: 6 } };
    ok(await update({ afterHook: null }));
    expect((await post('issue', chosen)).status).toBe(409);
    expect(await count()).toBe(before);
    ok(await update({ afterHook: 'box.save' }));
    ok(await post('issue', chosen));
    expect(events[0].details).toMatchObject([{ splitIndex: 6, copyIndex: 1, data: { qty: 3 } }]);
    disposers[1]();
    expect((await post('issue', input)).status).toBe(400);
    expect(await count()).toBe(before + 1);
  });

  it('前置返回未知、遗漏、非法来源、保留字段或过量结果都拒绝整批提交', async () => {
    const before = await rowCounts();
    const item = { sourceId: 1, data: {} };
    let result: any;
    await bind({ ...split, handler: () => result });
    for (result of [
      null,
      [],
      [item],
      [item, { sourceId: 3, data: {} }],
      [{ sourceId: [1], data: {} }],
      [{ sourceId: 1, data: { id: 2 } }],
      [{ sourceId: 1, data: { printPage: 3 } }],
    ]) {
      expect((await post('issue', { ...input, ids: [1, 2] })).status).toBe(400);
    }
    result = Array(1001).fill(item);
    expect((await post('issue', input)).status).toBe(413);
    result = Array(501).fill(item);
    expect((await web('prepare', scene)).status).toBe(413);
    expect(await rowCounts()).toEqual(before);
    expect(events).toHaveLength(0);
  });

  it('上限 1000 份的事务回执不分页截断，也不按份累加来源次数', async () => {
    await bind({
      ...split,
      handler: ({ records }) =>
        Array.from({ length: 500 }, (_, index) => ({
          sourceId: records[0].sourceId,
          data: { qty: 1, sequence: index + 1 },
        })),
    });
    const start = await count();
    const snapshot = ok(await web('prepare', scene)).snapshot;
    const model = app.db.getModel(tables.recordDetail);
    let created = 0;
    model.addHook('beforeCreate', 'count-detail-events', () => {
      created++;
    });
    let receipt;
    try {
      receipt = ok(await web('issue', { ...scene, snapshot, requestId: 'limit-1000' }));
    } finally {
      model.removeHook('beforeCreate', 'count-detail-events');
    }
    const { batchId, copies } = receipt;
    expect(copies).toBe(1000);
    expect(created).toBe(1000);
    expect(events).toHaveLength(1);
    const { details } = events[0];
    expect(details).toHaveLength(1000);
    expect(new Set(details.map((d) => d.detailId)).size).toBe(1000);
    expect(details[999]).toMatchObject({
      sourceId: '1',
      splitIndex: 500,
      copyIndex: 2,
      data: { sequence: 500, printPage: 2 },
    });
    expect(await app.db.getRepository(tables.recordDetail).count({ filter: { recordId: batchId } })).toBe(1000);
    expect(await count()).toBe(start + 1);
  }, 60000);

  it('按 ID、传入数据、HTTP 试渲染与提交使用相同规则，只有正式提交写入业务表', async () => {
    const params = { sceneCode: scene.sceneCode, data: [{ code: 'X', qty: 23, pack: 20, supplier: '外部' }] };
    await bind();
    expect((await web('prepare', params)).headers['x-printer-error']).toBe('Hook.Input');
    disposers[0]();
    disposers.push(printer.registerBeforeHook({ ...split, inputs: ['records', 'data'] }));
    const miss = await web('prepare', { ...params, data: [{ code: 'X', qty: 2, pack: 20 }] });
    expect(miss.headers['x-printer-error']).toBe('Hook.MissingInput');
    const expected = ok(await web('prepare', params));
    expect(expected.groups[1].data[1]).toMatchObject({ code: 'X', qty: 3, printPage: 2 });
    expect(expected.groups[1].ids).toEqual(['input-1', 'input-1']);
    const matched = ok(await api('match', params));
    expect(matched.matches.map((m: any) => m.total)).toEqual([2]);
    expect(matched.serial).toMatchObject({ split: true, groups: [{ labels: [{ id: 'input-1', copies: 4 }] }] });
    vi.spyOn(RenderQueue.prototype, 'enqueue').mockResolvedValue({
      files: [Buffer.from('label')],
      pages: [{ width: 50, height: 50 }],
    });
    const before = await count();
    ok(await api('render', params));
    expect(events).toHaveLength(0);
    const request = { ...params, requestId: 'direct-data-submit' };
    const receipt = ok(await api('submit', request));
    expect(receipt.copies).toBe(4);
    expect(ok(await api('submit', request)).replayed).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ input: 'data', collectionName: 'input', sceneCode: scene.sceneCode });
    expect(events[0].details[3]).toMatchObject({
      sourceId: 'input-1',
      splitIndex: 2,
      copyIndex: 2,
      data: { supplier: '外部' },
    });
    const only = { ...params, selection: { id: 'input-1', copy: 4 }, requestId: 'direct-data-one' };
    expect(ok(await api('submit', only)).copies).toBe(1);
    expect(events[1].details).toMatchObject([{ sourceId: 'input-1', splitIndex: 2, copyIndex: 2, data: { qty: 3 } }]);
    expect((await api('submit', { ...only, selection: { id: 'input-1', copy: 3 } })).status).toBe(409);
    expect(events).toHaveLength(2);
    expect(await count()).toBe(before);
  });

  it.runIf(process.env.PRINTER_TEST_UI === '1')(
    'Chrome 配置处理器、取消预览、选择尾箱第二份，核对业务回执',
    async () => {
      await bind();
      disposers.push(printer.registerBeforeHook({ ...split, code: 'other.scope', collections: ['hookOrders'] }));
      ok(await update({ beforeHook: null, afterHook: null }));
      const browser = require('../../../tests/support/integration-browser.cjs');
      await browser(async (path: string, values: any) => {
        const [resource, action] = path.split(':');
        return ok(resource === 'printer' ? await post(action, values) : await web(action, values));
      }, 'hooks');
      expect(events).toHaveLength(1);
      expect(events[0].details).toMatchObject([
        { templateCode: 'TAIL', splitIndex: 6, copyIndex: 2, data: { qty: 3, printPage: 2 } },
      ]);
    },
    90000,
  );

  it('运行接入文档的代码，发布带计算字段的模板，按明细登记首打及多次补打', async () => {
    const collectionName = 'packingOrders';
    const typeCode = 'PACKING';
    const logs = app.db.getRepository('packingPrintEvents');
    const orders = app.db.getRepository(collectionName);
    const order = { qty: 100, packSize: 20, materialCode: 'M01', supplierCode: 'S12' };
    const id = (await orders.create({ values: order })).get('id');
    const invalid = (await orders.create({ values: { ...order, packSize: 0 } })).get('id');
    disposers.push(registerPackingHooks(printer));
    ok(
      await post('saveSetting', {
        kind: 'type',
        item: {
          code: typeCode,
          name: '按件拆箱',
          mode: 'DATABASE',
          sourceName: collectionName,
          beforeHook: splitPackages.code,
          afterHook: recordPackages.code,
        },
      }),
    );
    await publishLabel(typeCode, 'labelQty');
    const request = { printMode: 'auto', typeCode, collectionName, ids: [id] };
    expect((await post('issue', { ...request, ids: [id, invalid] })).status).toBe(400);
    const job = ok(await post('prepare', request));
    expect(job.groups[0].data.map((row: any) => row.labelQty)).toEqual([20, 20, 20, 20, 20]);
    expect(await logs.count()).toBe(0);
    const { batchId } = ok(await post('issue', { ...request, snapshot: job.snapshot }));
    const original = await logs.find({ sort: ['splitIndex'] });
    expect(original).toHaveLength(5);
    const detailId = original[4].get('detailId');
    expect(original[4].toJSON()).toMatchObject({
      batchId,
      action: 'print',
      reprintLogId: null,
      labelQty: 20,
      splitIndex: 5,
      copyIndex: 1,
    });
    await orders.update({ filterByTk: id, values: { supplierCode: 'S99', qty: 105 } });
    for (let i = 0; i < 2; i++) ok(await post('reprint', { id: batchId, detailIds: [detailId] }));
    const repeated = await logs.find({ filter: { action: 'reprint' } });
    expect(repeated).toHaveLength(2);
    expect(new Set(repeated.map((row) => row.get('reprintLogId'))).size).toBe(2);
    expect(repeated.map((row) => row.toJSON())).toMatchObject(
      Array(2).fill({
        batchId,
        detailId,
        materialCode: 'M01',
        supplierCode: 'S12',
        labelQty: 20,
      }),
    );
  });

  it('按模型声明依赖，映射后交给前置，后置读取原关联字段和计算结果', async () => {
    const typeCode = 'MAPPED_BOX';
    const model = 'PACK_MODEL';
    const inputFields = ['grossQty', 'capacity'];
    const beforeHook = 'model.split';
    const afterHook = 'model.save';
    disposers.push(
      printer.registerBeforeHook({
        code: beforeHook,
        name: '模型计算',
        models: [model],
        inputFields,
        outputFields: [{ name: 'leftover', title: '尾数', type: 'integer' }],
        handler: ({ records }) =>
          records.map(({ sourceId, data }) => ({ sourceId, data: { leftover: data.grossQty % data.capacity } })),
      }),
    );
    disposers.push(
      printer.registerAfterHook({
        code: afterHook,
        name: '模型登记',
        models: [model],
        inputFields: ['vendor', 'leftover'],
        handler: write,
      }),
    );
    const save = async (kind: string, item: any) => ok(await post('saveSetting', { kind, item }));
    await save('model', {
      code: model,
      name: '包装',
      fields: [...inputFields, 'vendor'].map((path) => ({
        path,
        title: path,
        type: path === 'vendor' ? 'string' : 'integer',
      })),
    });
    await save('type', { code: typeCode, name: '模型打印', mode: 'MODEL', sourceName: model, beforeHook, afterHook });
    await save('mapping', {
      code: 'MAP_BOX',
      name: '装箱映射',
      typeCode,
      collectionName: table,
      details: [
        { modelField: 'grossQty', collectionField: 'qty' },
        { modelField: 'capacity', collectionField: 'pack' },
        { modelField: 'vendor', collectionField: 'supplier' },
      ],
    });
    await publishLabel(typeCode, 'leftover');
    const request = { ...input, typeCode };
    ok(await post('issue', request));
    expect(events[0]).toMatchObject({
      typeCode,
      collectionName: table,
      details: [{ data: { grossQty: 103, capacity: 20, vendor: '供应商甲', leftover: 3 } }],
    });
    expect(events[0].details[0].data).not.toHaveProperty('extraNote');
  });

  async function publishLabel(typeCode: string, field: string) {
    const design = {
      schemaVersion: 1,
      pages: [
        {
          width: 50,
          height: 50,
          elements: [{ id: 'qty', type: 'text', value: { field }, x: 2, y: 3, width: 37, height: 7 }],
        },
      ],
    };
    const { id, version } = ok(await post('create', { name: typeCode, typeCode, category: 'LABEL', template: design }));
    ok(await post('publish', { id, version, enableOnPublish: true }));
  }

  it('历史扩展字段重复登记不改动现有类型和批次', async () => {
    await bind();
    const receipt = ok(await post('issue', input));
    const upgrade = new RegisterHookFields({
      db: app.db,
      sequelize: app.db.sequelize,
      queryInterface: app.db.sequelize.getQueryInterface(),
    });
    await upgrade.up();
    await upgrade.up();
    const fields = await app.db.getRepository('fields').find({ filter: { collectionName: tables.templateType } });
    expect(fields.map((f) => f.get('name'))).toEqual(expect.arrayContaining(['beforeHook', 'afterHook']));
    expect(ok(await post('record', { id: receipt.batchId })).hookBinding.afterHook).toBe('box.save');
  });
});

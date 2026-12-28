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

import { mockServer, type MockServer, type ExtendedAgent } from '@nocobase/test';
import { beforeAll, afterAll, expect, describe, it, vi } from 'vitest';
import { tables, integrationTables } from '../tables';
import { RenderQueue, RenderFailure } from '../render-queue';
import { createServer } from 'node:http';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import jwt from 'jsonwebtoken';

const page = { pageUid: 'pPage', blockUid: 'pBlock' };
const scene = {
  code: 'BOX_PRINT',
  name: '装箱打印',
  typeCode: 'BOX',
  enabled: true,
  input: 'both',
  dataFields: ['code', 'pieces'],
  copiesField: 'pieces',
  formats: ['png', 'pdf', 'html'],
  dpi: 203,
};
const call = { sceneCode: scene.code, recordIds: [1] };
const serial = {
  sourceCollection: 'demoOrders',
  fieldName: 'serials.id',
  groupField: 'number',
  labelField: 'code',
  labelTitle: '产品序列号',
};
const serialScene = { ...scene, code: 'WORK_SERIAL', name: '工单序列号', input: 'records', serial };
const serialRequest = { sceneCode: serialScene.code, recordIds: [2, 1] };
const template = require('../../../docs/examples/BOX_PRINT.json');
const ok = (res: any) => {
  expect(res.status, JSON.stringify(res.body?.errors)).toBe(200);
  return res.body.data;
};

describe('打印场景与开发接口', () => {
  let app: MockServer, root: ExtendedAgent, member: ExtendedAgent, memberId: number;
  const admin = (action: string, values: any = {}, agent = root) =>
    agent.resource('printer')[action]({ ...page, values });
  const save = (kind: string, item: any, operation = 'save') => admin('saveIntegration', { kind, item, operation });
  const internal = (action: string, values: any, agent = member) => agent.post('/printerScene:' + action).send(values);
  const api = (action: string, values: any, agent = member) => agent.post('/printerApi:' + action).send(values);
  const testToken = async () => {
    const info = await app.authManager.tokenController.add({ userId: memberId });
    return jwt.sign({ userId: memberId, temp: true, signInTime: Date.now() }, process.env.APP_KEY, {
      jwtid: info.jti,
      expiresIn: 120,
    });
  };
  const count = async () =>
    Number((await app.db.getRepository('demoBoxes').findOne({ filterByTk: 1 })).get('printCount') ?? 0);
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
    app.db.collection({
      name: 'demoBoxes',
      fields: [
        { type: 'string', name: 'code' },
        { type: 'integer', name: 'pieces' },
        { type: 'string', name: 'privateNote' },
        { type: 'integer', name: 'printCount' },
      ],
    });
    app.db.collection({
      name: 'demoOrders',
      fields: [
        { type: 'string', name: 'number' },
        { type: 'hasMany', name: 'serials', target: 'demoBoxes', foreignKey: 'orderId' },
      ],
    });
    await app.db.sync();
    const users = app.db.getRepository('users');
    root = await app.agent().login(await users.create({ values: { roles: ['root'] } }));
    const user = await users.create({ values: { roles: ['member'] } });
    memberId = user.get('id');
    member = await app.agent().login(user);
    const role = app.acl.getRole('member');
    role.grantAction('demoBoxes:view', { fields: ['code', 'pieces'], filter: { code: { $ne: 'OTHER' } } });
    role.grantAction('demoOrders:view', { fields: ['number', 'serials'], filter: { number: { $ne: 'PRIVATE' } } });
    await app.db.getRepository('desktopRoutes').create({
      values: {
        type: 'page',
        schemaUid: page.pageUid,
        children: [{ type: 'tabs', schemaUid: 'pTab', hidden: true }],
      },
    });
    await app.db.getRepository<any>('uiSchemas').insert({
      'x-uid': page.pageUid,
      'x-component': 'Page',
      properties: {
        tab: {
          'x-uid': 'pTab',
          'x-component': 'Grid',
          'x-async': true,
          properties: {
            block: { 'x-uid': page.blockUid, 'x-component': 'PrinterBlock' },
            action: {
              'x-uid': 'serialAction',
              'x-component': 'PrinterAction',
              'x-component-props': {
                printConfig: {
                  printMode: 'auto',
                  typeCode: 'BOX',
                  collectionName: 'demoBoxes',
                  selectionMode: 'single',
                  previewBeforePrint: true,
                  serial,
                },
              },
            },
          },
        },
      },
    });
    await app.db.getRepository('demoOrders').create({
      values: ['A-001', 'B-002', 'EMPTY', 'MIX', 'PRIVATE'].map((number) => ({ number })),
    });
    await app.db.getRepository('demoBoxes').create({
      values: [
        { code: 'ABC', pieces: 2, privateNote: '不应返回' },
        { code: 'OTHER', pieces: 1, orderId: 4 },
        { code: 'SN-1', pieces: 1, orderId: 1 },
        { code: 'SN-2', pieces: 2, orderId: 1 },
        { code: 'SN-3', pieces: 1, orderId: 2 },
        { code: 'SN-4', pieces: 1, orderId: 4 },
        { code: 'SN-5', pieces: 1, orderId: 5 },
      ],
    });
    await app.db
      .getRepository(tables.templateType)
      .create({ values: { name: '装箱', code: 'BOX', sourceName: 'demoBoxes', mode: 'DATABASE' } });
    await app.db.getRepository(tables.template).create({
      values: ['ONE', 'TWO', 'DRAFT'].map((code, i) => ({
        code,
        name: ['装箱标签', '外箱备选标签', '未发布标签'][i],
        enabled: true,
        template,
        publishedVersion: i === 2 ? 0 : 3,
        priority: 10 - i,
        typeCode: 'BOX',
        templateFields: ['code', 'printPage'],
        requiredFields: ['code'],
      })),
    });
    ok(await save('scene', scene));
  }, 60000);
  afterAll(async () => {
    await app?.destroy();
  });

  it('隔离管理与通用底表，列表走真实响应包装', async () => {
    expect((await admin('integrations', {}, member)).status).toBe(403);
    for (const name of Object.values(integrationTables)) expect((await root.resource(name).list()).status).toBe(403);
    expect(ok(await admin('integrations')).scenes).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: scene.code, revision: 1 })]),
    );
    expect(ok(await internal('scenes', {}))[0]).toMatchObject({ code: scene.code, printServer: false });
    expect((await save('scene', { ...scene, code: 'INVALID_MODE', printServer: 'true' })).status).toBe(400);
    expect((await internal('scenes', {}, app.agent())).status).not.toBe(200);
    const jobs = await admin('integrationJobs', { page: 1, pageSize: 10 });
    expect(ok(jobs)).toMatchObject({ items: [], total: 0 });
  });
  it('来源主键不是 id 时在配置阶段提示，仍可使用传入数据模式', async () => {
    app.db.collection({
      name: 'skuByCode',
      autoGenId: false,
      fields: [{ name: 'code', type: 'string', primaryKey: true }],
    });
    await app.db.sync();
    await app.db.getRepository(tables.templateType).create({
      values: { name: '按编码管理的物料', code: 'SKU', sourceName: 'skuByCode', mode: 'DATABASE' },
    });
    const input = { ...scene, typeCode: 'SKU', code: 'SKU_BY_CODE', enabled: false };
    expect((await save('scene', input)).status).toBe(400);
    const saved = ok(await save('scene', { ...input, input: 'data' }));
    expect(saved.item).toMatchObject({ input: 'data', count: false, collectionName: '' });
  });
  it('取数权限、模板匹配、张数、手选和快照计次', async () => {
    const hits = ok(await internal('match', { typeCode: 'BOX', recordIds: [1] }));
    expect(hits.matches.map((m: any) => m.code)).toEqual(['ONE', 'TWO']);
    const chosen = { ...call, templateCode: 'TWO' };
    const job = ok(await internal('prepare', chosen));
    expect(job.groups[0].code).toBe('TWO');
    expect(job.groups[0].data.map((r: any) => r.printPage)).toEqual([1, 2]);
    expect(job.groups[0].data[0].privateNote).toBeUndefined();
    expect((await internal('prepare', { ...call, recordIds: [2] })).status).toBe(403);
    expect((await internal('issue', { ...chosen, requestId: 'a' })).status).toBe(400);
    const previous = await count();
    const input = { ...chosen, snapshot: job.snapshot, requestId: 'order-1' };
    const first = ok(await internal('issue', input));
    expect(first.replayed).toBe(false);
    expect(ok(await internal('issue', input))).toMatchObject({
      jobId: first.jobId,
      batchId: first.batchId,
      replayed: true,
    });
    expect((await internal('issue', { ...input, templateCode: 'ONE' })).status).toBe(409);
    expect(await count()).toBe(previous + 1);
    expect(ok(await api('status', { requestId: 'order-1' }))).toMatchObject({
      status: 'completed',
      result: { copies: 2 },
    });
    expect((await api('status', { requestId: 'order-1' }, root)).status).toBe(404);
    expect(
      (await internal('issue', { ...input, requestId: 'stale', snapshot: { ...job.snapshot, digest: '0'.repeat(64) } }))
        .status,
    ).toBe(409);
    expect(await count()).toBe(previous + 1);
  });
  it('平台登录后各端可调用，第三方只用平台令牌，数据权限和管理权限保留', async () => {
    expect((await api('match', call, app.agent())).status).not.toBe(200);
    expect((await api('match', call, app.agent()).set('X-Printer-Key', 'obsolete')).status).not.toBe(200);
    expect(ok(await api('match', call)).matches).toHaveLength(2);
    expect((await api('match', { ...call, recordIds: [2] })).status).toBe(403);
    expect((await api('prepare', call)).status).not.toBe(200);
    expect((await save('app', { code: 'OLD' })).status).toBe(400);
    const catalog = ok(await admin('integrations'));
    expect(catalog.apps).toBeUndefined();
    const { item } = ok(await save('scene', { ...scene, code: 'OLD_SCENE', enabled: undefined }));
    expect(item.enabled).toBe(true);
    // 模拟旧配置，不迁移数据库也能登录后直用。
    await app.db.getRepository(integrationTables.scenes).update({
      filterByTk: item.code,
      values: { config: { ...item, channels: ['web'], roles: ['root'] } },
    });
    const input = { ...call, sceneCode: item.code };
    expect(ok(await api('match', input)).matches).toHaveLength(2);
    expect((await api('match', { ...input, channel: 'android' })).status).toBe(400);
    expect((await member.post('/printerSdk:match').send(input)).status).not.toBe(200);
    expect((await internal('submit', { ...input, requestId: 'no-internal-submit' })).status).not.toBe(200);
    expect(ok(await internal('scenes', {})).map((s) => s.code)).toContain(item.code);
    expect(ok(await admin('integrations')).scenes.find((s) => s.code === item.code)).not.toHaveProperty('roles');
    ok(await save('scene', item, 'disable'));
    expect((await api('match', input)).status).toBe(403);
  });
  it('拒绝跨场景、无权表、临时数据多余字段和异常张数', async () => {
    for (const values of [
      { ...call, data: {} },
      { ...call, collectionName: 'users' },
      { ...call, revision: -1 },
      { ...call, recordIds: Array(1001).fill(1) },
      { ...call, channel: 'unsupported' },
      { sceneCode: scene.code, data: { pieces: 1, code: 'ABC', secret: 1 } },
      { sceneCode: scene.code, data: { code: 'ABC', pieces: 0 } },
      { sceneCode: scene.code, data: { code: 'ABC', pieces: 1001 } },
    ])
      expect((await internal('prepare', values)).status).toBeGreaterThanOrEqual(400);
    expect(
      ok(await internal('prepare', { templateCode: 'ONE', data: { code: '临时', pieces: 1 } })).groups[0].data[0].code,
    ).toBe('临时');
    const { item } = ok(await save('scene', { ...scene, code: 'B' }));
    expect(ok(await internal('match', { ...call, sceneCode: item.code })).matches).toHaveLength(2);
    expect((await internal('match', { typeCode: 'BOX', recordIds: [1] }, root)).status).toBe(409);
    expect((await save('scene', { ...item, revision: 8 })).status).toBe(409);
    ok(await save('scene', item, 'disable'));
  });
  it('尊重已保存的文件白名单，仅开放 HTML 时默认返回 HTML，未开放时不归档', async () => {
    const before = await count();
    const code = 'HTML_ONLY';
    const input = { ...call, sceneCode: code };
    const { item } = ok(await save('scene', { ...scene, code, formats: ['html'] }));
    const q = vi.spyOn(RenderQueue.prototype, 'enqueue').mockResolvedValue({
      pages: [{ width: 50, height: 50 }],
      files: [Buffer.from('<!DOCTYPE html>')],
    });
    try {
      const result = ok(await api('render', input));
      expect(result).toMatchObject({ format: 'html', mimeType: 'text/html', encoding: 'base64' });
      expect(result).not.toHaveProperty('dpi');
      expect(result).not.toHaveProperty('batchId');
      expect(q.mock.calls[0][0].output).toEqual({ format: 'html', encoding: 'base64', scope: 'sheet' });
      const { item: old } = ok(await save('scene', { ...item, formats: ['pdf', 'png'] }));
      const attempt = { ...input, output: { format: 'html' }, requestId: 'denied-html' };
      expect((await api('submit', attempt)).status).toBe(403);
      expect(ok(await api('status', { requestId: attempt.requestId })).status).toBe('failed');
      expect((await api('render', { ...input, output: { format: 'xml' } })).status).toBe(400);
      expect(q).toHaveBeenCalledTimes(1);
      expect(ok(await api('render', input)).format).toBe('png');
      expect((await save('scene', { ...old, formats: ['docx'] })).status).toBe(400);
      ok(await save('scene', old, 'disable'));
      expect(await count()).toBe(before);
    } finally {
      q.mockRestore();
    }
  });

  it('排版失败不计次，原请求号允许重试', async () => {
    const before = await count();
    const input = { ...call, requestId: 'retry-on-failure' };
    const q = vi
      .spyOn(RenderQueue.prototype, 'enqueue')
      .mockRejectedValueOnce(new RenderFailure('Export.RenderFailed'));
    try {
      expect((await api('submit', input)).status).toBeGreaterThanOrEqual(400);
      expect(ok(await api('status', { requestId: input.requestId })).status).toBe('failed');
      expect(await count()).toBe(before);
      q.mockResolvedValueOnce({ pages: [{ width: 50, height: 50 }], files: [Buffer.from('test')] });
      expect(ok(await api('submit', input)).batchId).toBeTruthy();
      expect(await count()).toBe(before + 1);
    } finally {
      q.mockRestore();
    }
  });

  it.runIf(process.env.PRINTER_TEST_CHROME === '1')(
    '真实浏览器生成多张 PNG、PDF，第三方正式提交重试不重复计次',
    async () => {
      const before = await count();
      const job = ok(await api('render', { ...call, output: { format: 'png' } }));
      expect(job.files).toHaveLength(2);
      for (const file of job.files) expect(Buffer.from(file.base64, 'base64').readUInt32BE(16)).toBe(400);
      expect(
        (await api('render', { ...call, output: { format: 'pdf', encoding: 'binary' } })).headers['content-type'],
      ).toContain('application/pdf');
      expect(await count()).toBe(before);
      const req = { ...call, requestId: 'pack-001' };
      const first = ok(await api('submit', req));
      const second = ok(await api('submit', req));
      expect(second).toMatchObject({ jobId: first.jobId, replayed: true, batchId: first.batchId, pageCount: 2 });
      expect(await count()).toBe(before + 1);
    },
    60000,
  );
  it('固定和手选场景限制正式模板，源表更换、旧版本和调试提交一律拦截', async () => {
    const fixed = {
      ...scene,
      code: 'FIXED',
      printMode: 'fixed',
      templateCodes: ['TWO'],
      formats: [],
      count: false,
      previewFields: ['code'],
    };
    expect((await save('scene', { ...fixed, templateCodes: ['DRAFT'] })).status).toBe(400);
    const { item } = ok(await save('scene', fixed));
    const input = { sceneCode: fixed.code, recordIds: [1, 1] };
    const preview = ok(await internal('prepare', input));
    expect(preview.groups[0]).toMatchObject({ code: 'TWO', publishedVersion: 3, ids: [1, 1] });
    expect(preview.groups[0].display[0].code).toBe('ABC');
    expect((await internal('render', input)).status).toBe(403);
    expect((await internal('prepare', { ...input, templateCode: 'ONE' })).status).toBe(403);
    expect((await internal('match', { ...input, expectedCollection: 'other' })).status).toBe(409);
    expect((await internal('match', { ...input, channel: 'android' })).status).toBe(400);
    expect((await internal('match', { ...input, debug: true })).status).toBe(403);
    expect((await api('submit', { ...input, debug: true, requestId: 'debug' }, root)).status).toBe(400);
    const before = await count();
    const receipt = ok(await internal('issue', { ...input, snapshot: preview.snapshot, requestId: 'web-fixed' }));
    expect(receipt.batchId).toBeTruthy();
    expect(await count()).toBe(before);
    const changed = ok(await save('scene', { ...item, printMode: 'manual', templateCodes: ['ONE', 'TWO'] })).item;
    expect((await internal('prepare', { ...input, revision: 1, templateCode: 'ONE' })).status).toBe(409);
    expect((await internal('prepare', input)).status).toBe(400);
    expect(ok(await internal('prepare', { ...input, templateCode: 'ONE' })).groups[0].code).toBe('ONE');
    ok(await save('scene', changed, 'disable'));
    expect((await internal('match', input)).status).toBe(403);
  });
  it('处理中的重复提交不会再次渲染，渲染时停用场景不会生成正式记录', async () => {
    const { item } = ok(await save('scene', { ...scene, code: 'STOP' }));
    const input = { ...call, sceneCode: item.code, requestId: 'in-flight' };
    const before = await count();
    const history = () => app.db.getRepository(tables.record).count();
    const previous = await history();
    let started: () => void;
    let release: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const open = new Promise<void>((resolve) => {
      started = resolve;
    });
    const q = vi.spyOn(RenderQueue.prototype, 'enqueue').mockImplementationOnce(async () => {
      started();
      await hold;
      return { files: [Buffer.from('test')], pages: [{ width: 50, height: 50 }] };
    });
    const first = api('submit', input).then((v) => v);
    try {
      await open;
      expect(ok(await api('status', { requestId: input.requestId })).status).toBe('processing');
      expect((await api('submit', input)).status).toBe(409);
      expect(q).toHaveBeenCalledTimes(1);
      ok(await save('scene', item, 'disable'));
      release();
      expect((await first).status).toBe(403);
      expect(await count()).toBe(before);
      expect(await history()).toBe(previous);
    } finally {
      release();
      q.mockRestore();
    }
  });
  it('临时数据请求键顺序变化仍可重试，只归档一次，调用记录不回传原始字段和密钥', async () => {
    const req = { requestId: 'inline-replay', sceneCode: scene.code, data: { code: 'SAMPLE-SENSITIVE', pieces: 2 } };
    const before = await count();
    const q = vi
      .spyOn(RenderQueue.prototype, 'enqueue')
      .mockResolvedValue({ files: [Buffer.from('a')], pages: [{ width: 50, height: 50 }] });
    try {
      const first = ok(await api('submit', req));
      expect(first.copies).toBe(2);
      expect(ok(await api('submit', { ...req, data: { pieces: 2, code: req.data.code } }))).toMatchObject({
        jobId: first.jobId,
        replayed: true,
      });
      expect((await api('submit', { ...req, data: { pieces: 1, code: req.data.code } })).status).toBe(409);
      expect(await count()).toBe(before);
      const items = ok(await admin('integrationJobs', { search: 'inline-replay' }));
      expect(items.total).toBe(1);
      expect(items.items[0]).toMatchObject({
        owner: 'user/' + memberId,
        status: 'completed',
        result: { copies: 2, batchId: first.batchId },
      });
      expect(JSON.stringify(items)).not.toContain('Bearer ');
      expect(JSON.stringify(items)).not.toContain(req.data.code);
      expect(await app.db.getRepository(tables.recordDetail).count({ filter: { recordId: first.batchId } })).toBe(2);
      expect(
        (
          await api('submit', {
            ...call,
            requestId: 'huge',
            recordIds: undefined,
            data: { code: 'X'.repeat(16000), pieces: 1000 },
          })
        ).status,
      ).toBe(413);
    } finally {
      q.mockRestore();
    }
  });
  it('发布或业务内容在渲染中变化时不计次，改场景后旧预览不能提交', async () => {
    const before = await count();
    const table = app.db.getRepository('demoBoxes');
    const q = vi.spyOn(RenderQueue.prototype, 'enqueue').mockImplementationOnce(async () => {
      await table.update({ filterByTk: 1, values: { pieces: 3 } });
      return { files: [Buffer.from('test')], pages: [{ width: 50, height: 50 }] };
    });
    try {
      expect((await api('submit', { ...call, requestId: 'mutate' })).status).toBe(409);
      expect(await count()).toBe(before);
    } finally {
      q.mockRestore();
      await table.update({ filterByTk: 1, values: { pieces: 2 } });
    }
    const { item } = ok(await save('scene', { ...scene, code: 'RACE' }));
    const input = { ...call, sceneCode: item.code };
    const { snapshot } = ok(await internal('prepare', input));
    const updated = ok(await save('scene', { ...item, preview: false })).item;
    expect((await internal('issue', { ...input, requestId: 'changed', snapshot })).status).toBe(409);
    ok(await save('scene', updated, 'disable'));
  });

  // 浏览器和接口用例也允许单独运行，按需初始化序列号场景，避免干扰单场景自动匹配。
  async function ensureSerialScene() {
    const scenes = app.db.getRepository(integrationTables.scenes);
    if (!(await scenes.findOne({ filter: { code: serialScene.code } }))) ok(await save('scene', serialScene));
  }

  it('按勾选工单分组并展开已有序列号，选一张保留原张号，整批按序列号计次', async () => {
    const invalid = { ...serialScene, code: 'BAD' };
    expect((await save('scene', { ...invalid, input: 'both' })).status).toBe(400);
    expect((await save('scene', { ...invalid, serial: { ...serial, fieldName: 'number' } })).status).toBe(400);
    expect((await save('scene', { ...invalid, serial: { ...serial, fieldName: 'serials.code' } })).status).toBe(400);
    await ensureSerialScene();
    const getCounts = async () => {
      const rows = await app.db.getRepository('demoBoxes').find({ filter: { id: { $in: [3, 4, 5] } }, sort: ['id'] });
      return rows.map((r) => r.get('printCount') ?? 0);
    };
    const m = ok(await api('match', serialRequest));
    expect(m.matches.map((t) => t.count)).toEqual([3, 3]);
    expect(m.serial).toMatchObject({
      labelTitle: serial.labelTitle,
      groups: [
        { sourceId: 2, title: 'B-002', labels: [{ id: 5, text: 'SN-3' }] },
        {
          sourceId: 1,
          title: 'A-001',
          labels: [
            { id: 3, text: 'SN-1' },
            { id: 4, text: 'SN-2' },
          ],
        },
      ],
    });
    const preview = ok(
      await internal('prepare', { ...serialRequest, expectedCollection: 'demoOrders', recordIds: [2, '2', 1] }),
    );
    expect(preview.serial).toEqual(m.serial);
    expect(preview.scene.collectionName).toBe('demoOrders');
    expect(preview.collectionName).toBe('demoBoxes');
    expect(preview.groups[0].ids).toEqual([5, 3, 4, 4]);
    expect(preview.groups[0].data.map((row) => row.printPage)).toEqual([1, 1, 1, 2]);
    expect((await internal('prepare', { ...serialRequest, recordIds: [1, 3] })).status).toBe(400);
    for (const recordIds of [[4], [5], [99]]) {
      expect((await internal('prepare', { ...serialRequest, recordIds })).status).toBe(403);
    }
    expect((await internal('prepare', { ...serialRequest, expectedCollection: 'demoBoxes' })).status).toBe(409);
    const req = { ...serialRequest, snapshot: preview.snapshot };
    for (const selection of [
      { id: 4, copy: 3 },
      { id: 2, copy: 1 },
      { id: 4, copy: 0 },
    ]) {
      expect((await internal('issue', { ...req, requestId: 'bad-' + selection.copy, selection })).status).toBe(400);
    }
    expect(await getCounts()).toEqual([0, 0, 0]);
    const chosen = { ...req, requestId: 'sn-single', selection: { id: '4', copy: 2 } };
    const receipt = ok(await internal('issue', chosen));
    expect(receipt.copies).toBe(1);
    const detail = await app.db.getRepository(tables.recordDetail).find({ filter: { recordId: receipt.batchId } });
    expect(detail).toHaveLength(1);
    expect(detail[0].get('sourceId')).toBe('4');
    expect(detail[0].get('data')).toMatchObject({ code: 'SN-2', printPage: 2 });
    expect(ok(await internal('issue', chosen)).replayed).toBe(true);
    expect(await getCounts()).toEqual([0, 1, 0]);
    expect(ok(await internal('issue', { ...req, requestId: 'sn-all' })).copies).toBe(4);
    expect(await getCounts()).toEqual([1, 2, 1]);
    const q = vi.spyOn(RenderQueue.prototype, 'enqueue').mockResolvedValue({
      files: [Buffer.from('test')],
      pages: [{ width: 50, height: 50 }],
    });
    try {
      const one = ok(await api('submit', { ...serialRequest, selection: { id: 3, copy: 1 }, requestId: 'sn-api' }));
      expect(one.copies).toBe(1);
      expect(q.mock.calls[0][0].groups[0].data.map((row) => row.code)).toEqual(['SN-1']);
      expect(await getCounts()).toEqual([2, 2, 1]);
    } finally {
      q.mockRestore();
    }
    const table = app.db.getRepository('demoBoxes');
    try {
      await table.update({ filterByTk: 3, values: { orderId: 2 } });
      expect((await internal('issue', { ...chosen, requestId: 'sn-stale' })).status).toBe(409);
      expect(await getCounts()).toEqual([2, 2, 1]);
    } finally {
      await table.update({ filterByTk: 3, values: { orderId: 1 } });
    }
  });

  it('普通按钮从已保存的单工单配置展开多张，不接受未预览的选张', async () => {
    const input = { typeCode: 'BOX', collectionName: 'demoBoxes', printMode: 'auto', ids: [1] };
    const print = (action: string, values: any) =>
      root.resource('printer')[action]({
        pageUid: page.pageUid,
        blockUid: 'serialAction',
        values,
      });
    expect((await print('prepare', { ...input, ids: [1, 2] })).status).toBe(403);
    const preview = ok(await print('prepare', input));
    expect(preview.groups[0].ids).toEqual([3, 4]);
    expect(preview.serial.groups).toHaveLength(1);
    const chosen = { ...input, selection: { id: 4, copy: 1 } };
    expect((await print('issue', chosen)).status).toBe(400);
    const one = ok(await print('issue', { ...chosen, snapshot: preview.snapshot }));
    const detail = await app.db.getRepository(tables.recordDetail).find({ filter: { recordId: one.batchId } });
    expect(detail.map((r) => r.get('sourceId'))).toEqual(['4']);
  });

  it.runIf(process.env.PRINTER_TEST_CHROME === '1')(
    'OpenAPI 仅公开四个 HTTP 操作，示例及实际响应一致',
    async () => {
      await ensureSerialScene();
      const { check, done } = require('../../../tests/support/openapi.cjs').createCheck();

      const before = await count();
      const doc = { sceneCode: scene.code, data: { code: 'SAMPLE', pieces: 1 } };
      const post = async (a: string, body: any) => check('printerApi:' + a, body, await api(a, body));
      const { serial } = await post('match', serialRequest);
      expect(serial.groups[1].labels[1]).toMatchObject({ id: 4, copies: 2 });
      const one = await post('render', { ...serialRequest, selection: { id: 4, copy: 2 } });
      expect(one.files).toHaveLength(1);
      const { scene: cfg } = await post('match', doc);
      await post('render', { ...doc, revision: cfg.revision });
      for (const format of ['pdf', 'html']) {
        const requestId = 'openapi-doc-' + format;
        const receipt = await post('submit', { ...doc, output: { format }, requestId });
        expect(receipt.batchId).toBeTruthy();
        const status = await post('status', { requestId });
        expect(status.result.batchId).toBe(receipt.batchId);
      }
      expect(await count()).toBe(before);
      done();
    },
    60000,
  );
  it.runIf(process.env.PRINTER_TEST_UI === '1')(
    '浏览器校验工作台调试、切换模板、取消和响应式布局',
    async () => {
      await ensureSerialScene();
      const testBrowser = require('../../../tests/support/integration-browser.cjs');
      const before = await count();
      let issued: any;
      const serialJobs = [];
      const silentJobs = [];
      await testBrowser(async (path: string, values: any) => {
        const [resource, action] = path.split(':');
        const reply = resource === 'printer' ? await admin(action, values) : await internal(action, values, root);
        if (action === 'issue' && values.sceneCode === 'WEB_CHECK' && silentJobs.length) {
          // 重新准备的快照时间不同，同请求号只能取得冲突，不能产生第二张记录。
          expect(reply.status).toBe(409);
          throw new Error('HTTP 409');
        }
        const result = ok(reply);
        if (action === 'issue' && values.sceneCode === serialScene.code) serialJobs.push(result);
        else if (action === 'issue' && values.sceneCode === 'WEB_CHECK') {
          silentJobs.push(result, ok(await internal(action, values, root)));
        } else if (action === 'issue') {
          expect(issued).toBeUndefined();
          issued = result;
        }
        return result;
      });
      expect(serialJobs.map((j) => j.copies)).toEqual(process.env.PRINTER_TEST_HELPER ? [1, 4, 1, 4] : [1, 4]);
      if (process.env.PRINTER_TEST_HELPER) {
        expect(silentJobs.map((j) => j.replayed)).toEqual([false, true]);
        expect(silentJobs[0].batchId).toBe(silentJobs[1].batchId);
        expect(ok(await internal('match', { sceneCode: 'WEB_CHECK', recordIds: [1] })).scene).toMatchObject({
          printServer: true,
          preview: false,
        });
      }
      const sn = await app.db
        .getRepository(tables.recordDetail)
        .findOne({ filter: { recordId: serialJobs[0].batchId } });
      expect(sn.get('data')).toMatchObject({ code: 'SN-2', printPage: 2 });
      expect(issued).toMatchObject({ copies: 2, sceneCode: 'BOX_PRINT', replayed: false });
      expect(await count()).toBe(before + 1);
      const details = await app.db
        .getRepository(tables.recordDetail)
        .find({ filter: { recordId: issued.batchId }, sort: ['id'] });
      expect(details.map((r) => [r.get('code'), r.get('publishedVersion'), r.get('data').printPage])).toEqual([
        ['TWO', 3, 1],
        ['TWO', 3, 2],
      ]);
      const catalog = ok(await admin('integrations'));
      expect(catalog.apps).toBeUndefined();
      const created = catalog.scenes.find((c) => c.code === 'WEB_CHECK');
      expect(created).toMatchObject({
        enabled: true,
        printServer: !!process.env.PRINTER_TEST_HELPER,
        collectionName: 'demoBoxes',
        input: 'records',
        copies: 1,
      });
    },
    90000,
  );

  async function withHttp(test: (base: string) => Promise<void>) {
    const local = createServer(app.callback());
    try {
      await new Promise<void>((resolve, reject) => {
        local.once('error', reject);
        local.listen(0, '127.0.0.1', resolve);
      });
      const addr = local.address();
      if (!addr || typeof addr === 'string') throw new Error('回环服务不可用');
      await test('http://127.0.0.1:' + addr.port);
    } finally {
      local.closeAllConnections?.();
      await new Promise<void>((resolve) => local.close(() => resolve()));
    }
  }

  it.runIf(process.env.PRINTER_TEST_CHROME === '1')(
    '用真实 HTTP 请求读取随包示例，验证二进制、HTML、正式回执和重试',
    async () =>
      withHttp(async (base) => {
        const input = require('../../../docs/http/example.json');
        const byId = require('../../../docs/http/records.json');
        const html = require('../../../docs/http/html.json');
        const before = await count();
        const token = await testToken();
        const post = (action: string, body: object) =>
          fetch(base + '/printerApi:' + action, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + token,
              'X-Printer-API-Version': '1',
            },
            body: JSON.stringify(body),
          });
        const json = async (action: string, body: object) => {
          const response = await post(action, body);
          expect(response.status).toBe(200);
          return (await response.json()).data;
        };
        const found = await json('match', { sceneCode: input.sceneCode, data: input.data });
        expect(found.matches.map((m) => m.code)).toEqual(['ONE', 'TWO']);
        const png = await json('render', input);
        expect(png.pageCount).toBe(2);
        expect(png.files.map((f) => Buffer.from(f.base64, 'base64').readUInt32BE(16))).toEqual([400, 400]);
        const pdf = Buffer.from(await (await post('render', byId)).arrayBuffer());
        expect(pdf.toString('ascii', 0, 4)).toBe('%PDF');
        const preview = await json('render', html);
        expect(preview).toMatchObject({ format: 'html', pageCount: 2, encoding: 'base64', mimeType: 'text/html' });
        expect(preview.batchId).toBeUndefined();
        expect(preview.files).toHaveLength(1);
        expect(preview.files[0].name).toMatch(/\.html$/);
        const content = Buffer.from(preview.files[0].base64, 'base64').toString('utf8');
        expect(content).toContain('装箱标签');
        expect(content.match(/class="sheet"/g)).toHaveLength(2);
        expect(content).toContain('Content-Security-Policy');
        expect(content).not.toMatch(/<script|layout\.js|render\.invalid|privateNote/i);
        if (process.env.PRINTER_TEST_SAMPLES === '1') {
          const dest = resolve(__dirname, '../../../.cache/samples');
          mkdirSync(dest, { recursive: true });
          writeFileSync(resolve(dest, 'BOX-001.png'), Buffer.from(png.files[0].base64, 'base64'));
          writeFileSync(resolve(dest, 'ABC.pdf'), pdf);
          writeFileSync(resolve(dest, 'ABC.html'), content);
        }
        expect(await count()).toBe(before);
        const receipt = { ...html, requestId: 'http-html-demo' };
        const first = await json('submit', receipt);
        expect(first.batchId).toBeTruthy();
        expect(first.replayed).toBe(false);
        expect(await json('submit', receipt)).toMatchObject({
          replayed: true,
          batchId: first.batchId,
          jobId: first.jobId,
        });
        expect(await json('status', { requestId: receipt.requestId })).toMatchObject({
          jobId: first.jobId,
          status: 'completed',
          result: { copies: 2, batchId: first.batchId },
        });
        expect(await app.db.getRepository(tables.recordDetail).count({ filter: { recordId: first.batchId } })).toBe(2);
        expect(await count()).toBe(before + 1);
        const binary = await post('submit', {
          sceneCode: input.sceneCode,
          data: input.data,
          requestId: 'http-html-binary',
          output: { format: 'html', encoding: 'binary' },
        });
        expect(binary.status).toBe(200);
        expect(binary.headers.get('content-type')).toMatch(/^text\/html/);
        expect(binary.headers.get('content-disposition')).toContain('.html');
        expect(binary.headers.get('content-security-policy')).toContain('sandbox');
        expect((await binary.text()).match(/class="sheet"/g)).toHaveLength(2);
        const status = await json('status', { requestId: 'http-html-binary' });
        expect(binary.headers.get('x-printer-batch')).toBe(String(status.result.batchId));
        const denied = await post('render', { ...html, recordIds: ['2'] });
        expect(denied.status).toBe(403);
        expect(denied.headers.get('x-printer-error')).toBe('SDK.Forbidden');
      }),
    60000,
  );
});

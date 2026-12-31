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

import { mockServer } from '@nocobase/test';
import * as server from '@nocobase/server';
import * as actions from '@nocobase/actions';
import * as dbModule from '@nocobase/database';
import * as core from '@orchisky/core';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { join, resolve, dirname, basename } from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, cpSync, existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { integrationTables, tables, mcpTables } from '../tables';
import type { AfterPrintContext, PrinterHookAPI } from '../../../types/print-hooks';

const current = process.env.PRINTER_TEST_PACKAGE;
const previous = process.env.PRINTER_TEST_PREVIOUS;
const baseline = process.env.PRINTER_TEST_BASELINE;
const template = {
  schemaVersion: 1,
  pages: [
    {
      width: 50,
      height: 50,
      elements: [
        { id: 'box', type: 'text', value: { field: 'code' }, title: '箱号', x: 2, y: 3, width: 37, height: 7 },
      ],
    },
  ],
};

// 源码工作区没有编译后的宿主 peer 包。只在临时目录将四个外部依赖指向本次实际加载的宿主模块。
// 安装包按原样解开，打印插件的处理程序、表定义及渲染驱动均从该目录读取。
describe.runIf(!!current)('校验待交付的安装包', () => {
  const cache = resolve(__dirname, '../../../.cache');
  let dir: string;
  const peerKey = Symbol.for('orchisky-printer-installed-peers');
  function extract(file: string, part: string) {
    const dest = join(dir, part);
    mkdirSync(dest);
    if (file === 'dist') {
      const root = resolve(cache, '..');
      for (const entry of ['package.json', 'dist']) cpSync(join(root, entry), join(dest, entry), { recursive: true });
    } else {
      require('tar').x({ cwd: dest, file: resolve(file), sync: true, strict: true });
    }
    const pkg = require(join(dest, 'package.json'));
    expect(pkg.name).toBe('@orchisky/plugin-printer');
    expect(require(join(dest, 'dist/node_modules/playwright-core/package.json')).version).toBe(
      pkg.dependencies['playwright-core'],
    );
    return dest;
  }
  let pkg: string, old: string, latest: string;
  beforeAll(() => {
    mkdirSync(cache, { recursive: true });
    dir = mkdtempSync(join(cache, 'installed-'));
    const peers = {
      '@nocobase/actions': actions,
      '@nocobase/server': server,
      '@nocobase/database': dbModule,
      '@orchisky/core': core,
    };
    globalThis[peerKey] = peers;
    for (const name of Object.keys(peers)) {
      const item = join(dir, 'node_modules', name);
      mkdirSync(item, { recursive: true });
      writeFileSync(
        join(item, 'index.js'),
        "module.exports=globalThis[Symbol.for('orchisky-printer-installed-peers')][" + JSON.stringify(name) + '];',
      );
    }
    pkg = extract(current, 'current');
    if (previous) old = extract(previous, 'previous');
    if (baseline) latest = extract(baseline, 'baseline');
  }, 30000);
  afterAll(async () => {
    delete globalThis[peerKey];
    // 子进程退出的文件句柄回收在 Windows 上可能晚于 app.destroy()，异步重试以便事件循环继续。
    if (dir && dirname(dir) === cache && basename(dir).startsWith('installed-') && existsSync(dir))
      await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 160 });
  }, 30000);

  it.runIf(current !== 'dist')('安装包保留联调文档，HTTP 示例目录不夹带本地输出', () => {
    for (const file of [
      'README.md',
      'docs/operations.md',
      'docs/mcp.md',
      'skills/orchisky-printer-label/SKILL.md',
      'skills/orchisky-printer-label/agents/openai.yaml',
      'dist/server/mcp/preview.js',
      'dist/server/migrations/20261231000001-print-associations.js',
      'docs/openapi.json',
      'docs/template-v1.md',
      'docs/template-v1.schema.json',
      'docs/examples/DELIVERY_NOTE.json',
      'docs/examples/DELIVERY_LABEL.json',
      'docs/examples/MICRO_5X5.json',
      'docs/application-api.md',
      'types/print-hooks.d.ts',
      'docs/hooks/README.md',
      'docs/hooks/design.md',
      'docs/hooks/examples/packingHooks.ts',
      'docs/hooks/examples/packingPrintEvents.ts',
      'tools/template/preview.cjs',
    ]) {
      expect(existsSync(join(pkg, file)), file).toBe(true);
    }
    expect(existsSync(join(pkg, 'sdk'))).toBe(false);
    expect(existsSync(join(pkg, 'docs/hooks/adaptation.md'))).toBe(false);
    expect(readdirSync(join(pkg, 'docs/http')).sort()).toEqual(['example.json', 'html.json', 'records.json']);
  });

  it.runIf(current !== 'dist')('解压后直接运行离线工具，示例和正文可往返，旧输入明确失败', () => {
    const check = join(pkg, 'tools/template/check.cjs');
    expect(existsSync(join(pkg, 'docs/template-v1.d.ts'))).toBe(true);
    const run = (files: string[]) =>
      spawnSync(process.execPath, [check, ...files], { cwd: pkg, encoding: 'utf8', timeout: 15000 });
    const good = run([]);
    expect(good.status, good.stderr).toBe(0);
    const entries = JSON.parse(good.stdout);
    expect(entries).toHaveLength(6);
    expect(entries.every((item) => item.ok)).toBe(true);
    expect(entries.find((item) => item.file === 'DELIVERY_NOTE').templateFields).toContain('items.sku.code');
    const invalid = join(dir, 'non-template.json');
    writeFileSync(invalid, JSON.stringify({ panels: [] }));
    const bad = run([invalid]);
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.stdout)).toEqual([
      { file: invalid, ok: false, path: 'schemaVersion', reason: 'Template.Version' },
    ]);
  });
  for (const [name, enabled, source, expected] of [
    ['15 表', previous, () => old, Object.values(integrationTables).sort()],
    ['18 表', baseline, () => latest, []],
  ] as const)
    it.runIf(!!enabled).each([false, true])(
      '从' + name + '版同步，保留历史模板、版本和 MCP 设置（下划线 %s）',
      async (underscored) => {
        const template = { panels: [{ width: 50, height: 50 }] };
        const db = dbModule.mockDatabase({
          dialect: 'sqlite',
          storage: ':memory:',
          tablePrefix: 'isolated_',
          underscored,
        });
        try {
          const definitions = (root: string) => {
            const dir = join(root, 'dist/server/collections');
            return readdirSync(dir)
              .filter((f) => f.endsWith('.js'))
              .map((f) => require(join(dir, f)).default);
          };
          const earlier = definitions(source());
          expect(earlier.length).toBeGreaterThan(10);
          for (const def of earlier) db.collection(def);
          await db.sync();
          const entry = await db.getRepository(tables.template).create({
            values: { name: '已发布', code: 'RETAIN', typeCode: 'KEEP', publishedVersion: 3, template, enabled: true },
          });
          const archived = {
            templateId: entry.get('id'),
            publishedVersion: 3,
            template,
            note: '保留旧版',
            publishedBy: 'tester',
          };
          await db.getRepository(tables.templateVersion).create({ values: archived });
          await db
            .getRepository(mcpTables.settings)
            .create({ values: { name: 'global', enabled: true, identity: { target: 'demo.test' } } });
          const existingType = await db.getRepository(tables.templateType).create({
            values: { code: 'KEEP', name: '原类型', mode: 'DATABASE', sourceName: 'orders' },
          });
          const existingBatch = await db.getRepository(tables.record).create({
            values: { code: 'OLD', source: '按钮', collectionName: 'orders', count: 1, printedBy: '操作员' },
          });
          const existingLabel = await db.getRepository(tables.recordDetail).create({
            values: {
              recordId: existingBatch.get('id'),
              code: 'RETAIN',
              name: '已发布',
              category: 'LABEL',
              sourceId: '003',
              snapshotId: 1,
              data: { qty: 17 },
            },
          });
          const latest = definitions(pkg);
          const additions = latest.filter((d) => !db.getCollection(d.name));
          expect(additions.map((d) => d.name).sort()).toEqual(expected);
          expect(latest.map((d) => d.name)).toEqual(expect.arrayContaining(earlier.map((d) => d.name)));
          for (const def of latest) {
            if (!db.getCollection(def.name)) db.collection(def);
            else db.extendCollection(def);
          }
          await db.sync();
          await db.sync();
          // 新版的原生关联只复用既有键，不能额外生成关联列或数据库外键。
          const qi = db.sequelize.getQueryInterface();
          for (const name of Object.values(tables)) {
            const physical = db.getCollection(name).getTableNameWithSchema();
            const scalar = latest.find((def) => def.name === name).fields.filter((field) => !field.target);
            const columns = scalar.map((field) => db.getModel(name).rawAttributes[field.name].field);
            expect(Object.keys(await qi.describeTable(physical)).sort(), name).toEqual(columns.sort());
            expect(await qi.getForeignKeyReferencesForTable(physical), name).toHaveLength(0);
          }
          const linked = await db.getRepository(tables.template).findOne({
            filterByTk: entry.get('id'),
            appends: ['assocPrintType', 'assocVersions'],
          });
          expect(linked.toJSON()).toMatchObject({ assocPrintType: { code: 'KEEP' }, assocVersions: [archived] });
          const retained = async (name: string, row: any) =>
            (await db.getRepository(name).findOne({ filterByTk: row.get('id') })).toJSON();
          expect(await retained(tables.templateType, existingType)).toMatchObject({
            code: 'KEEP',
            beforeHook: null,
            afterHook: null,
          });
          expect(await retained(tables.record, existingBatch)).toMatchObject({ code: 'OLD', hookBinding: null });
          expect(await retained(tables.recordDetail, existingLabel)).toMatchObject({
            sourceId: '003',
            data: { qty: 17 },
            splitIndex: null,
            copyIndex: null,
          });
          for (const name of Object.values(integrationTables)) expect(await db.getRepository(name).count()).toBe(0);
          expect(
            (await db.getRepository(tables.template).findOne({ filterByTk: entry.get('id') })).toJSON(),
          ).toMatchObject({ code: 'RETAIN', publishedVersion: 3, enabled: true, template });
          expect(
            (await db.getRepository(tables.templateVersion).findOne({ filter: { publishedVersion: 3 } })).toJSON(),
          ).toMatchObject(archived);
          expect((await db.getRepository(mcpTables.settings).findOne({ filterByTk: 'global' })).toJSON()).toMatchObject(
            {
              enabled: true,
              identity: { target: 'demo.test' },
            },
          );
        } finally {
          await db.close();
        }
      },
    );

  it('从已解压的 server 入口安装，使用包内驱动完成外部应用试渲染和 MCP 预览', async () => {
    const app = mockServer({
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
        [
          join(pkg, 'dist/server/index.js'),
          { name: '@orchisky/plugin-printer', packageName: join(pkg, 'dist/server/index.js') },
        ],
      ],
    });
    if (app.db.sequelize.getDialect() !== 'sqlite' || app.db.options.storage !== ':memory:')
      throw new Error('测试只允许使用内存 SQLite');
    try {
      await app.runCommandThrowError('install');
      await app.runCommandThrowError('start');
      expect(app.pm.get('@orchisky/plugin-printer').constructor).toBe(require(pkg).default);
      const relations = await app.db.getRepository('fields').find({
        filter: { collectionName: Object.values(tables), type: ['belongsTo', 'hasMany', 'hasOne'] },
      });
      expect(relations).toHaveLength(18);
      expect(relations.every((row) => !!row.get('reverseKey'))).toBe(true);
      const root = await app.agent().login(await app.db.getRepository('users').create({ values: { roles: ['root'] } }));
      const props = { pageUid: 'prPage', blockUid: 'prBlock' };
      await app.db.getRepository('desktopRoutes').create({
        values: {
          type: 'page',
          schemaUid: props.pageUid,
          children: [{ type: 'tabs', schemaUid: 'prTab', hidden: true }],
        },
      });
      await app.db.getRepository<any>('uiSchemas').insert({
        'x-uid': props.pageUid,
        'x-component': 'Page',
        properties: {
          tab: {
            'x-uid': 'prTab',
            'x-component': 'Grid',
            'x-async': true,
            properties: { block: { 'x-uid': props.blockUid, 'x-component': 'PrinterBlock' } },
          },
        },
      });
      const printer = app.pm.get('@orchisky/plugin-printer') as unknown as PrinterHookAPI;
      const events: AfterPrintContext['details'][] = [];
      printer.registerBeforeHook({
        code: 'installed.split',
        name: '拆分',
        inputs: ['data'],
        inputFields: ['code'],
        handler: ({ records }) =>
          records.flatMap(({ sourceId, data }) =>
            [1, 2].map((i) => ({ sourceId, data: { code: data.code + '-' + i } })),
          ),
      });
      printer.registerAfterHook({
        code: 'installed.record',
        name: '登记',
        inputs: ['data'],
        handler: ({ details }) => {
          events.push(details);
        },
      });
      await app.db.getRepository(tables.templateType).create({
        values: {
          name: '装箱',
          code: 'BOX',
          sourceName: 'boxes',
          mode: 'DATABASE',
          beforeHook: 'installed.split',
          afterHook: 'installed.record',
        },
      });
      await app.db.getRepository(tables.template).create({
        values: {
          code: 'TEST',
          name: '测试',
          enabled: true,
          template,
          publishedVersion: 1,
          typeCode: 'BOX',
          templateFields: ['code'],
          requiredFields: ['code'],
        },
      });
      const save = async (kind: string, item: any) => {
        const res = await root.resource('printer').saveIntegration({ ...props, values: { kind, item } });
        expect(res.status, JSON.stringify(res.body?.errors)).toBe(200);
        return res.body.data;
      };
      await save('scene', {
        code: 'PACKAGE',
        name: '测试',
        typeCode: 'BOX',
        enabled: true,
        input: 'data',
        dataFields: ['code'],
        formats: ['png', 'html'],
      });
      const res = await root.post('/printerApi:render').send({ sceneCode: 'PACKAGE', data: { code: 'SAMPLE' } });
      expect(res.status, JSON.stringify(res.body?.errors)).toBe(200);
      expect(Buffer.from(res.body.data.files[0].base64, 'base64').readUInt32BE(16)).toBe(591);
      expect(events).toEqual([]);
      // 验证压缩包中的传输层、插件渲染队列和独立 Chromium 进程能协同返回 MCP 图像块。
      const origin = 'http://localhost:13000';
      const prefix = (app.resourceManager.options.prefix || '').replace(/\/+$/, '') + '/printer:';
      const manage = async (action: string, values: object) => {
        const response = await root
          .post(prefix + action)
          .set('Origin', origin)
          .query(props)
          .send(values);
        expect(response.status).toBe(200);
        return response.body.data;
      };
      await manage('mcpSaveIdentity', {
        customerName: '示例甲厂',
        customerCode: 'demoa',
        environmentName: '测试环境',
        environmentCode: 'test',
        production: false,
      });
      await manage('mcpToggle', { enabled: true });
      const { token } = await manage('mcpCreateKey', { name: '包内试排', pageUrl: origin + '/admin/prPage' });
      const target = 'orchisky_printer_demoa_test';
      const content = await app
        .agent()
        .post(prefix + 'mcp?printerTarget=' + target)
        .set('Authorization', 'Bearer ' + token)
        .send({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'preview_label_draft',
            arguments: {
              target,
              name: '安装测试',
              widthMm: 50,
              heightMm: 30,
              elements: [{ kind: 'text', text: 'ABC123XYZ', fontSizePt: 12, xMm: 1, yMm: 1, widthMm: 6, heightMm: 3 }],
            },
          },
        });
      const trial = content.body.result;
      expect(trial.structuredContent).toMatchObject({ target, saved: false });
      expect(trial.structuredContent.issues).toContainEqual(expect.objectContaining({ element: 1, kind: 'wrap' }));
      expect(trial.content[1].mimeType).toBe('image/png');
      expect(Buffer.from(trial.content[1].data, 'base64').readUInt32BE(16)).toBe(trial.structuredContent.widthPx);
      expect(await app.db.getRepository(mcpTables.drafts).count()).toBe(0);
      if (process.env.PRINTER_TEST_UI === '1') {
        const verify = require('../../../tests/support/installed-browser.cjs');
        const result = await verify(pkg, async (action: string, params: any) => {
          const response = await root.resource('printer')[action](params);
          expect(response.status, JSON.stringify(response.body?.errors)).toBe(200);
          return response.body;
        });
        expect(result.calls).toEqual(expect.arrayContaining(['list', 'create', 'get']));
        expect(result.chunks).toBeGreaterThan(4);
        const record = await app.db
          .getRepository(tables.template)
          .findOne({ filter: { name: '100 × 70 mm 交货标签' } });
        expect(record.get('template')).toMatchObject({ schemaVersion: 1 });
        expect(record.get('publishedVersion')).toBe(0);
      }
      expect(await app.db.getRepository(tables.record).count()).toBe(0);
      const submission = await root.post('/printerApi:submit').send({
        sceneCode: 'PACKAGE',
        requestId: 'package-test-html',
        data: { code: 'HTML-001' },
        output: { format: 'html' },
      });
      expect(submission.status, JSON.stringify(submission.body?.errors)).toBe(200);
      const { batchId, files, mimeType } = submission.body.data;
      expect(mimeType).toBe('text/html');
      const html = Buffer.from(files[0].base64, 'base64').toString('utf8');
      expect(html).toContain('HTML-001-1');
      expect(html).toContain('HTML-001-2');
      expect(submission.body.data.copies).toBe(2);
      expect(events).toMatchObject([
        [
          { sourceId: 'input-1', splitIndex: 1, copyIndex: 1, data: { code: 'HTML-001-1' } },
          { sourceId: 'input-1', splitIndex: 2, copyIndex: 1, data: { code: 'HTML-001-2' } },
        ],
      ]);
      expect(new Set(events[0].map((d) => d.detailId)).size).toBe(2);
      expect(String(batchId)).toBe(submission.headers['x-printer-batch']);
      expect(await app.db.getRepository(tables.record).count({ filter: { id: batchId } })).toBe(1);
    } finally {
      await app.destroy();
    }
  }, 90000);
});

import { createHash } from 'node:crypto';
import type { Context } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import { integrationCode, type Scene } from '../../../common/integration';
import { isV1 } from '../../../common/template-protocol';
import { exportDpis, outputFormats } from '../../../common/render';
import { integrationTables as db, tables } from '../../tables';
import { readSerialConfig } from '../serial';
import { businessTable, checkPath } from '../data';
import { manager } from '../root';
import { fieldMapping, lookup } from '../settings';
import { body, duplicate, fail, invalidSource, options, pathName, positiveInt, readName } from '../validation';

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const jobFields = [
  'jobId',
  'requestId',
  'sceneCode',
  'status',
  'action',
  'result',
  'errorStatus',
  'attempts',
  'createdAt',
  'updatedAt',
];

export function codeOf(ctx: Context, value: unknown) {
  const code = readName(ctx, value);
  if (!integrationCode.test(code)) fail(ctx, 400, 'SDK.Code');
  return code;
}

function list(ctx: Context, value: unknown) {
  if (!Array.isArray(value) || value.length > 200) fail(ctx);
  return [...new Set(value.map((v) => readName(ctx, v)))];
}

function flag(ctx: Context, value: unknown): boolean {
  if (typeof value !== 'boolean') fail(ctx);
  return value;
}

async function readScene(ctx: Context, input: any, code: string, revision: number): Promise<Scene> {
  const typeCode = readName(ctx, input.typeCode);
  const enabled = flag(ctx, input.enabled ?? true);
  const type = await lookup(ctx, tables.templateType, { code: typeCode }, true);
  if (type.code !== typeCode) invalidSource(ctx);
  const inputMode = input.input ?? 'records';
  const printMode = input.printMode ?? 'auto';
  const scope = input.scope ?? 'sheet';
  const dpi = input.dpi ?? 300;
  if (
    !['records', 'data', 'both'].includes(inputMode) ||
    !['auto', 'fixed', 'manual'].includes(printMode) ||
    !['sheet', 'label'].includes(scope) ||
    !exportDpis.includes(dpi)
  )
    fail(ctx);
  const templateCodes = list(ctx, input.templateCodes ?? []);
  if (printMode === 'fixed' && templateCodes.length !== 1) fail(ctx, 400, 'SDK.Fixed');
  if (templateCodes.length) {
    const rows = await ctx.db.getRepository(tables.template).find({
      ...options(ctx),
      filter: {
        typeCode,
        code: { $in: templateCodes },
        archived: false,
        ...(enabled ? { enabled: true, publishedVersion: { $gt: 0 } } : {}),
      },
      fields: ['code', 'category', 'template'],
    });
    if (enabled && rows.some((row) => !isV1(row.get('template')))) fail(ctx, 400, 'Template.Version');
    if (
      templateCodes.some((t) => !rows.some((row) => row.get('code') === t)) ||
      ((scope === 'label' || input.serial) && rows.some((row) => row.get('category') !== 'LABEL'))
    )
      invalidSource(ctx);
  }
  const copies = positiveInt(ctx, input.copies ?? 1);
  const copiesField = input.copiesField ? pathName(ctx, input.copiesField) : '';
  if (copies > 1000 || (copiesField && copies !== 1)) fail(ctx, 400, 'SDK.Copies');
  const dataFields = inputMode === 'records' ? [] : list(ctx, input.dataFields ?? []).map((f) => pathName(ctx, f));
  if (
    inputMode !== 'records' &&
    (!dataFields.length ||
      dataFields.some((v) => v.includes('.') || v.startsWith('system') || ['printPage', 'printUserName'].includes(v)) ||
      (copiesField && !dataFields.includes(copiesField.split('.')[0])))
  )
    fail(ctx, 400, 'SDK.DataFields');
  const previewFields = list(ctx, input.previewFields ?? []).map((f) => pathName(ctx, f));
  let collectionName = '';
  if (inputMode !== 'data') {
    collectionName = type.mode === 'DATABASE' ? type.sourceName : readName(ctx, input.collectionName);
    if (input.collectionName && input.collectionName !== collectionName) invalidSource(ctx);
    if (businessTable(ctx, collectionName).model.primaryKeyAttribute !== 'id') fail(ctx, 400, 'SDK.PrimaryKey');
    if (type.mode === 'MODEL' && !(await fieldMapping(ctx, typeCode, collectionName)).length) invalidSource(ctx);
    for (const field of [...previewFields, copiesField].filter(Boolean)) checkPath(ctx, collectionName, field);
  }
  const formats = list(ctx, input.formats ?? outputFormats) as Scene['formats'];
  if (formats.some((f) => !outputFormats.includes(f))) fail(ctx, 400, 'SDK.Formats');
  if (input.serial && inputMode !== 'records') fail(ctx, 400, 'Serial.RecordsOnly');
  const serial = input.serial ? readSerialConfig(ctx, collectionName, input.serial) : undefined;
  return {
    name: readName(ctx, input.name),
    code,
    typeCode,
    revision,
    enabled,
    ...(serial && { serial }),
    printMode,
    templateCodes,
    collectionName,
    input: inputMode,
    dataFields,
    copies,
    copiesField,
    printServer: flag(ctx, input.printServer ?? false),
    preview: flag(ctx, input.preview ?? true),
    previewFields,
    count: inputMode !== 'data' && flag(ctx, input.count ?? true),
    formats,
    dpi,
    scope,
  };
}

// 已保存场景不再按原调用渠道或允许角色过滤。只在下次保存时清除旧配置，无需改表。
function sceneConfig(value: Scene & { channels?: unknown; roles?: unknown }): Scene {
  const { channels, roles, ...scene } = value;
  return scene;
}

const integrations = withTransaction(async (ctx, next) => {
  await manager(ctx);
  body(ctx);
  const rows = await ctx.db.getRepository(db.scenes).find({ ...options(ctx), fields: ['config'], sort: ['code'] });
  ctx.body = { scenes: rows.map((r) => sceneConfig(r.get('config'))) };
  await next();
});

const integrationJobs = withTransaction(async (ctx, next) => {
  await manager(ctx);
  const { page = 1, pageSize = 20, search = '' } = body(ctx);
  const size = positiveInt(ctx, pageSize);
  const offset = (positiveInt(ctx, page) - 1) * size;
  if (size > 100 || !Number.isSafeInteger(offset) || typeof search !== 'string' || search.length > 120) fail(ctx);
  const filter = search.trim()
    ? { $or: ['sceneCode', 'owner', 'jobId', 'requestId'].map((k) => ({ [k]: { $includes: search.trim() } })) }
    : {};
  const [rows, count] = await ctx.db.getRepository(db.jobs).findAndCount({
    ...options(ctx),
    filter,
    fields: [...jobFields, 'channel', 'owner', 'revision'],
    limit: size,
    offset,
    sort: ['-createdAt', '-jobId'],
  });
  ctx.body = { items: rows, total: count, page: Number(page), pageSize: size };
  await next();
});

const saveIntegration = withTransaction(async (ctx, next) => {
  await manager(ctx);
  const { kind, item, operation = 'save' } = body(ctx);
  if (kind !== 'scene' || !item || !['save', 'disable'].includes(operation)) fail(ctx);
  const code = codeOf(ctx, item.code);
  const repo = ctx.db.getRepository(db.scenes);
  const old = await repo.findOne({ ...options(ctx), filterByTk: code, lock: true });
  const expected = item.revision ?? 0;
  if (old && !expected) duplicate(ctx);
  if ((old?.get('revision') ?? 0) !== expected || (old && old.get('code') !== code) || (!old && operation !== 'save'))
    fail(ctx, 409, 'SDK.Revision');
  const revision = Number(expected) + 1;
  const config =
    operation === 'save'
      ? await readScene(ctx, item, code, revision)
      : { ...sceneConfig(old.get('config')), enabled: false, revision };
  const changes = { revision, typeCode: config.typeCode, config };
  if (old) await repo.update({ ...options(ctx), filterByTk: code, values: changes });
  else await repo.create({ ...options(ctx), values: { code, ...changes } });
  ctx.body = { item: config };
  await next();
});

export const integrationAdminActions = { integrations, saveIntegration, integrationJobs };

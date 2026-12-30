import type { Context } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import { tables, integrationTables } from '../tables';
import { printHooks } from '../hooks/registry';
import { businessTable, checkPath } from './data';
import { body, duplicate, fail, inUse, invalidSource, options, pathName, positiveInt, readName } from './validation';

const resources = { type: tables.templateType, model: tables.model, mapping: tables.mapping };
function configTable(ctx: Context, kind: string) {
  if (!Object.prototype.hasOwnProperty.call(resources, kind)) fail(ctx);
  return resources[kind] as string;
}

export async function lookup(
  ctx: Context,
  table: string,
  filter: Record<string, any>,
  lock: boolean | typeof ctx.transaction.LOCK.SHARE = false,
) {
  const row = await ctx.db.getRepository(table).findOne({ ...options(ctx), filter, lock });
  if (!row) invalidSource(ctx);
  return row.toJSON();
}

export async function fieldMapping(ctx: Context, typeCode: string, collectionName: string) {
  const mapping = await lookup(ctx, tables.mapping, { typeCode, collectionName });
  const rows = await ctx.db
    .getRepository(tables.mappingDetail)
    .find({ ...options(ctx), filter: { mappingId: mapping.id }, sort: ['id'] });
  return rows.map((row) => ({ modelField: row.get('modelField'), collectionField: row.get('collectionField') }));
}

const settings = withTransaction(async (ctx, next) => {
  const list = async (table: string, fields?: string[]) => {
    const rows = await ctx.db.getRepository(table).find({ ...options(ctx), fields, sort: ['id'] });
    return rows.map((row) => row.toJSON());
  };
  const types = await list(tables.templateType);
  const models = await list(tables.model);
  const fields = await list(tables.modelField);
  const mappings = await list(tables.mapping);
  const details = await list(tables.mappingDetail);
  for (const model of models)
    model.fields = fields
      .filter((f) => String(f.modelId) === String(model.id))
      .map(({ path, title, type }) => ({ path, title, type }));
  for (const mapping of mappings)
    mapping.details = details
      .filter((d) => String(d.mappingId) === String(mapping.id))
      .map(({ modelField, collectionField }) => ({ modelField, collectionField }));
  const templates = await list(tables.template, [
    'id',
    'code',
    'name',
    'typeCode',
    'enabled',
    'archived',
    'publishedVersion',
    'category',
  ]);
  const admin = ctx.state.currentRoles?.includes('root') === true;
  ctx.body = {
    types,
    models,
    mappings,
    templates,
    hooks: printHooks(ctx).catalog(),
    canManageMcp: admin,
    canManageIntegrations: admin,
  };
  await next();
});

async function protectReferences(ctx: Context, kind: string, code: string) {
  const references: [string, Record<string, string>][] =
    kind === 'type'
      ? [
          [tables.template, { typeCode: code }],
          [tables.mapping, { typeCode: code }],
          [integrationTables.scenes, { typeCode: code }],
        ]
      : kind === 'model'
        ? [[tables.templateType, { mode: 'MODEL', sourceName: code }]]
        : [];
  for (const [resource, filter] of references) {
    if (await ctx.db.getRepository(resource).count({ ...options(ctx), filter })) inUse(ctx);
  }
}

function readDetails(ctx: Context, items: any[], mapping: boolean) {
  if (!Array.isArray(items) || !items.length) fail(ctx);
  const keys = new Set<string>();
  return items.map((value) => {
    const key = pathName(ctx, mapping ? value?.modelField : value?.path);
    if (keys.has(key)) duplicate(ctx);
    keys.add(key);
    return mapping
      ? { modelField: key, collectionField: pathName(ctx, value.collectionField) }
      : { path: key, title: readName(ctx, value.title), type: readName(ctx, value.type) };
  });
}

async function validateModelEdit(ctx: Context, modelCode: string, fields: any[]) {
  const types = await ctx.db
    .getRepository(tables.templateType)
    .find({ ...options(ctx), filter: { mode: 'MODEL', sourceName: modelCode } });
  if (!types.length) return;
  const mappings = await ctx.db
    .getRepository(tables.mapping)
    .find({ ...options(ctx), filter: { typeCode: { $in: types.map((t) => t.get('code')) } } });
  if (!mappings.length) return;
  const used = await ctx.db
    .getRepository(tables.mappingDetail)
    .find({ ...options(ctx), filter: { mappingId: { $in: mappings.map((m) => m.get('id')) } } });
  const paths = new Set(fields.map((f) => f.path));
  if (used.some((d) => !paths.has(d.get('modelField')))) inUse(ctx);
}

const saveSetting = withTransaction(async (ctx, next) => {
  const { kind, item } = body(ctx);
  const table = configTable(ctx, kind);
  const repo = ctx.db.getRepository(table);
  const id = item?.id == null ? null : positiveInt(ctx, item.id);
  const code = readName(ctx, item?.code);
  const name = readName(ctx, item?.name);
  const old = id ? await lookup(ctx, table, { id }, true) : null;
  if (old && old.code !== code) fail(ctx);
  const exclude = id ? { id: { $ne: id } } : {};
  if (await repo.count({ ...options(ctx), filter: { code, ...exclude } })) duplicate(ctx);
  const values: Record<string, any> = { name, code };
  let children: any[];
  if (kind === 'type') {
    const { mode } = item;
    const sourceName = readName(ctx, item.sourceName);
    if (mode === 'MODEL') await lookup(ctx, tables.model, { code: sourceName }, true);
    else if (mode === 'DATABASE') businessTable(ctx, sourceName);
    else fail(ctx);
    if (old && (old.mode !== mode || old.sourceName !== sourceName)) await protectReferences(ctx, kind, code);
    // 部分更新保留已有绑定。主动清空时客户端传 null。
    const binding = (key: 'beforeHook' | 'afterHook') => {
      const value = item[key] === undefined ? old?.[key] : item[key];
      return value == null || value === '' ? null : readName(ctx, value);
    };
    const hooks = { mode, sourceName, beforeHook: binding('beforeHook'), afterHook: binding('afterHook') };
    const { before, after } = printHooks(ctx).resolve(ctx, hooks);
    if (before && after && !before.inputs.some((input) => after.inputs.includes(input))) {
      fail(ctx, 400, 'Hook.NoCommonInput');
    }
    Object.assign(values, hooks);
  } else if (kind === 'model') {
    children = readDetails(ctx, item.fields, false);
    if (old) await validateModelEdit(ctx, code, children);
  } else {
    const typeCode = readName(ctx, item.typeCode);
    const collectionName = readName(ctx, item.collectionName);
    if (old && (old.typeCode !== typeCode || old.collectionName !== collectionName))
      await guardMapping(ctx, old.typeCode, old.collectionName);
    businessTable(ctx, collectionName);
    const type = await lookup(ctx, tables.templateType, { code: typeCode }, true);
    if (type.mode !== 'MODEL') invalidSource(ctx);
    if (await repo.count({ ...options(ctx), filter: { typeCode, collectionName, ...exclude } })) duplicate(ctx);
    const model = await lookup(ctx, tables.model, { code: type.sourceName }, true);
    const fields = await ctx.db
      .getRepository(tables.modelField)
      .find({ ...options(ctx), filter: { modelId: model.id } });
    const valid = new Set(fields.map((f) => f.get('path')));
    children = readDetails(ctx, item.details, true);
    for (const detail of children) {
      if (!valid.has(detail.modelField)) invalidSource(ctx);
      checkPath(ctx, collectionName, detail.collectionField);
    }
    Object.assign(values, { typeCode, collectionName });
  }
  let savedId = id;
  if (id) await repo.update({ ...options(ctx), filterByTk: id, values });
  else savedId = (await repo.create({ ...options(ctx), values })).get('id');
  if (children) {
    const isModel = kind === 'model';
    const details = ctx.db.getRepository(isModel ? tables.modelField : tables.mappingDetail);
    const filter = isModel ? { modelId: savedId } : { mappingId: savedId };
    if (id) await details.destroy({ ...options(ctx), filter });
    await details.create({ ...options(ctx), values: children.map((child) => ({ ...filter, ...child })) });
    values[isModel ? 'fields' : 'details'] = children;
  }
  ctx.body = { id: savedId, ...values };
  await next();
});

async function guardMapping(ctx: Context, typeCode: string, collectionName: string) {
  const rows = await ctx.db
    .getRepository(integrationTables.scenes)
    .find({ ...options(ctx), filter: { typeCode }, fields: ['config'] });
  if (rows.some((r) => r.get('config').enabled && r.get('config').collectionName === collectionName)) inUse(ctx);
}

const deleteSetting = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const id = positiveInt(ctx, input.id);
  const table = configTable(ctx, input.kind);
  const previous = await lookup(ctx, table, { id }, true);
  await protectReferences(ctx, input.kind, previous.code);
  if (input.kind === 'mapping') await guardMapping(ctx, previous.typeCode, previous.collectionName);
  if (input.kind === 'model')
    await ctx.db.getRepository(tables.modelField).destroy({ ...options(ctx), filter: { modelId: id } });
  if (input.kind === 'mapping')
    await ctx.db.getRepository(tables.mappingDetail).destroy({ ...options(ctx), filter: { mappingId: id } });
  await ctx.db.getRepository(table).destroy({ ...options(ctx), filterByTk: id });
  ctx.body = { id };
  await next();
});

export const settingActions = { settings, saveSetting, deleteSetting };

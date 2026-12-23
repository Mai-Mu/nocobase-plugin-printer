import { randomBytes } from 'node:crypto';
import { Context, DEFAULT_PAGE, DEFAULT_PER_PAGE, Next } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import { extractFields } from '../../common/resolve';
import { legacyFields } from '../dependencies';
import { mcpTables, tables } from '../tables';
import { lookup } from './settings';
import {
  body,
  duplicate,
  fail,
  options,
  positiveInt,
  readLayout,
  readName,
  readPanels,
  stringList,
} from './validation';

const templates = tables.template;
const layouts = tables.layout;

// 兼容旧版无类型模板。字段清单只由后端提取，不信任前端提交的派生结果。
async function metadata(ctx: Context, template: unknown, input: any, previous: any = {}) {
  const value = { ...previous, ...input };
  const typeCode = value.typeCode == null || value.typeCode === '' ? null : readName(ctx, value.typeCode);
  if (typeCode) await lookup(ctx, tables.templateType, { code: typeCode }, true);
  const enabled = value.enabled ?? true;
  const category = value.category ?? 'LABEL';
  const priority = value.priority ?? 0;
  const rules = value.rules ?? null;
  if (
    typeof enabled !== 'boolean' ||
    !Number.isFinite(priority) ||
    !['DOCUMENT', 'LABEL'].includes(category) ||
    (rules !== null && (typeof rules !== 'object' || Array.isArray(rules)))
  )
    fail(ctx);
  const extraFields = stringList(ctx, value.extraFields ?? []);
  try {
    return { typeCode, enabled, category, priority, rules, extraFields, ...extractFields(template, extraFields) };
  } catch {
    fail(ctx, 400, 'Invalid print template');
  }
}

function normalized(row: any) {
  const item = row.toJSON();
  if (!item.templateFields || !item.requiredFields)
    Object.assign(
      item,
      legacyFields(item.template, item.extraFields ?? []) ?? { templateFields: [], requiredFields: [] },
    );
  item.extraFields ??= [];
  return item;
}

async function list(ctx: Context, next: Next) {
  const params = ctx.action.params;
  const page = positiveInt(ctx, params.page ?? DEFAULT_PAGE);
  const pageSize = positiveInt(ctx, params.pageSize ?? DEFAULT_PER_PAGE);
  const search = params.search ?? '';
  if (pageSize > 200 || !Number.isSafeInteger(page * pageSize) || typeof search !== 'string' || search.length > 120) {
    fail(ctx);
  }
  const like = { $includes: search.trim() };
  const filter: Record<string, any> = search.trim() ? { $or: [{ name: like }, { code: like }] } : {};
  if (params.typeCode) filter.typeCode = readName(ctx, params.typeCode);
  if (params.category) filter.category = readName(ctx, params.category);
  if (params.enabled != null && params.enabled !== '') filter.enabled = String(params.enabled) === 'true';
  const [rows, count] = await ctx.db.getRepository(templates).findAndCount({
    ...options(ctx),
    filter,
    sort: ['-updatedAt', '-id'],
    offset: (page - 1) * pageSize,
    limit: pageSize,
  });
  // 仅计算当前页的摘要，模板正文和自定义函数只通过详情接口返回。
  const summaries = rows.map((row) => {
    const { template, ...summary } = normalized(row);
    const panels = readPanels(ctx, template);
    return {
      ...summary,
      width: Number(panels[0].width),
      height: Number(panels[0].height),
      panelCount: panels.length,
      elementCount: panels.reduce((sum, panel) => sum + panel.printElements.length, 0),
    };
  });
  ctx.body = { rows: summaries, count, page, pageSize, totalPage: Math.ceil(count / pageSize) };
  await next();
}

async function loadTemplate(ctx: Context, filter: { id: number } | { code: string }, lock = false) {
  const row = await ctx.db.getRepository(templates).findOne({ ...options(ctx), filter, lock });
  if (!row) fail(ctx, 404, 'Print template not found');
  return row;
}

async function details(ctx: Context, row) {
  const item = await ctx.db.getRepository(layouts).findOne({
    ...options(ctx),
    filter: { templateId: row.get('id') },
  });
  return { ...normalized(row), layout: item?.get('layout') ?? null };
}

const get = withTransaction(async (ctx, next) => {
  const { id, code } = ctx.action.params;
  if (id == null && (typeof code !== 'string' || !code.trim())) fail(ctx);
  const row = await loadTemplate(ctx, id == null ? { code } : { id: positiveInt(ctx, id) });
  ctx.body = await details(ctx, row);
  await next();
});

async function insert(
  ctx: Context,
  input: Record<string, unknown>,
  name: string,
  template: unknown,
  layout?: unknown,
  source?: any,
) {
  const code = input.code ? readName(ctx, input.code) : 'TPL-' + randomBytes(8).toString('hex').toUpperCase();
  const meta = await metadata(ctx, template, input, source);
  if (await ctx.db.getRepository(templates).count({ ...options(ctx), filter: { code } })) duplicate(ctx);
  const row = await ctx.db.getRepository(templates).create({
    ...options(ctx),
    values: { code, name, template, version: 1, ...meta },
  });
  if (layout) {
    await ctx.db.getRepository(layouts).create({
      ...options(ctx),
      values: { templateId: row.get('id'), layout },
    });
  }
  return { ...row.toJSON(), layout: layout ?? null };
}

export function insertLabelDraft(ctx: Context, name: string, template: unknown) {
  readPanels(ctx, template);
  return insert(ctx, { category: 'LABEL', enabled: false, typeCode: null }, name, template);
}

const create = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const { name, template, layout } = input;
  readPanels(ctx, template);
  const config = layout == null ? null : readLayout(ctx, layout, template);
  ctx.body = await insert(ctx, input, readName(ctx, name), template, config);
  await next();
});

const copy = withTransaction(async (ctx, next) => {
  const values = body(ctx);
  const row = await loadTemplate(ctx, { id: positiveInt(ctx, values.id) }, true);
  const source = await details(ctx, row);
  const name = readName(ctx, values.name ?? source.name.slice(0, 113) + ' (' + ctx.t('Copy') + ')');
  ctx.body = await insert(ctx, values, name, source.template, source.layout, source);
  await next();
});

// 模板和拼版共用版本。始终先锁模板行再读写拼版，防止不同节点同时覆盖或删除。
async function checkVersion(ctx: Context, values) {
  const id = positiveInt(ctx, values.id);
  if (['update', 'destroy'].includes(ctx.action.actionName) && positiveInt(ctx, ctx.action.params.filterByTk) !== id) {
    fail(ctx);
  }
  const version = positiveInt(ctx, values.version);
  const row = await loadTemplate(ctx, { id }, true);
  if (row.get('version') !== version) fail(ctx, 409, 'Print template changed, please reload');
  return { id, version, row };
}

async function storeLayout(ctx: Context, id: number, layout: ReturnType<typeof readLayout>) {
  await ctx.db.getRepository(layouts).updateOrCreate({
    ...options(ctx),
    filterKeys: ['templateId'],
    values: { templateId: id, layout },
  });
}

const update = withTransaction(async (ctx, next) => {
  const values = body(ctx);
  const { id, version, row } = await checkVersion(ctx, values);
  const name = readName(ctx, values.name ?? row.get('name'));
  const template = values.template === undefined ? row.get('template') : values.template;
  readPanels(ctx, template);
  if (values.code !== undefined && values.code !== row.get('code')) fail(ctx);
  const meta = await metadata(ctx, template, values, row.toJSON());
  // 编辑了画板尺寸后，可以将新尺寸与对应拼版在同一事务内提交。
  if (values.layout !== undefined) await storeLayout(ctx, id, readLayout(ctx, values.layout, template));
  await ctx.db.getRepository(templates).update({
    ...options(ctx),
    filterByTk: id,
    values: { name, template, ...meta, version: version + 1 },
  });
  ctx.body = await details(ctx, await loadTemplate(ctx, { id }));
  await next();
});

const saveLayout = withTransaction(async (ctx, next) => {
  const values = body(ctx);
  const { id, version, row } = await checkVersion(ctx, values);
  const layout = readLayout(ctx, values.layout, row.get('template'));
  await storeLayout(ctx, id, layout);
  await ctx.db.getRepository(templates).update({
    ...options(ctx),
    filterByTk: id,
    values: { version: version + 1 },
  });
  ctx.body = await details(ctx, await loadTemplate(ctx, { id }));
  await next();
});

const destroy = withTransaction(async (ctx, next) => {
  const { id } = await checkVersion(ctx, body(ctx));
  await ctx.db.getRepository(layouts).destroy({ ...options(ctx), filter: { templateId: id } });
  await ctx.db.getRepository(mcpTables.drafts).destroy({ ...options(ctx), filter: { templateId: id } });
  await ctx.db.getRepository(templates).destroy({ ...options(ctx), filterByTk: id });
  ctx.body = { id };
  await next();
});

export const printerActions = { list, get, create, update, copy, destroy, saveLayout };

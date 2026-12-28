import { Context, DEFAULT_PAGE, DEFAULT_PER_PAGE } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import { sameDesign } from '../../common/versioning';
import { legacyFields } from '../dependencies';
import { tables } from '../tables';
import { fixedBindings } from './archive-bindings';
import { body, readPanels, fail, options, positiveInt, readName } from './validation';

export function editor(ctx: Context) {
  const user = ctx.state.currentUser;
  return String(user?.nickname || user?.username || user?.id || 'MCP');
}

export async function loadTemplate(ctx: Context, filter: { id: number } | { code: string }, lock = false) {
  const row = await ctx.db.getRepository(tables.template).findOne({ ...options(ctx), filter, lock });
  if (!row) fail(ctx, 404, 'Print template not found');
  return row;
}

// 列表、设计器优先读最新草稿。正式业务只读主表 template，草稿不会改变生效版的取数字段。
export function normalized(row: any, includePublished = false) {
  const { draftTemplate, ...item } = row.toJSON();
  if (includePublished && draftTemplate) item.publishedTemplate = item.template;
  item.template = draftTemplate ?? item.template;
  item.hasDraft = !item.publishedVersion || !!draftTemplate;
  if (!item.templateFields || !item.requiredFields || (draftTemplate && includePublished)) {
    Object.assign(
      item,
      legacyFields(item.template, item.extraFields ?? []) ?? { templateFields: [], requiredFields: [] },
    );
  }
  item.extraFields ??= [];
  return item;
}

export async function currentLayout(ctx: Context, templateId: string | number) {
  const item = await ctx.db.getRepository(tables.layout).findOne({ ...options(ctx), filter: { templateId } });
  return item?.get('layout') ?? null;
}

export async function details(ctx: Context, row) {
  return { ...normalized(row, true), layout: await currentLayout(ctx, row.get('id')) };
}

// 所有修改共用原来的行锁和乐观锁。发布号只在发布成功时增加。
export async function checkVersion(ctx: Context, values: any, archived = false) {
  const id = positiveInt(ctx, values.id);
  if (['update', 'destroy'].includes(ctx.action.actionName) && positiveInt(ctx, ctx.action.params.filterByTk) !== id)
    fail(ctx);
  const version = positiveInt(ctx, values.version);
  const row = await loadTemplate(ctx, { id }, true);
  if (row.get('version') !== version) {
    const by = row.get('editedBy');
    const when = row.get('updatedAt');
    const info = [by, when && new Date(when).toISOString()].filter(Boolean).join(' · ');
    ctx.throw(
      409,
      ctx.t('Print template changed, please reload', { ns: '@orchisky/plugin-printer' }) +
        (info ? ' (' + info + ')' : ''),
    );
  }
  if (!!row.get('archived') !== archived) fail(ctx, 409, 'Release.Archived');
  if (row.get('publishedVersion') == null) fail(ctx, 409, 'Release.Upgrade');
  return { id, version, row };
}

export async function change(ctx: Context, row, updates: Record<string, any>) {
  const id = row.get('id');
  await ctx.db.getRepository(tables.template).update({
    ...options(ctx),
    filterByTk: id,
    values: { ...updates, version: row.get('version') + 1, editedBy: editor(ctx) },
  });
  return details(ctx, await loadTemplate(ctx, { id }));
}

async function versionRow(ctx: Context, templateId: number | string, number: unknown) {
  const publishedVersion = positiveInt(ctx, number);
  const item = await ctx.db.getRepository(tables.templateVersion).findOne({
    ...options(ctx),
    filter: { templateId, publishedVersion },
  });
  if (!item) fail(ctx, 404, 'Release.Missing');
  return item.toJSON();
}

const versions = withTransaction(async (ctx, next) => {
  const values = body(ctx);
  const page = positiveInt(ctx, values.page ?? DEFAULT_PAGE);
  const pageSize = positiveInt(ctx, values.pageSize ?? DEFAULT_PER_PAGE);
  if (pageSize > 200 || !Number.isSafeInteger(page * pageSize)) fail(ctx);
  const template = await ctx.db.getRepository(tables.template).findOne({
    ...options(ctx),
    filter: { code: readName(ctx, values.code) },
    fields: ['id'],
  });
  if (!template) fail(ctx, 404, 'Print template not found');
  const [rows, count] = await ctx.db.getRepository(tables.templateVersion).findAndCount({
    ...options(ctx),
    filter: { templateId: template.get('id') },
    fields: ['publishedVersion', 'note', 'publishedBy', 'createdAt'],
    sort: ['-publishedVersion'],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  ctx.body = { versions: rows, count };
  await next();
});

const versionDetail = withTransaction(async (ctx, next) => {
  const values = body(ctx);
  const template = await ctx.db.getRepository(tables.template).findOne({
    ...options(ctx),
    filter: { code: readName(ctx, values.code) },
    fields: ['id', 'category'],
  });
  if (!template) fail(ctx, 404, 'Print template not found');
  ctx.body = {
    ...(await versionRow(ctx, template.get('id'), values.publishedVersion)),
    category: template.get('category'),
  };
  await next();
});

const restoreVersion = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const { id, row } = await checkVersion(ctx, input);
  const target = await versionRow(ctx, id, input.publishedVersion);
  readPanels(ctx, target.template);
  const same = sameDesign(row.get('template'), target.template);
  ctx.body = await change(ctx, row, {
    draftTemplate: same ? null : target.template,
    restoredFrom: same ? null : target.publishedVersion,
  });
  await next();
});

const discardDraft = withTransaction(async (ctx, next) => {
  const { row } = await checkVersion(ctx, body(ctx));
  if (!row.get('publishedVersion') || !row.get('draftTemplate')) fail(ctx);
  ctx.body = await change(ctx, row, { draftTemplate: null, restoredFrom: null });
  await next();
});

const archiveImpact = withTransaction(async (ctx, next) => {
  const { row } = await checkVersion(ctx, body(ctx));
  if (!row.get('publishedVersion')) fail(ctx);
  ctx.body = { bindings: await fixedBindings(ctx, row.get('code')) };
  await next();
});

const archive = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const { row } = await checkVersion(ctx, input);
  if (!row.get('publishedVersion')) fail(ctx);
  const current = await fixedBindings(ctx, row.get('code'));
  if (JSON.stringify(current) !== JSON.stringify(input.bindings)) fail(ctx, 409, 'Release.BindingsChanged');
  ctx.body = await change(ctx, row, { enabled: false, archived: true });
  await next();
});

const unarchive = withTransaction(async (ctx, next) => {
  const { row } = await checkVersion(ctx, body(ctx), true);
  ctx.body = await change(ctx, row, { enabled: false, archived: false });
  await next();
});

export const versionActions = {
  versions,
  versionDetail,
  restoreVersion,
  discardDraft,
  archiveImpact,
  archive,
  unarchive,
};

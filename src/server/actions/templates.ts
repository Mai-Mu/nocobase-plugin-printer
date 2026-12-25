import { randomBytes } from 'node:crypto';
import { Context, DEFAULT_PAGE, DEFAULT_PER_PAGE, Next } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import { extractFields } from '../../common/resolve';
import { sameDesign } from '../../common/versioning';
import {
  checkVersion,
  loadTemplate,
  normalized,
  details,
  versionActions,
  currentLayout,
  change,
  editor,
} from './version-store';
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
  filter.archived = String(params.archived) === 'true';
  if (String(params.unpublished) === 'true') filter.publishedVersion = 0;
  else if (params.enabled != null && params.enabled !== '') {
    filter.enabled = String(params.enabled) === 'true';
    filter.publishedVersion = { $gt: 0 };
  }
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
  publishNow = false,
) {
  const code = input.code ? readName(ctx, input.code) : 'TPL-' + randomBytes(8).toString('hex').toUpperCase();
  const meta = await metadata(ctx, template, input);
  const enabled = publishNow && input.enableOnPublish === true;
  const publishedVersion = publishNow ? 1 : 0;
  if (await ctx.db.getRepository(templates).count({ ...options(ctx), filter: { code } })) duplicate(ctx);
  const row = await ctx.db.getRepository(templates).create({
    ...options(ctx),
    values: {
      code,
      name,
      template,
      version: 1,
      ...meta,
      enabled,
      publishedVersion,
      archived: false,
      editedBy: editor(ctx),
    },
  });
  if (layout) {
    await ctx.db.getRepository(layouts).create({
      ...options(ctx),
      values: { templateId: row.get('id'), layout },
    });
  }
  if (publishNow) await saveVersion(ctx, row.get('id'), 1, template, input.note);
  return { ...normalized(row), layout: layout ?? null };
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

// 旧工作台将拼版保存在 HiPrint 外层的 options。仅删拼版键，保留业务扩展和原始 template 类型。
function withoutEmbeddedLayout(source: any) {
  const options = source.options;
  if (Array.isArray(source.panels) || !options || typeof options !== 'object' || Array.isArray(options)) return source;
  if (!('enabled' in options || 'layoutVersion' in options || ('x' in options && 'y' in options))) return source;
  const rest = { ...options };
  for (const key of [
    'layoutVersion',
    'enabled',
    'x',
    'y',
    'width',
    'height',
    'leftMargin',
    'horizontalGap',
    'offset',
    'offsetX',
    'offsetY',
  ]) {
    delete rest[key];
  }
  return { ...source, options: rest };
}

const copy = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  for (const key of ['copyType', 'copyRules', 'copyLayout']) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') fail(ctx);
  }
  const row =
    input.version == null
      ? await loadTemplate(ctx, { id: positiveInt(ctx, input.id) }, true)
      : (await checkVersion(ctx, input)).row;
  if (row.get('archived')) fail(ctx, 409, 'Release.Archived');
  const item = row.toJSON();
  const mode = input.source ?? (item.publishedVersion ? 'published' : 'draft');
  if (mode !== 'published' && mode !== 'draft') fail(ctx);
  if (mode === 'published' ? !item.publishedVersion : item.publishedVersion && !item.draftTemplate) fail(ctx);
  const template = mode === 'published' ? item.template : (item.draftTemplate ?? item.template);
  const name = readName(ctx, input.name ?? item.name.slice(0, 113) + ' (' + ctx.t('Copy') + ')');
  const copyType = input.copyType !== false;
  const copyRules = copyType && input.copyRules !== false;
  const layout = input.copyLayout === false ? null : await currentLayout(ctx, item.id);
  ctx.body = await insert(
    ctx,
    {
      category: item.category,
      typeCode: copyType ? item.typeCode : null,
      extraFields: copyType ? item.extraFields : [],
      rules: copyRules ? item.rules : null,
      priority: copyRules ? item.priority : 0,
    },
    name,
    input.copyLayout === false ? withoutEmbeddedLayout(template) : template,
    layout,
  );
  await next();
});

async function storeLayout(ctx: Context, id: number, layout: ReturnType<typeof readLayout>) {
  await ctx.db.getRepository(layouts).updateOrCreate({
    ...options(ctx),
    filterKeys: ['templateId'],
    values: { templateId: id, layout },
  });
}

// 初次发布与后续发布都在模板写入事务中登记。草稿不单独留史。
async function saveVersion(ctx: Context, templateId, publishedVersion: number, template: any, note: unknown) {
  if (note != null && typeof note !== 'string') fail(ctx);
  const text =
    (typeof note === 'string' && note.trim()) ||
    (publishedVersion === 1 ? ctx.t('Release.First', { ns: '@orchisky/plugin-printer' }) : '');
  if (!text || text.length > 500) fail(ctx, 400, 'Release.NoteRequired');
  await ctx.db.getRepository(tables.templateVersion).create({
    ...options(ctx),
    values: { templateId, publishedVersion, note: text, template, publishedBy: editor(ctx) },
  });
}

function checkPublish(ctx: Context, template: unknown, layout: any, category: string) {
  const panels = readPanels(ctx, template);
  if (panels.some((panel) => !panel.printElements.length)) fail(ctx, 400, 'Print.NoContent');
  if (category !== 'DOCUMENT' && layout?.enabled) readLayout(ctx, layout, template, true);
}

async function modify(ctx: Context, input: any, publishing: boolean) {
  const { id, row } = await checkVersion(ctx, input);
  const item = row.toJSON();
  const name = readName(ctx, input.name ?? item.name);
  if (input.code !== undefined && input.code !== item.code) fail(ctx);
  const template = input.template === undefined ? (item.draftTemplate ?? item.template) : input.template;
  readPanels(ctx, template);

  // 正式版与草稿分别验证。普通保存不能让未发布字段进入业务查询。
  const active = publishing || !item.publishedVersion ? template : item.template;
  const meta = await metadata(ctx, active, input, item);
  if (!publishing && item.publishedVersion && input.template !== undefined) {
    try {
      extractFields(template, meta.extraFields);
    } catch {
      fail(ctx, 400, 'Invalid print template');
    }
  }

  let layout = await currentLayout(ctx, id);
  if (input.layout !== undefined) {
    // 拼版保存立即生效。已发布模板即使正在编辑另一纸型，校验依据也必须是正式版。
    layout = readLayout(ctx, input.layout, item.publishedVersion ? item.template : template, !!item.publishedVersion);
    await storeLayout(ctx, id, layout);
  }
  if (publishing) {
    if (item.publishedVersion && sameDesign(template, item.template)) fail(ctx, 400, 'Release.Unchanged');
    checkPublish(ctx, template, layout, meta.category);
    const publishedVersion = item.publishedVersion + 1;
    await saveVersion(ctx, id, publishedVersion, template, input.note);
    return change(ctx, row, {
      ...meta,
      name,
      template,
      publishedVersion,
      draftTemplate: null,
      restoredFrom: null,
      enabled: item.publishedVersion ? meta.enabled : input.enableOnPublish === true,
    });
  }
  if (item.publishedVersion && item.category === 'DOCUMENT' && meta.category === 'LABEL' && layout?.enabled) {
    readLayout(ctx, layout, item.template, true);
  }
  const settings = { ...meta, name, enabled: !!item.publishedVersion && meta.enabled };
  // 设置抽屉不提交版式，不触碰已保存的草稿或恢复来源。
  if (input.template === undefined) return change(ctx, row, settings);
  const draftTemplate = item.publishedVersion && !sameDesign(template, item.template) ? template : null;
  return change(ctx, row, {
    ...settings,
    template: active,
    draftTemplate,
    restoredFrom: draftTemplate ? item.restoredFrom : null,
  });
}

const update = withTransaction(async (ctx, next) => {
  ctx.body = await modify(ctx, body(ctx), false);
  await next();
});

const publish = withTransaction(async (ctx, next) => {
  const values = body(ctx);
  if (values.enableOnPublish != null && typeof values.enableOnPublish !== 'boolean') fail(ctx);
  if (values.id == null) {
    const { template, layout } = values;
    const config = layout == null ? null : readLayout(ctx, layout, template, true);
    checkPublish(ctx, template, config, values.category);
    ctx.body = await insert(ctx, values, readName(ctx, values.name), template, config, true);
  } else {
    ctx.body = await modify(ctx, values, true);
  }
  await next();
});

const saveLayout = withTransaction(async (ctx, next) => {
  const values = body(ctx);
  const { id, row } = await checkVersion(ctx, values);
  const layout = readLayout(ctx, values.layout, row.get('template'), !!row.get('publishedVersion'));
  await storeLayout(ctx, id, layout);
  ctx.body = await change(ctx, row, {});
  await next();
});

const destroy = withTransaction(async (ctx, next) => {
  const { id, row } = await checkVersion(ctx, body(ctx));
  if (row.get('publishedVersion')) fail(ctx, 409, 'Release.ArchiveOnly');
  await ctx.db.getRepository(layouts).destroy({ ...options(ctx), filter: { templateId: id } });
  await ctx.db.getRepository(mcpTables.drafts).destroy({ ...options(ctx), filter: { templateId: id } });
  await ctx.db.getRepository(templates).destroy({ ...options(ctx), filterByTk: id });
  ctx.body = { id };
  await next();
});

export const printerActions = { list, get, create, update, copy, destroy, saveLayout, publish, ...versionActions };

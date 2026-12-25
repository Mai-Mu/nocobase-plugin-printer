import { createHmac, randomBytes } from 'node:crypto';
import type { Context } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import type { Id, PrintGroup } from '../../common/contracts';
import { mapRecord, matches, missingFields, ruleFields, sourcePath } from '../../common/resolve';
import { legacyFields } from '../dependencies';
import { tables } from '../tables';
import { visibleRows, businessTable } from './data';
import { archive, printedBy } from './history';
import { fieldMapping, lookup } from './settings';
import { body, detailsError, fail, invalidSource, options, readIds, readName, stringList } from './validation';

// 排版期间数据可能变化。仅比对服务端重新授权、重新取得的快照，客户端不上传业务行或模板。
// 没有配置 APP_KEY 的单机开发环境在进程重启后需要重新预览。
const localKey = randomBytes(32);
function snapshotOf(ctx: Context, groups: PrintGroup[]) {
  const digest = createHmac('sha256', process.env.APP_KEY || localKey)
    .update('printer-layout-v1')
    .update(String(ctx.state.currentUser.id));
  for (const { display: _display, ...content } of groups) digest.update(JSON.stringify(content));
  return digest.digest('hex');
}

async function candidates(ctx: Context, request: Record<string, any>) {
  const { collectionName, printMode } = request;
  const fixed = printMode === 'fixed';
  const filter = fixed ? { code: readName(ctx, request.templateCode) } : { typeCode: readName(ctx, request.typeCode) };
  const rows = await ctx.db.getRepository(tables.template).find({
    ...options(ctx),
    filter: { ...filter, enabled: true, archived: false, publishedVersion: { $gt: 0 } },
    except: ['draftTemplate'],
    // 正式提交在归档前锁定生效版本，避免在校验和写入之间发生发布。
    lock: ctx.action.actionName === 'issue' ? ctx.transaction.LOCK.SHARE : false,
    sort: ['-priority', 'code'],
  });
  const templates = rows.map((row) => row.toJSON()).filter((t) => !!t.typeCode);
  if (!templates.length) {
    if (['issue', 'render'].includes(ctx.action.actionName) && request.snapshot)
      fail(ctx, 409, 'Print.SnapshotChanged');
    fail(ctx, 404, 'Print template not found');
  }
  const type = await lookup(ctx, tables.templateType, { code: templates[0].typeCode });
  if (type.mode === 'DATABASE' && type.sourceName !== collectionName) invalidSource(ctx);
  const details = type.mode === 'MODEL' ? await fieldMapping(ctx, type.code, collectionName) : [];
  if (type.mode === 'MODEL' && !details.length) invalidSource(ctx);
  const paths = new Set<string>();
  for (const t of templates) {
    if (!t.templateFields || !t.requiredFields) {
      const derived = legacyFields(t.template, t.extraFields ?? []);
      if (!derived) fail(ctx, 400, 'Invalid print template');
      Object.assign(t, derived);
    }
    const dependencies = fixed ? t.templateFields : [...t.templateFields, ...ruleFields(t.rules)];
    for (const field of dependencies) paths.add(sourcePath(field, details));
  }
  return { templates, details, paths: [...paths] };
}

// 使用源表的行锁串行更新，兼容旧数据中 printCount 为空的记录。
async function increment(ctx: Context, collectionName: string, ids: Id[]) {
  const table = businessTable(ctx, collectionName);
  if (!table.model.rawAttributes.printCount) return;
  const repo = ctx.db.getRepository(collectionName);
  const rows = await repo.find({
    ...options(ctx),
    filter: { id: { $in: ids } },
    fields: ['id', 'printCount'],
    sort: ['id'],
    lock: true,
  });
  if (rows.length !== ids.length) invalidSource(ctx);
  for (const row of rows) {
    await repo.update({
      ...options(ctx),
      filterByTk: row.get('id'),
      values: { printCount: Number(row.get('printCount') ?? 0) + 1 },
    });
  }
}

// 共用权限、取数、匹配和快照校验。导出只走到这里，不进入计次及归档分支。
export async function resolvePrint(ctx: Context, input: Record<string, any>) {
  const { collectionName, printMode, source = '' } = input;
  const action = ctx.action.actionName;
  const autoPreview = printMode === 'auto' && input.previewBeforePrint === true;
  if (
    !['auto', 'manual', 'fixed'].includes(printMode) ||
    (action === 'match' && printMode !== 'manual' && !autoPreview)
  )
    fail(ctx);
  if (typeof source !== 'string' || source.length > 255) fail(ctx);
  const ids = readIds(ctx, input.ids);
  const { templates, details, paths } = await candidates(ctx, input);
  const rows = await visibleRows(ctx, collectionName, ids, paths);
  const user = printedBy(ctx);
  const prepared = ['issue', 'render'].includes(action) && input.snapshot !== undefined;
  const at = prepared ? input.snapshot?.at : new Date().toISOString();
  if (
    typeof at !== 'string' ||
    at.length !== 24 ||
    !Number.isFinite(Date.parse(at)) ||
    new Date(at).toISOString() !== at
  )
    fail(ctx);
  const system = { systemPrintedBy: user, printUserName: user, systemPrintedAt: at };
  const data = rows.map((row) => ({ ...mapRecord(row, details), ...system }));
  const eligible = data.map((row) =>
    printMode === 'fixed' ? templates : templates.filter((t) => matches(row, t.rules)),
  );
  const unmatched = ids.filter((id, i) => !eligible[i].length);
  if (unmatched.length && prepared) fail(ctx, 409, 'Print.SnapshotChanged');
  if (unmatched.length) detailsError(ctx, 'No matching template for records', unmatched.map(String));
  const hits = templates
    .map((t) => ({
      code: t.code,
      name: t.name,
      count: eligible.filter((list) => list.includes(t)).length,
      total: ids.length,
    }))
    .filter((t) => t.count);
  // 手动模式沿用候选并集。自动模式保留逐条匹配，整批改选只允许每条记录都命中的模板。
  const choices = autoPreview ? hits.filter((t) => t.count === t.total) : hits;
  if (action === 'match') return { hits: choices };

  let chosen;
  if (printMode === 'manual' || (printMode === 'auto' && input.templateCode != null)) {
    if (printMode === 'auto' && (!autoPreview || (action === 'issue' && !prepared))) fail(ctx);
    if (!choices.some((t) => t.code === input.templateCode)) {
      if (prepared) fail(ctx, 409, 'Print.SnapshotChanged');
      invalidSource(ctx);
    }
    chosen = templates.find((t) => t.code === input.templateCode);
  }
  const selected = eligible.map((list) => chosen ?? list[0]);
  const missing = data.flatMap((row, i) =>
    missingFields(row, selected[i].requiredFields).map((field) => String(ids[i]) + ' / ' + field),
  );
  if (missing.length && prepared) fail(ctx, 409, 'Print.SnapshotChanged');
  if (missing.length) detailsError(ctx, 'Missing required print fields', missing);
  const previewFields = stringList(ctx, input.previewFields ?? []);
  const display =
    action === 'prepare' && previewFields.length ? await visibleRows(ctx, collectionName, ids, previewFields) : null;
  const layouts = await ctx.db
    .getRepository(tables.layout)
    .find({ ...options(ctx), filter: { templateId: { $in: [...new Set(selected.map((t) => t.id))] } } });
  const byTemplate = new Map<string, PrintGroup>();
  for (const [i, t] of selected.entries()) {
    const { code, name, category, template } = t;
    if (!byTemplate.has(code)) {
      const layout = layouts.find((l) => String(l.get('templateId')) === String(t.id))?.get('layout') ?? null;
      byTemplate.set(code, {
        code,
        name,
        category,
        publishedVersion: t.publishedVersion,
        template,
        layout,
        ids: [],
        data: [],
        ...(display ? { display: [] } : {}),
      });
    }
    const group = byTemplate.get(code);
    group.data.push(data[i]);
    group.ids.push(ids[i]);
    if (display) group.display.push(display[i]);
  }
  const groups = [...byTemplate.values()];
  if (prepared && input.snapshot.digest !== snapshotOf(ctx, groups)) fail(ctx, 409, 'Print.SnapshotChanged');
  return { groups, ids, prepared, at, source, collectionName, choices: autoPreview ? choices : undefined };
}

const run = withTransaction(async (ctx, next) => {
  const { hits, groups, ids, prepared, at, source, collectionName, choices } = await resolvePrint(ctx, body(ctx));
  if (hits) {
    ctx.body = hits;
  } else if (ctx.action.actionName === 'issue') {
    await increment(ctx, collectionName, ids);
    const batchId = await archive(ctx, collectionName, source, groups);
    ctx.body = prepared ? { batchId } : { groups, batchId };
  } else {
    ctx.body = { groups, snapshot: { at, digest: snapshotOf(ctx, groups) }, ...(choices && { matches: choices }) };
  }
  await next();
});

export const printActions = { match: run, prepare: run, issue: run };

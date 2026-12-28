import { isV1 } from '../../common/template-protocol';
import { createHmac, randomBytes } from 'node:crypto';
import type { Context } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import type { Id, PrintGroup } from '../../common/contracts';
import { mapRecord, matches, missingFields, ruleFields, sourcePath, readPath } from '../../common/resolve';
import type { Scene } from '../../common/integration';
import { renderLimits } from '../../common/render';
import { stableJson } from '../../common/versioning';
import { legacyFields } from '../dependencies';
import { tables } from '../tables';
import { visibleRows, businessTable } from './data';
import { archive, printedBy } from './history';
import { expandSerials, applyLabelChoice } from './serial';
import { fieldMapping, lookup } from './settings';
import { body, detailsError, fail, invalidSource, options, readIds, readName, stringList } from './validation';

// 排版期间数据可能变化。仅比对服务端重新授权、重新取得的快照，客户端不上传业务行或模板。
// 没有配置 APP_KEY 的单机开发环境在进程重启后需要重新预览。
const localKey = randomBytes(32);
export function snapshotOf(ctx: Context, groups: PrintGroup[], scope?: string) {
  const digest = createHmac('sha256', process.env.APP_KEY || localKey)
    .update('printer-layout-v1')
    .update(scope ?? String(ctx.state.currentUser.id));
  for (const { display: _display, ...content } of groups)
    digest.update(scope ? stableJson(content) : JSON.stringify(content));
  return digest.digest('hex');
}

interface SceneOptions {
  scene: Scene;
  rows?: Record<string, any>[];
  at: string;
  locking?: boolean;
}

async function candidates(ctx: Context, request: Record<string, any>, sdk?: SceneOptions) {
  const { collectionName, printMode } = request;
  const fixed = printMode === 'fixed';
  const filter = fixed ? { code: readName(ctx, request.templateCode) } : { typeCode: readName(ctx, request.typeCode) };
  if (sdk) {
    Object.assign(filter, { typeCode: sdk.scene.typeCode });
    if (!fixed && sdk.scene.templateCodes.length) Object.assign(filter, { code: { $in: sdk.scene.templateCodes } });
  }
  const rows = await ctx.db.getRepository(tables.template).find({
    ...options(ctx),
    filter: {
      ...filter,
      ...((sdk ? sdk.scene.serial : ctx.state.printerSerial) ? { category: 'LABEL' } : {}),
      enabled: true,
      archived: false,
      publishedVersion: { $gt: 0 },
    },
    except: ['draftTemplate'],
    // 正式提交在归档前锁定生效版本，避免在校验和写入之间发生发布。
    lock: (sdk ? sdk.locking : ctx.action.actionName === 'issue') ? ctx.transaction.LOCK.SHARE : false,
    sort: ['-priority', 'code'],
  });
  const configured = rows.map((row) => row.toJSON()).filter((t) => !!t.typeCode);
  const templates = configured.filter((t) => isV1(t.template));
  if (configured.length && !templates.length) fail(ctx, 400, 'Template.Version');
  if (!templates.length) {
    if (['issue', 'render'].includes(ctx.action.actionName) && request.snapshot)
      fail(ctx, 409, 'Print.SnapshotChanged');
    fail(ctx, 404, 'Print template not found');
  }
  const type = await lookup(ctx, tables.templateType, { code: templates[0].typeCode });
  if (!sdk?.rows && type.mode === 'DATABASE' && type.sourceName !== collectionName) invalidSource(ctx);
  const details = !sdk?.rows && type.mode === 'MODEL' ? await fieldMapping(ctx, type.code, collectionName) : [];
  if (!sdk?.rows && type.mode === 'MODEL' && !details.length) invalidSource(ctx);
  const paths = new Set<string>();
  if (sdk?.scene.copiesField) paths.add(sdk.scene.copiesField);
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
export async function increment(ctx: Context, collectionName: string, ids: Id[]) {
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
export async function resolvePrint(ctx: Context, input: Record<string, any>, sdk?: SceneOptions) {
  const { collectionName, printMode, source = '' } = input;
  const action = ctx.action.actionName;
  const autoPreview = printMode === 'auto' && (input.previewBeforePrint === true || !!sdk);
  if (
    !['auto', 'manual', 'fixed'].includes(printMode) ||
    (action === 'match' && printMode !== 'manual' && !autoPreview && !sdk)
  )
    fail(ctx);
  if (typeof source !== 'string' || source.length > 255) fail(ctx);
  const sourceIds = readIds(ctx, input.ids);
  const serialConfig = sdk ? sdk.scene.serial : ctx.state.printerSerial;
  if (serialConfig && sourceIds.length > renderLimits.records) fail(ctx, 413, 'Export.RecordLimit');
  const expanded = serialConfig ? await expandSerials(ctx, collectionName, sourceIds, serialConfig) : undefined;
  const serial = expanded?.serial;
  const ids = expanded?.ids ?? sourceIds;
  const { templates, details, paths } = await candidates(ctx, input, sdk);
  const rows = sdk?.rows ?? (await visibleRows(ctx, collectionName, ids, paths, { restrictFields: !!sdk }));
  const user = printedBy(ctx);
  const prepared = ['issue', 'render'].includes(action) && input.snapshot !== undefined;
  const at = sdk?.at ?? (prepared ? input.snapshot?.at : new Date().toISOString());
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
      ...(sdk ? { publishedVersion: t.publishedVersion } : {}),
      count: eligible.filter((list) => list.includes(t)).length,
      total: ids.length,
    }))
    .filter((t) => t.count);
  // 手动模式沿用候选并集。自动模式保留逐条匹配，整批改选只允许每条记录都命中的模板。
  const choices = autoPreview || sdk ? hits.filter((t) => t.count === t.total) : hits;
  if (action === 'match' && !serial) return { hits: choices, serial };
  const scene = sdk?.scene;
  const copies = rows.map((row) => {
    if (!scene) return 1;
    const raw = scene.copiesField ? readPath(row, scene.copiesField) : scene.copies;
    const n = typeof raw === 'string' && /^\d+(?:\.0+)?$/.test(raw) ? Number(raw) : raw;
    if (!Number.isSafeInteger(n) || n < 1 || n > renderLimits.records) fail(ctx, 400, 'SDK.Copies');
    return n;
  });
  if (scene && copies.reduce((n, v) => n + v, 0) > renderLimits.records) fail(ctx, 413, 'Export.RecordLimit');
  if (serial) {
    let i = 0;
    for (const group of serial.groups) for (const label of group.labels) label.copies = copies[i++];
    if (action === 'match') return { hits: choices, serial };
  }

  let chosen;
  if (printMode === 'manual' || (printMode === 'auto' && input.templateCode != null)) {
    if (!sdk && printMode === 'auto' && (!autoPreview || (action === 'issue' && !prepared))) fail(ctx);
    if (!choices.some((t) => t.code === input.templateCode)) {
      if (prepared) fail(ctx, 409, 'Print.SnapshotChanged');
      invalidSource(ctx);
    }
    chosen = templates.find((t) => t.code === input.templateCode);
  }
  const selected = eligible.map((list) => chosen ?? list[0]);
  if (serial && selected.some((t) => t.category !== 'LABEL')) fail(ctx, 400, 'Serial.LabelOnly');
  const withPage = (index: number, page: number) => (scene ? { ...data[index], printPage: page } : data[index]);
  const missing = data.flatMap((_, i) =>
    missingFields(withPage(i, 1), selected[i].requiredFields).map((field) => String(ids[i]) + ' / ' + field),
  );
  if (missing.length && prepared) fail(ctx, 409, 'Print.SnapshotChanged');
  if (missing.length) detailsError(ctx, 'Missing required print fields', missing);
  const previewFields = stringList(ctx, input.previewFields ?? []);
  const display =
    action === 'prepare' && previewFields.length && !sdk?.rows
      ? await visibleRows(ctx, collectionName, ids, previewFields, { restrictFields: !!sdk })
      : null;
  const layouts = await ctx.db
    .getRepository(tables.layout)
    .find({ ...options(ctx), filter: { templateId: { $in: [...new Set(selected.map((t) => t.id))] } } });
  const byTemplate = new Map<string, PrintGroup>();
  let bytes = 0;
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
    if (scene) {
      // 在展开张数前检查数据体积，防止单条大明细按上千份展开后才检查总量。
      bytes += copies[i] * Buffer.byteLength(JSON.stringify([data[i], display?.[i]]));
      if (bytes > renderLimits.inputBytes) fail(ctx, 413, 'Export.InputLimit');
    }
    for (let page = 1; page <= copies[i]; page++) {
      group.data.push(withPage(i, page));
      group.ids.push(ids[i]);
      if (display) group.display.push(display[i]);
    }
  }
  const groups = [...byTemplate.values()];
  const scope = serial && stableJson([ctx.state.currentUser.id, serial]);
  if (prepared && input.snapshot.digest !== snapshotOf(ctx, groups, scope)) fail(ctx, 409, 'Print.SnapshotChanged');
  return {
    groups,
    ids,
    prepared,
    at,
    source,
    collectionName,
    serial,
    scope,
    choices: autoPreview ? choices : undefined,
  };
}

const run = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const { hits, groups, ids, prepared, at, source, collectionName, choices, serial, scope } = await resolvePrint(
    ctx,
    input,
  );
  if (hits) {
    ctx.body = hits;
  } else if (ctx.action.actionName === 'issue') {
    if (input.selection !== undefined && !prepared) fail(ctx, 400, 'Serial.Choice');
    const selected = applyLabelChoice(ctx, groups, ids, serial, input.selection);
    await increment(ctx, collectionName, selected.ids);
    const batchId = await archive(ctx, collectionName, source, selected.groups);
    ctx.body = prepared ? { batchId } : { groups, batchId };
  } else {
    ctx.body = {
      groups,
      ...(serial && { serial }),
      snapshot: { at, digest: snapshotOf(ctx, groups, scope) },
      ...(choices && { matches: choices }),
    };
  }
  await next();
});

export const printActions = { match: run, prepare: run, issue: run };

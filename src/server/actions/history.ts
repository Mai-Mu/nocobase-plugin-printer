import { isV1 } from '../../common/template-protocol';
import { renderLimits } from '../../common/render';
import { reprintGroups } from '../../common/reprint';
import type { HookBinding } from '../../common/hooks';
import { afterArchive } from '../hooks/after';
import { randomBytes } from 'node:crypto';
import { Context, DEFAULT_PAGE, DEFAULT_PER_PAGE } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import type { PrintGroup } from '../../common/contracts';
import { tables } from '../tables';
import { expandSnapshots, loadSnapshots, snapshotIds, type StoredDetail } from './snapshots';
import { body, fail, options, pathName, positiveInt, readIds } from './validation';

export function printedBy(ctx: Context) {
  const user = ctx.state.currentUser;
  return String(user.nickname || user.username || user.id);
}

// 每份输出保存对应的业务数据和张号，版式由同组明细共用。预览辅助字段不归档。
export async function archive(
  ctx: Context,
  collectionName: string,
  source: string,
  groups: PrintGroup[],
  binding?: HookBinding,
) {
  const count = groups.reduce((n, g) => n + g.data.length, 0);
  const record = await ctx.db.getRepository(tables.record).create({
    ...options(ctx),
    values: {
      code: 'PR-' + randomBytes(8).toString('hex').toUpperCase(),
      hookBinding: binding ?? null,
      source,
      collectionName,
      count,
      printedBy: printedBy(ctx),
    },
  });
  const recordId = record.get('id');
  const refs = await snapshotIds(ctx, groups);
  const details = groups.flatMap(({ data, ids, code, name, category, publishedVersion, origins }, groupIndex) =>
    data.map((value, index) => ({
      recordId,
      sourceId: String(ids[index]),
      splitIndex: origins?.[index].splitIndex ?? 1,
      copyIndex:
        origins?.[index].copyIndex ??
        (Number.isSafeInteger(value.printPage) && value.printPage > 0 && value.printPage <= renderLimits.records
          ? value.printPage
          : 1),
      code,
      name,
      snapshotId: refs[groupIndex],
      publishedVersion,
      category,
      data: value,
    })),
  );
  const repo = ctx.db.getRepository(tables.recordDetail);
  // 宿主的 createMany 也是逐行写入，却会在每行的 options 中重复携带整批 records。
  // 逐条只传当前明细，保留模型和关联事件，并避免 ORM 每次复制整批数据。
  for (const values of details) await repo.create({ ...options(ctx), values });
  if (binding?.afterHook) {
    // 不推算连续主键，也不依赖批量插入的返回顺序。直接以本事务内归档的行作为业务回执。
    const saved = await repo.find({ ...options(ctx), filter: { recordId }, sort: ['id'] });
    if (saved.length !== details.length) fail(ctx, 409, 'Hook.Incomplete');
    await afterArchive(
      ctx,
      record.toJSON(),
      saved.map((row) => row.toJSON()),
      printedBy(ctx),
    );
  }
  return recordId;
}

const records = withTransaction(async (ctx, next) => {
  const params = body(ctx);
  const page = positiveInt(ctx, params.page ?? DEFAULT_PAGE);
  const pageSize = positiveInt(ctx, params.pageSize ?? DEFAULT_PER_PAGE);
  const search = params.search ?? '';
  if (pageSize > 200 || !Number.isSafeInteger(page * pageSize) || typeof search !== 'string' || search.length > 255)
    fail(ctx);
  const conditions = [];
  if (search.trim()) {
    conditions.push({
      $or: ['code', 'source', 'printedBy', 'collectionName'].map((f) => ({ [f]: { $includes: search.trim() } })),
    });
  }
  if (params.collectionName != null) conditions.push({ collectionName: pathName(ctx, params.collectionName) });
  const range = params.printedAt;
  if (range != null) {
    // 使用前端按用户本地日期算出的两个绝对时刻，服务端不再按本机时区截断。
    const isInstant = (s: unknown) =>
      typeof s === 'string' && s.length === 24 && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
    if (!Array.isArray(range) || range.length !== 2 || !range.every(isInstant) || range[0] > range[1]) fail(ctx);
    conditions.push({ createdAt: { $gte: range[0], $lte: range[1] } });
  }
  const filter = conditions.length ? { $and: conditions } : {};
  const [items, total] = await ctx.db
    .getRepository(tables.record)
    .findAndCount({ ...options(ctx), filter, sort: ['-id'], limit: pageSize, offset: (page - 1) * pageSize });
  ctx.body = { items, total };
  await next();
});

async function getBatch(ctx: Context, id: number) {
  const item = await ctx.db.getRepository(tables.record).findOne({ ...options(ctx), filterByTk: id });
  if (!item) fail(ctx, 404, 'Print record not found');
  return item.toJSON();
}

function batchLogs(ctx: Context, id: number) {
  return ctx.db.getRepository(tables.reprintLog).find({ ...options(ctx), filter: { recordId: id }, sort: ['-id'] });
}

const record = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const id = positiveInt(ctx, input.id);
  const batch = await getBatch(ctx, id);
  const rows = await ctx.db
    .getRepository(tables.recordDetail)
    .find({ ...options(ctx), filter: { recordId: id }, sort: ['id'] });
  const compact = await loadSnapshots(
    ctx,
    rows.map((row) => row.toJSON()),
  );
  const logs = await batchLogs(ctx, id);
  ctx.body = { ...batch, logs, ...(input.compact === true ? compact : { details: expandSnapshots(compact) }) };
  await next();
});

export async function historySnapshots(ctx: Context, id: number, detailIds: number[]) {
  const record = await getBatch(ctx, id);
  const rows = await ctx.db
    .getRepository(tables.recordDetail)
    .find({ ...options(ctx), filter: { recordId: id, id: { $in: detailIds } } });
  if (rows.length !== detailIds.length) fail(ctx, 404, 'Print record not found');
  const details = new Map<string, StoredDetail>(rows.map((row) => [String(row.get('id')), row.toJSON()] as const));
  const batch = await loadSnapshots(
    ctx,
    detailIds.map((id) => details.get(String(id))),
  );
  // 查阅时保留历史原文，补打与导出以所选快照逐一校验，避免给不可输出的旧版写成功记录。
  if (batch.snapshots.some((s) => !isV1(s.template))) fail(ctx, 400, 'Template.Version');
  return { ...batch, record };
}

const reprint = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const id = positiveInt(ctx, input.id);
  const detailIds = readIds(ctx, input.detailIds).map((value) => positiveInt(ctx, value));
  const compact = await historySnapshots(ctx, id, detailIds);
  const log = await ctx.db.getRepository(tables.reprintLog).create({
    ...options(ctx),
    values: {
      recordId: id,
      detailIds,
      printedBy: printedBy(ctx),
      count: detailIds.length,
    },
  });
  await afterArchive(ctx, compact.record, compact.details, printedBy(ctx), log.get('id'));
  ctx.body =
    input.logsOnly === true ? { logs: await batchLogs(ctx, id) } : { groups: reprintGroups(expandSnapshots(compact)) };
  await next();
});

export const recordActions = { records, record, reprint };

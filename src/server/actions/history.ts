import { randomBytes } from 'node:crypto';
import { Context, DEFAULT_PAGE, DEFAULT_PER_PAGE } from '@nocobase/actions';
import { withTransaction } from '@orchisky/core';
import type { PrintGroup, RecordDetail } from '../../common/contracts';
import { tables } from '../tables';
import { body, fail, options, pathName, positiveInt, readIds } from './validation';

export function printedBy(ctx: Context) {
  const user = ctx.state.currentUser;
  return String(user.nickname || user.username || user.id);
}

// 单据可能渲染多页，但每条原始记录仅归档一个快照，预览辅助字段不归档。
export async function archive(ctx: Context, collectionName: string, source: string, groups: PrintGroup[]) {
  const count = groups.reduce((n, g) => n + g.data.length, 0);
  const record = await ctx.db.getRepository(tables.record).create({
    ...options(ctx),
    values: {
      code: 'PR-' + randomBytes(8).toString('hex').toUpperCase(),
      source,
      collectionName,
      count,
      printedBy: printedBy(ctx),
    },
  });
  const recordId = record.get('id');
  const details = groups.flatMap(({ data, ids, code, name, template, layout, category }) =>
    data.map((value, index) => ({
      recordId,
      sourceId: String(ids[index]),
      code,
      name,
      template,
      layout,
      category,
      data: value,
    })),
  );
  await ctx.db.getRepository(tables.recordDetail).create({ ...options(ctx), values: details });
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

const record = withTransaction(async (ctx, next) => {
  const id = positiveInt(ctx, body(ctx).id);
  const batch = await getBatch(ctx, id);
  const details = await ctx.db
    .getRepository(tables.recordDetail)
    .find({ ...options(ctx), filter: { recordId: id }, sort: ['id'] });
  const logs = await ctx.db
    .getRepository(tables.reprintLog)
    .find({ ...options(ctx), filter: { recordId: id }, sort: ['-id'] });
  ctx.body = { ...batch, details, logs };
  await next();
});

const reprint = withTransaction(async (ctx, next) => {
  const input = body(ctx);
  const id = positiveInt(ctx, input.id);
  const detailIds = readIds(ctx, input.detailIds).map((value) => positiveInt(ctx, value));
  await getBatch(ctx, id);
  const rows = await ctx.db
    .getRepository(tables.recordDetail)
    .find({ ...options(ctx), filter: { recordId: id, id: { $in: detailIds } } });
  if (rows.length !== detailIds.length) fail(ctx, 404, 'Print record not found');
  const details = new Map<string, RecordDetail>(
    rows.map((row) => [String(row.get('id')), row.toJSON() as RecordDetail]),
  );
  const groups = new Map<string, PrintGroup>();
  for (const detailId of detailIds) {
    const { sourceId, code, name, category, template, layout, data } = details.get(String(detailId));
    if (!groups.has(code)) groups.set(code, { code, name, category, template, layout, data: [], ids: [] });
    groups.get(code).data.push(data);
    groups.get(code).ids.push(sourceId);
  }
  await ctx.db.getRepository(tables.reprintLog).create({
    ...options(ctx),
    values: {
      recordId: id,
      detailIds,
      printedBy: printedBy(ctx),
      count: detailIds.length,
    },
  });
  ctx.body = { groups: [...groups.values()] };
  await next();
});

export const recordActions = { records, record, reprint };

import { createHash } from 'node:crypto';
import type { Context } from '@nocobase/actions';
import type { CompactBatch, Id, PrintGroup, RecordDetail } from '../../common/contracts';
import { tables } from '../tables';
import { fail, options } from './validation';

type Snapshot = CompactBatch['snapshots'][number];
type SavedSnapshot = Snapshot & { id: Id; code: string; digest: string };
export type StoredDetail = Omit<RecordDetail, 'template' | 'layout'> & { snapshotId: Id };

// 同一模板的对象键顺序、改名和版本号不影响复用。保留数组顺序和函数文本，不修改原 JSON。
export function fingerprint(code: string, { template, layout }: Snapshot) {
  const json = JSON.stringify([code, template, layout ?? null], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
  return createHash('sha256').update(json).digest('hex');
}

async function verifiedSnapshots(
  ctx: Context,
  field: 'id' | 'digest',
  values: Id[],
  current = false,
): Promise<SavedSnapshot[]> {
  if (!values.length) return [];
  const rows = await ctx.db.getRepository(tables.templateSnapshot).find({
    ...options(ctx),
    filter: { [field]: { $in: values } },
    lock: current ? ctx.transaction.LOCK.SHARE : false,
  });
  return rows.map((row) => {
    const saved = row.toJSON() as SavedSnapshot;
    if (!saved.template || saved.digest !== fingerprint(saved.code, saved)) fail(ctx, 409, 'Print.SnapshotMissing');
    return saved;
  });
}

export async function snapshotIds(ctx: Context, groups: PrintGroup[]) {
  const entries = groups.map(({ code, template, layout }) => ({
    code,
    template,
    layout,
    digest: fingerprint(code, { template, layout }),
  }));
  const ids = new Map<string, Id>();
  async function lookup(digests: string[], current = false) {
    const rows = await verifiedSnapshots(ctx, 'digest', digests, current);
    for (const row of rows) ids.set(row.digest, row.id);
  }
  await lookup(entries.map((e) => e.digest));
  const missing = entries.filter((e) => !ids.has(e.digest)).sort((a, b) => a.digest.localeCompare(b.digest));
  if (missing.length) {
    // 多节点同时首次打印时用唯一键去重。按固定顺序写，随后用当前读取得实际 ID，
    // 不能使用批量插入返回的自增 ID，也不能用 MySQL 事务开始时的旧读视图。
    await ctx.db.getModel(tables.templateSnapshot).bulkCreate(missing, {
      ...options(ctx),
      ignoreDuplicates: true,
    });
    await lookup(
      missing.map((e) => e.digest),
      true,
    );
  }
  return entries.map(({ digest }) => {
    const id = ids.get(digest);
    if (id == null) fail(ctx, 409, 'Print.SnapshotMissing');
    return id;
  });
}

// 仅从当前批次的明细解析引用，不接受客户端提供的快照 ID，也不查询现用模板。
export async function loadSnapshots(ctx: Context, rows: StoredDetail[]) {
  const ids = [...new Set(rows.map((row) => row.snapshotId))];
  if (ids.some((id) => id == null)) fail(ctx, 409, 'Print.SnapshotMissing');
  const stored = await verifiedSnapshots(ctx, 'id', ids);
  const byId = new Map(stored.map((item) => [String(item.id), item] as const));
  const indexes = new Map(ids.map((id, i) => [String(id), i] as const));
  const snapshots = ids.map((id) => {
    const saved = byId.get(String(id));
    if (!saved) fail(ctx, 409, 'Print.SnapshotMissing');
    return { template: saved.template, layout: saved.layout };
  });
  const details = rows.map(({ snapshotId, ...detail }) => {
    const key = String(snapshotId);
    if (byId.get(key)?.code !== detail.code) fail(ctx, 409, 'Print.SnapshotMissing');
    return { ...detail, snapshotIndex: indexes.get(key) };
  });
  return { details, snapshots };
}

export function expandSnapshots({ details, snapshots }: Pick<CompactBatch, 'details' | 'snapshots'>): RecordDetail[] {
  return details.map(({ snapshotIndex, ...detail }) => ({ ...detail, ...snapshots[snapshotIndex] }));
}

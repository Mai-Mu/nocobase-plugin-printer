import type { Context } from '@nocobase/actions';
import type { Id, RecordDetail } from '../../common/contracts';
import type { HookBinding } from '../../common/hooks';
import { hookContext } from './prepare';
import { printHooks } from './registry';

type ArchivedLabel = Pick<
  RecordDetail,
  'id' | 'sourceId' | 'splitIndex' | 'copyIndex' | 'code' | 'publishedVersion' | 'data'
>;

export async function afterArchive(
  ctx: Context,
  batch: { id: Id; code: string; collectionName: string; hookBinding?: HookBinding },
  rows: ArchivedLabel[],
  printedBy: string,
  reprintLogId?: Id,
) {
  const binding = batch.hookBinding;
  if (!binding?.afterHook) return;
  // 补打只依赖历史后置编码。类型改绑、停用原前置都不能改变已登记的标签。
  const { after } = printHooks(ctx).resolve(ctx, { ...binding, beforeHook: undefined });
  const operation = reprintLogId == null ? { action: 'print' as const } : { action: 'reprint' as const, reprintLogId };
  await after.handler({
    ...hookContext(ctx, binding, batch.collectionName),
    ...operation,
    batchId: batch.id,
    batchCode: batch.code,
    printedBy,
    details: rows.map((row) => ({
      detailId: row.id,
      sourceId: String(row.sourceId),
      splitIndex: row.splitIndex,
      copyIndex: row.copyIndex,
      templateCode: row.code,
      publishedVersion: row.publishedVersion,
      // 后置只接收快照副本，业务代码修改嵌套数据也不能改变本次补打的输出。
      data: JSON.parse(JSON.stringify(row.data)),
    })),
  });
}

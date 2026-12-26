import { randomUUID } from 'node:crypto';
import type { Context } from '@nocobase/actions';
import { transactionProxy } from '@orchisky/core';
import { requestIdPattern, type JobStatus, type Scene } from '../../../common/integration';
import { integrationTables } from '../../tables';
import { fail, options } from '../validation';
import { stableJson } from '../../../common/versioning';
import { digest, jobFields } from './config';
import { authorize, type Caller } from './auth';

type Ticket = JobStatus & {
  revision: number;
  attempts: number;
  inputHash: string;
  snapshot?: { at: string; digest: string };
  updatedAt: Date;
};

const jobs = (ctx: Context) => ctx.db.getRepository(integrationTables.jobs);
function key(ctx: Context, caller: Caller, requestId: unknown) {
  if (typeof requestId !== 'string' || !requestIdPattern.test(requestId)) fail(ctx, 400, 'SDK.RequestId');
  return digest(JSON.stringify([caller.owner, requestId]));
}

export async function statusOf(ctx: Context, caller: Caller, requestId: unknown) {
  const row = await jobs(ctx).findOne({
    ...options(ctx),
    filter: { dedupe: key(ctx, caller, requestId) },
    fields: jobFields,
  });
  if (!row) fail(ctx, 404, 'SDK.NotFound');
  await authorize(ctx, { sceneCode: row.get('sceneCode') });
  return row.toJSON() as JobStatus;
}

// 唯一约束覆盖多节点。状态与正式记录在同一事务落库，租约到期后旧进程不能再提交。
export async function claim(ctx: Context, caller: Caller, scene: Scene, input: Record<string, any>): Promise<Ticket> {
  const requestId = input.requestId ?? (ctx.action.actionName === 'render' ? randomUUID() : undefined);
  const dedupe = key(ctx, caller, requestId);
  const hash = digest(
    stableJson({
      action: ctx.action.actionName,
      channel: caller.channel,
      input,
      locale: ctx.get('X-Locale').startsWith('en') ? 'en' : 'zh',
    }),
  );
  let ticket: Ticket;
  try {
    await transactionProxy(ctx, async () => {
      const existing = await jobs(ctx).findOne({ ...options(ctx), filter: { dedupe }, lock: true });
      if (!existing) {
        const saved = await jobs(ctx).create({
          ...options(ctx),
          values: {
            jobId: randomUUID(),
            owner: caller.owner,
            channel: caller.debug ? 'debug' : caller.channel,
            requestId,
            dedupe,
            inputHash: hash,
            sceneCode: scene.code,
            revision: scene.revision,
            action: ctx.action.actionName,
            status: 'processing',
            attempts: 1,
          },
        });
        ticket = saved.toJSON() as Ticket;
        return;
      }
      ticket = existing.toJSON() as Ticket;
      if (ticket.inputHash !== hash || ticket.sceneCode !== scene.code || ticket.revision !== scene.revision)
        fail(ctx, 409, 'SDK.Conflict');
      if (ticket.status === 'completed') return;
      if (ticket.status === 'processing' && Date.now() - new Date(ticket.updatedAt).valueOf() < 180000)
        fail(ctx, 409, 'SDK.Processing');
      const changes = { status: 'processing' as const, attempts: ticket.attempts + 1, errorStatus: null };
      await jobs(ctx).update({ ...options(ctx), filterByTk: ticket.jobId, values: changes });
      Object.assign(ticket, changes);
    });
  } catch (e) {
    if (e?.name === 'SequelizeUniqueConstraintError') fail(ctx, 409, 'SDK.Processing');
    throw e;
  }
  return ticket;
}

export async function complete(ctx: Context, ticket: Ticket, snapshot: Ticket['snapshot'], result: Ticket['result']) {
  const current = await jobs(ctx).findOne({ ...options(ctx), filterByTk: ticket.jobId, lock: true });
  if (current?.get('status') !== 'processing' || current.get('attempts') !== ticket.attempts)
    fail(ctx, 409, 'SDK.Processing');
  await jobs(ctx).update({
    ...options(ctx),
    filterByTk: ticket.jobId,
    values: { status: 'completed', snapshot, result },
  });
}

export async function markFailed(ctx: Context, ticket: Ticket, status: number) {
  if (ticket.status === 'completed') return;
  try {
    await transactionProxy(ctx, async () => {
      const current = await jobs(ctx).findOne({ ...options(ctx), filterByTk: ticket.jobId, lock: true });
      if (current?.get('status') === 'processing' && current.get('attempts') === ticket.attempts)
        await jobs(ctx).update({
          ...options(ctx),
          filterByTk: ticket.jobId,
          values: { status: 'failed', errorStatus: status },
        });
    });
  } catch {
    ctx.logger?.warn?.('打印失败回执未写入', { jobId: ticket.jobId });
  }
}

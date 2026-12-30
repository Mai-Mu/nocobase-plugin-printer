import type { Context, Next } from '@nocobase/actions';
import { transactionProxy } from '@orchisky/core';
import type { Scene } from '../../../common/integration';
import { outputFormats, type RenderJob, type RenderResult } from '../../../common/render';
import { RenderFailure, type RenderQueue } from '../../render-queue';
import { denyAccess } from '../access';
import { archive } from '../history';
import { increment } from '../print';
import { checkJob, readOutput, respond, timeZoneOf } from '../render';
import { body, fail } from '../validation';
import { authorize, identify, publicScene, sceneList, type Caller } from './auth';
import { claim, complete, markFailed, statusOf } from './jobs';
import { checkInput, resolveScene } from './resolve';

async function runRender(
  ctx: Context,
  queue: RenderQueue,
  scene: Scene,
  input: Record<string, any>,
  groups: RenderJob['groups'],
) {
  const value = input.output ?? {};
  if (
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !['format', 'encoding', 'scope', 'dpi'].includes(k))
  )
    fail(ctx);
  const fallback = outputFormats.find((format) => scene.formats.includes(format));
  if (!fallback) denyAccess(ctx);
  const output = readOutput(ctx, {
    format: fallback,
    scope: scene.scope,
    dpi: scene.dpi,
    encoding: 'base64',
    ...value,
  });
  if (!scene.formats.includes(output.format)) denyAccess(ctx);
  const job: RenderJob = {
    groups,
    output,
    timeZone: timeZoneOf(ctx, input.timeZone),
    locale: ctx.get('X-Locale').startsWith('en') ? 'en' : 'zh',
  };
  checkJob(ctx, job);
  const controller = new AbortController();
  const abort = () => controller.abort();
  ctx.res.once('close', abort);
  try {
    const result = await queue.enqueue(job, controller.signal);
    if (controller.signal.aborted) fail(ctx, 499, 'Export.RenderFailed');
    return { job, result };
  } catch (e) {
    if (!(e instanceof RenderFailure)) throw e;
    if (e.detail) ctx.throw(e.status, e.detail);
    fail(ctx, e.status, e.message);
  } finally {
    ctx.res.removeListener('close', abort);
  }
}

async function execute(ctx: Context, queue: RenderQueue, caller: Caller, scene: Scene, input: Record<string, any>) {
  const action = ctx.action.actionName;
  const browser = action === 'issue';
  if (browser && !input.snapshot) fail(ctx, 400, 'SDK.Snapshot');
  const ticket = await claim(ctx, caller, scene, input);
  const replayed = ticket.status === 'completed';
  ctx.set('X-Printer-Job', ticket.jobId);
  ctx.set('X-Printer-Request', ticket.requestId);
  ctx.set('X-Printer-Replayed', String(replayed));
  const at = ticket.snapshot?.at ?? input.snapshot?.at ?? new Date().toISOString();
  const verify = { ...input, sceneCode: scene.code, revision: scene.revision };
  try {
    let rendered: { job: RenderJob; result: RenderResult };
    let prepared: Awaited<ReturnType<typeof resolveScene>>;
    if (!browser) {
      await transactionProxy(ctx, async () => {
        await authorize(ctx, verify);
        prepared = await resolveScene(ctx, caller, scene, verify, at);
        if (replayed && ticket.snapshot?.digest !== prepared.snapshot.digest) fail(ctx, 409, 'SDK.Changed');
      });
      // 不在渲染时占用数据库事务。重试复用任务号，重新核对权限和内容后才允许重新出图。
      rendered = await runRender(ctx, queue, scene, verify, prepared.groups);
    }
    let result = ticket.result;
    await transactionProxy(ctx, async () => {
      await authorize(ctx, verify, true);
      if (ctx.res.destroyed) fail(ctx, 499, 'Export.RenderFailed');
      if (replayed && browser) return;
      const checked = browser ? verify : { ...verify, snapshot: prepared.snapshot };
      const current = await resolveScene(ctx, caller, scene, checked, at, true);
      if (replayed) return;
      const { groups, ids, records, snapshot } = current;
      result = {
        templates: groups.map(({ code, publishedVersion }) => ({ code, publishedVersion })),
        copies: groups.reduce((n, g) => n + g.data.length, 0),
        ...(rendered ? { pageCount: rendered.result.pages.length } : {}),
      };
      if (action !== 'render') {
        if (records && scene.count) await increment(ctx, scene.collectionName, ids);
        const source = [scene.code, caller.channel].join(' / ');
        result.batchId = await archive(ctx, records ? scene.collectionName : 'input', source, groups, current.binding);
      }
      await complete(ctx, ticket, snapshot, result);
    });
    const info = {
      requestId: ticket.requestId,
      sceneCode: scene.code,
      replayed,
      batchId: result.batchId,
      copies: result.copies,
    };
    if (result.batchId) ctx.set('X-Printer-Batch', String(result.batchId));
    if (browser) ctx.body = { ...info, jobId: ticket.jobId };
    else {
      respond(ctx, rendered.job, rendered.result, ticket.jobId);
      if (rendered.job.output.encoding === 'base64') Object.assign(ctx.body, info);
    }
  } catch (e) {
    await markFailed(ctx, ticket, Number(e?.status) || 500);
    throw e;
  }
}

export function integrationActions(queue: RenderQueue, external = false) {
  const handle = async (ctx: Context, next: Next) => {
    const input = body(ctx);
    const caller = await identify(ctx, input);
    const action = ctx.action.actionName;
    if (action === 'status') {
      if (Object.keys(input).some((key) => key !== 'requestId')) fail(ctx);
      ctx.body = await statusOf(ctx, caller, input.requestId);
    } else if (action === 'scenes') {
      if (Object.keys(input).length) fail(ctx);
      ctx.body = await sceneList(ctx);
    } else {
      checkInput(ctx, input);
      if (['prepare', 'match', 'issue'].includes(action) && input.output !== undefined) fail(ctx);
      if (input.snapshot !== undefined && action !== 'issue' && !(action === 'render' && caller.channel === 'web'))
        fail(ctx);
      const scene = await authorize(ctx, input);
      if (['match', 'prepare'].includes(action)) {
        await transactionProxy(ctx, async () => {
          const { groups, snapshot, choices, hits, serial } = await resolveScene(
            ctx,
            caller,
            scene,
            input,
            new Date().toISOString(),
          );
          ctx.body = {
            scene: external
              ? {
                  code: scene.code,
                  name: scene.name,
                  revision: scene.revision,
                  printMode: scene.printMode,
                  dpi: scene.dpi,
                  formats: scene.formats,
                  scope: scene.scope,
                }
              : publicScene(scene),
            matches: hits ?? choices ?? [],
            ...(serial && { serial }),
            ...(groups ? { groups, snapshot, collectionName: scene.collectionName } : {}),
          };
        });
      } else await execute(ctx, queue, caller, scene, input);
    }
    await next();
  };
  return Object.fromEntries(
    (external ? ['match', 'render', 'submit', 'status'] : ['scenes', 'match', 'prepare', 'issue', 'render']).map(
      (name) => [name, { method: 'post', handler: handle }],
    ),
  );
}

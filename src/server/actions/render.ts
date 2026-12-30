import type { Context, Next } from '@nocobase/actions';
import { transactionProxy } from '@orchisky/core';
import { randomUUID } from 'node:crypto';
import type { PrintGroup } from '../../common/contracts';
import {
  exportDpis,
  fileTypes,
  htmlPolicy,
  outputFormats,
  renderLimits,
  type RenderJob,
  type RenderOutput,
  type RenderResult,
} from '../../common/render';
import { reprintGroups } from '../../common/reprint';
import { missingFields } from '../../common/resolve';
import { legacyFields } from '../dependencies';
import { RenderFailure, type RenderQueue } from '../render-queue';
import { tables } from '../tables';
import { historySnapshots, printedBy } from './history';
import { resolvePrint } from './print';
import { lookup } from './settings';
import { expandSnapshots } from './snapshots';
import {
  body,
  detailsError,
  fail,
  options,
  positiveInt,
  readIds,
  readLayout,
  readName,
  readPanels,
} from './validation';
import { currentLayout } from './version-store';

const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

export function readOutput(ctx: Context, output: any): RenderOutput {
  if (!object(output)) fail(ctx);
  const { format, encoding = 'binary', scope = 'sheet', dpi = 300 } = output;
  if (
    !outputFormats.includes(format) ||
    !['binary', 'base64'].includes(encoding) ||
    !['sheet', 'label'].includes(scope) ||
    !exportDpis.includes(dpi)
  )
    fail(ctx);
  return { format, encoding, scope, ...(format === 'png' ? { dpi } : {}) };
}

function checkCount(ctx: Context, count: number) {
  if (!Number.isSafeInteger(count) || count < 1) fail(ctx);
  if (count > renderLimits.records) fail(ctx, 413, 'Export.RecordLimit');
}

export function readData(ctx: Context, data: unknown) {
  const rows = Array.isArray(data) ? data : [data];
  checkCount(ctx, rows.length);
  if (!rows.every(object)) fail(ctx);
  return rows;
}

export function sizeCheck(ctx: Context, value: unknown) {
  let bytes: number;
  try {
    bytes = Buffer.byteLength(JSON.stringify(value));
  } catch {
    fail(ctx);
  }
  if (bytes > renderLimits.inputBytes) fail(ctx, 413, 'Export.InputLimit');
}

export function checkJob(ctx: Context, job: RenderJob) {
  let count = 0;
  for (const group of job.groups) {
    const panels = readPanels(ctx, group.template);
    count += group.data.length * (job.sample?.copies ?? 1) * panels.length;
    if (
      panels.length > renderLimits.panels ||
      panels.some((p) => p.elements.length > renderLimits.elements || Math.max(p.width, p.height) > renderLimits.sideMm)
    ) {
      fail(ctx, 413, 'Export.SizeLimit');
    }
    if (job.output.scope === 'label') {
      if (group.category !== 'LABEL') fail(ctx, 400, 'Export.OnlyLabel');
      group.layout = null;
    }
  }
  checkCount(ctx, count);
  sizeCheck(ctx, job);
}

export function timeZoneOf(ctx: Context, zone: unknown) {
  if (zone === undefined) return undefined;
  if (typeof zone !== 'string' || zone.length > 80) fail(ctx);
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    fail(ctx);
  }
}

// 仅打印管理页面能按编码上传数据或按记录 ID 调用。直接提供的数据不会触发业务表查询。
async function published(ctx: Context, input: Record<string, any>): Promise<PrintGroup[]> {
  const code = readName(ctx, input.templateCode);
  const row = await ctx.db.getRepository(tables.template).findOne({
    ...options(ctx),
    filter: { code, enabled: true, archived: false, publishedVersion: { $gt: 0 } },
    except: ['draftTemplate'],
  });
  if (!row) fail(ctx, 404, 'Print template not found');
  const item = row.toJSON();
  if (input.recordIds !== undefined) {
    const ids = readIds(ctx, input.recordIds);
    checkCount(ctx, ids.length);
    if (!item.typeCode) fail(ctx, 400, 'Invalid printer source');
    const type = await lookup(ctx, tables.templateType, { code: item.typeCode });
    const collectionName = input.collectionName ?? (type.mode === 'DATABASE' ? type.sourceName : undefined);
    const result = await resolvePrint(ctx, {
      collectionName: readName(ctx, collectionName),
      ids,
      printMode: 'fixed',
      templateCode: code,
    });
    return result.groups;
  }

  const rows = readData(ctx, input.data);
  if (item.typeCode) {
    const result = await resolvePrint(
      ctx,
      {
        collectionName: 'input',
        ids: rows.map((_, i) => 'input-' + (i + 1)),
        printMode: 'fixed',
        templateCode: code,
      },
      { rows, at: new Date().toISOString() },
    );
    return result.groups;
  }
  const user = printedBy(ctx);
  const system = { systemPrintedBy: user, printUserName: user, systemPrintedAt: new Date().toISOString() };
  const data = rows.map((r) => ({ ...r, ...system }));
  const required = item.requiredFields ?? legacyFields(item.template, item.extraFields ?? [])?.requiredFields;
  if (!required) fail(ctx, 400, 'Invalid print template');
  const missing = data.flatMap((r, i) => missingFields(r, required).map((key) => String(i + 1) + ' / ' + key));
  if (missing.length) detailsError(ctx, 'Missing required print fields', missing.slice(0, 20));
  const { name, category, publishedVersion, template } = item;
  return [{ code, name, category, publishedVersion, template, data, layout: await currentLayout(ctx, item.id) }];
}

async function prepare(
  ctx: Context,
  input: Record<string, any>,
  kind: string,
): Promise<Pick<RenderJob, 'groups' | 'sample'>> {
  switch (kind) {
    case 'trial': {
      // 试印与当前画板一致，接受未保存的设计，不创建模板、不改变草稿。
      const { template, category } = input;
      if (!['LABEL', 'DOCUMENT'].includes(category)) fail(ctx);
      if (readPanels(ctx, template).length !== 1) fail(ctx);
      const layout = input.layout ? readLayout(ctx, input.layout, template, true) : null;
      const data = readData(ctx, input.data);
      const copies = positiveInt(ctx, input.copies ?? 1);
      return { groups: [{ name: '', code: '', category, template, layout, data }], sample: { copies } };
    }
    case 'business': {
      if (!object(input.snapshot) || typeof input.snapshot.digest !== 'string') fail(ctx);
      if (input.data !== undefined || input.panel !== undefined || input.recordIds !== undefined) fail(ctx);
      checkCount(ctx, readIds(ctx, input.ids).length);
      const { groups } = await resolvePrint(ctx, input);
      return { groups };
    }
    case 'history': {
      const ids = readIds(ctx, input.detailIds).map((id) => positiveInt(ctx, id));
      checkCount(ctx, ids.length);
      const archive = await historySnapshots(ctx, positiveInt(ctx, input.recordId), ids);
      return { groups: reprintGroups(expandSnapshots(archive)) };
    }
    case 'published': {
      if (
        (input.recordIds === undefined) === (input.data === undefined) ||
        input.panel !== undefined ||
        input.template !== undefined ||
        input.ids !== undefined
      )
        fail(ctx);
      return { groups: await published(ctx, input) };
    }
    default:
      fail(ctx);
  }
}

export function respond(ctx: Context, job: RenderJob, result: RenderResult, id: string) {
  const { format, encoding, dpi, scope } = job.output;
  const { pages, files, warning } = result;
  const multiple = format === 'png' && pages.length > 1;
  const templates = job.groups.map(({ code, publishedVersion }) => ({ code, publishedVersion }));
  const ext = multiple && encoding === 'binary' ? 'zip' : format;
  const mimeType = fileTypes[ext];
  const base = 'print-' + id.slice(0, 8);
  ctx.set('Cache-Control', 'private, no-store');
  ctx.set('X-Content-Type-Options', 'nosniff');
  ctx.set('X-Printer-Job', id);
  ctx.set('X-Printer-Pages', String(pages.length));
  if (templates.length === 1 && templates[0].publishedVersion)
    ctx.set('X-Printer-Version', String(templates[0].publishedVersion));
  if (warning) ctx.set('X-Printer-Warning', encodeURIComponent(Array.from(warning).slice(0, 300).join('')));
  if (encoding === 'binary') {
    ctx.attachment(base + '.' + ext);
    if (format === 'html') ctx.set('Content-Security-Policy', 'sandbox; ' + htmlPolicy);
    ctx.type = mimeType;
    ctx.body = files[0];
  } else {
    ctx.body = {
      jobId: id,
      format,
      encoding,
      mimeType,
      scope,
      dpi,
      templates,
      warning,
      pageCount: pages.length,
      pages,
      files: files.map((file, i) => ({
        name: base + (multiple ? '-' + String(i + 1).padStart(4, '0') : '') + '.' + format,
        base64: file.toString('base64'),
      })),
    };
  }
}

export function renderAction(queue: RenderQueue) {
  return async function render(ctx: Context, next: Next) {
    const input = body(ctx);
    sizeCheck(ctx, input);
    const kind = input.kind ?? 'published';
    const output = readOutput(ctx, input.output);
    const timeZone = timeZoneOf(ctx, input.timeZone);
    const locale = ctx.get('X-Locale').startsWith('en') ? 'en' : 'zh';
    const controller = new AbortController();
    const cancel = () => controller.abort();
    ctx.res.once('close', cancel);
    try {
      let sources: Pick<RenderJob, 'groups' | 'sample'>;
      // 事务仅覆盖取数，排队和 Chromium 渲染都不占用业务库连接。
      if (kind === 'trial') sources = await prepare(ctx, input, kind);
      else
        await transactionProxy(ctx, async () => {
          sources = await prepare(ctx, input, kind);
        });
      const job: RenderJob = { ...sources, output, locale, timeZone };
      checkJob(ctx, job);
      const id = randomUUID();
      const start = Date.now();
      const result = await queue.enqueue(job, controller.signal);
      respond(ctx, job, result, id);
      ctx.logger?.info?.('打印文件导出', {
        jobId: id,
        userId: ctx.state.currentUser.id,
        kind,
        format: output.format,
        encoding: output.encoding,
        pages: result.pages.length,
        elapsedMs: Date.now() - start,
      });
    } catch (error) {
      if (!(error instanceof RenderFailure)) throw error;
      if (error.detail) ctx.throw(error.status, error.detail);
      fail(ctx, error.status, error.message);
    } finally {
      ctx.res.removeListener('close', cancel);
    }
    await next();
  };
}

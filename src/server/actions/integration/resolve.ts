import type { Context } from '@nocobase/actions';
import { inputCollection, type Scene } from '../../../common/integration';
import { renderLimits } from '../../../common/render';
import { denyAccess } from '../access';
import { resolvePrint, snapshotOf } from '../print';
import { readData, sizeCheck } from '../render';
import { fail, readIds, readName } from '../validation';
import type { Caller } from './auth';
import { applyLabelChoice } from '../serial';

const supported = new Set([
  'sceneCode',
  'typeCode',
  'templateCode',
  'recordIds',
  'data',
  'output',
  'snapshot',
  'timeZone',
  'revision',
  'requestId',
  'debug',
  'expectedCollection',
  'selection',
]);

export function checkInput(ctx: Context, input: Record<string, any>) {
  if (
    Object.keys(input).some((k) => !supported.has(k)) ||
    (input.data === undefined) === (input.recordIds === undefined)
  )
    fail(ctx);
  if (input.selection !== undefined && !['issue', 'render', 'submit'].includes(ctx.action.actionName))
    fail(ctx, 400, 'Serial.Choice');
  if (input.templateCode !== undefined) readName(ctx, input.templateCode);
  if (Array.isArray(input.recordIds) && input.recordIds.length > renderLimits.records)
    fail(ctx, 413, 'Export.RecordLimit');
  if (input.revision !== undefined && (!Number.isSafeInteger(input.revision) || input.revision < 1)) fail(ctx);
  if (input.output === null) fail(ctx);
  if (input.snapshot !== undefined) {
    const s = input.snapshot;
    if (
      !s ||
      typeof s.at !== 'string' ||
      !Number.isFinite(Date.parse(s.at)) ||
      new Date(s.at).toISOString() !== s.at ||
      typeof s.digest !== 'string' ||
      !/^[0-9a-f]{64}$/.test(s.digest)
    )
      fail(ctx);
  }
  if (input.data !== undefined) validateTree(ctx, input.data);
  sizeCheck(ctx, input);
}

function validateTree(ctx: Context, v: any, depth = 0) {
  if (depth > 24) fail(ctx);
  if (v && typeof v === 'object') {
    for (const name of Object.keys(v)) {
      if (
        !name ||
        name.startsWith('$') ||
        name.includes('.') ||
        ['__proto__', 'prototype', 'constructor'].includes(name)
      )
        fail(ctx);
      validateTree(ctx, v[name], depth + 1);
    }
  } else if (typeof v === 'number' && !Number.isFinite(v)) fail(ctx);
}

export async function resolveScene(
  ctx: Context,
  caller: Caller,
  scene: Scene,
  input: Record<string, any>,
  at: string,
  locking = false,
) {
  const records = input.recordIds !== undefined;
  if (input.expectedCollection !== undefined && (!records || input.expectedCollection !== inputCollection(scene)))
    fail(ctx, 409, 'SDK.Collection');
  if ((records && scene.input === 'data') || (!records && scene.input === 'records')) denyAccess(ctx);
  const rows = records ? undefined : readData(ctx, input.data);
  if (rows?.some((row) => Object.keys(row).some((k) => !scene.dataFields.includes(k))))
    fail(ctx, 400, 'SDK.DataFields');
  const ids = records ? readIds(ctx, input.recordIds) : rows.map((_, i) => 'input-' + (i + 1));
  if (ids.length > renderLimits.records) fail(ctx, 413, 'Export.RecordLimit');
  if (scene.printMode === 'manual' && !input.templateCode && ctx.action.actionName !== 'match')
    fail(ctx, 400, 'SDK.Choose');
  const request = {
    ids,
    collectionName: scene.collectionName,
    typeCode: scene.typeCode,
    printMode: scene.printMode,
    templateCode: scene.printMode === 'fixed' ? scene.templateCodes[0] : input.templateCode,
    previewBeforePrint: scene.preview,
    previewFields: scene.preview ? scene.previewFields : [],
  };
  const {
    groups,
    hits,
    choices,
    ids: targetIds,
    binding,
    serial,
  } = await resolvePrint(ctx, request, { scene, rows, at, locking });
  if (hits) return { hits, serial, choices, groups, ids: targetIds, records, snapshot: undefined, binding };
  const scope = input.output?.scope ?? scene.scope;
  if (scope === 'label') {
    if (groups.some((g) => g.category !== 'LABEL')) fail(ctx, 400, 'Export.OnlyLabel');
    for (const g of groups) g.layout = null;
  }
  sizeCheck(ctx, groups);
  const identity = JSON.stringify([
    caller.owner,
    caller.channel,
    scene.code,
    scene.revision,
    records,
    scope,
    ...(serial ? [serial] : []),
    ...(binding ? [binding] : []),
  ]);
  const snapshot = { at, digest: snapshotOf(ctx, groups, identity) };
  if (input.snapshot && input.snapshot.digest !== snapshot.digest) fail(ctx, 409, 'Print.SnapshotChanged');
  // 校验整批预览后才允许选其中一张，张号、模板和数据均由服务端重新定位。
  const selected = applyLabelChoice(ctx, groups, targetIds, serial, input.selection);
  return { ...selected, choices, snapshot, records, serial, binding };
}

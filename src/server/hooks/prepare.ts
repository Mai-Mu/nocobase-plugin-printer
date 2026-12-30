import type { Context } from '@nocobase/actions';
import type { Id, PrintType } from '../../common/contracts';
import type { HookInput, PrintData } from '../../../types/print-hooks';
import { renderLimits } from '../../common/render';
import { readPath, validPath } from '../../common/resolve';
import { detailsError, fail } from '../actions/validation';
import type { HookBinding } from '../../common/hooks';
import { printHooks, reserved } from './registry';

export function hookPlan(ctx: Context, type: PrintType, input: HookInput, sceneCode?: string) {
  const binding: HookBinding = {
    typeCode: type.code,
    mode: type.mode,
    sourceName: type.sourceName,
    input,
    ...(sceneCode && { sceneCode }),
    ...(type.beforeHook && { beforeHook: type.beforeHook }),
    ...(type.afterHook && { afterHook: type.afterHook }),
  };
  const { before, after } = printHooks(ctx).resolve(ctx, binding);
  const fields = new Set([...(before?.inputFields || []), ...(after?.inputFields || [])]);
  const generated = new Set(before?.outputFields?.map((f) => f.name));
  // 新增字段无需查询同名的业务列。覆盖既有列时，在前置依赖中显式声明原值。
  const needsSource = (path: string) =>
    !generated.has(path.split('.')[0]) || before.inputFields?.includes(path) === true;
  return {
    binding: before || after ? binding : undefined,
    before,
    inputFields: [...fields].filter(needsSource),
    needsSource,
  };
}

export function hookContext(ctx: Context, binding: HookBinding, collectionName: string) {
  const { input, typeCode, sceneCode } = binding;
  return { ctx, transaction: ctx.transaction, input, typeCode, collectionName, sceneCode };
}

function object(value: unknown): value is PrintData {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  );
}

function jsonValue(value: any, depth = 0): boolean {
  if (depth > 24) return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item) => jsonValue(item, depth + 1));
  return object(value) && Object.entries(value).every(([key, item]) => validPath(key) && jsonValue(item, depth + 1));
}

export async function prepareLabels(
  ctx: Context,
  plan: ReturnType<typeof hookPlan>,
  collectionName: string,
  ids: Id[],
  rows: PrintData[],
) {
  const { before, binding, inputFields } = plan;
  if (binding?.input === 'data') {
    const missing = inputFields.filter((key) => rows.some((r) => readPath(r, key) === undefined));
    if (missing.length) detailsError(ctx, 'Hook.MissingInput', missing);
  }
  if (!before) return rows.map((data, index) => ({ data, sourceId: ids[index], index, splitIndex: 1 }));

  // 隔离业务代码对输入对象的修改。返回的变化始终叠加在最初的授权行上。
  let inputBytes = 0;
  const records = rows.map((data, i) => {
    const json = JSON.stringify(data);
    inputBytes += Buffer.byteLength(json);
    if (inputBytes > renderLimits.inputBytes) fail(ctx, 413, 'Export.InputLimit');
    return { sourceId: ids[i], data: JSON.parse(json) };
  });
  const output = await before.handler({ ...hookContext(ctx, binding, collectionName), records });
  const invalid = () => detailsError(ctx, 'Hook.InvalidOutput', [before.code]);
  if (!Array.isArray(output)) invalid();
  if (output.length > renderLimits.records) fail(ctx, 413, 'Export.RecordLimit');
  const source = new Map(ids.map((id, index) => [String(id), index]));
  const counts = ids.map(() => 0);
  const result: { data: PrintData; sourceId: Id; index: number; splitIndex: number }[] = [];
  let bytes = 0;
  for (const item of output) {
    if (
      !object(item) ||
      (typeof item.sourceId !== 'string' && !Number.isSafeInteger(item.sourceId)) ||
      !object(item.data) ||
      !jsonValue(item.data) ||
      Object.keys(item.data).some((k) => reserved.has(k) || k.includes('.'))
    )
      invalid();
    const index = source.get(String(item.sourceId));
    if (index === undefined) detailsError(ctx, 'Hook.UnknownSource', [before.code, String(item.sourceId)]);
    const data = { ...rows[index], ...item.data };
    bytes += Buffer.byteLength(JSON.stringify(data));
    if (bytes > renderLimits.inputBytes) fail(ctx, 413, 'Export.InputLimit');
    result.push({ data, sourceId: ids[index], index, splitIndex: ++counts[index] });
  }
  const missing = ids.filter((_, i) => !counts[i]);
  if (missing.length) detailsError(ctx, 'Hook.MissingSource', [before.code, ...missing.slice(0, 20).map(String)]);
  return result;
}

import type { Context } from '@nocobase/actions';
import type { AfterPrintHook, BeforePrintHook, HookDefinition } from '../../../types/print-hooks';
import type { HookBinding, HookCatalog, HookSource } from '../../common/hooks';
import { supportsType } from '../../common/hooks';
import { validPath } from '../../common/resolve';
import { detailsError } from '../actions/validation';

export const reserved = new Set(['id', 'systemPrintedBy', 'systemPrintedAt', 'printUserName', 'printPage']);
const named = (v: unknown): v is string =>
  typeof v === 'string' && Boolean(v.trim()) && v === v.trim() && v.length <= 120;
const path = (v: unknown) => validPath(v) && v.length <= 255 && !/[\s$[\]:]/.test(v);
const fieldTypes = new Set(['string', 'number', 'integer', 'boolean', 'date', 'datetime']);

function validate(hook: BeforePrintHook | AfterPrintHook) {
  if (
    !named(hook?.code) ||
    !/^[a-zA-Z0-9_.-]+$/.test(hook.code) ||
    !named(hook.name) ||
    typeof hook.handler !== 'function'
  )
    throw new Error('打印 Hook 必须提供有效的编码、名称和处理函数');
  const invalid = () => {
    throw new Error('打印 Hook 的字段或适用范围无效 ' + hook.code);
  };
  for (const list of [hook.inputs, hook.collections, hook.models, hook.inputFields]) {
    if (list !== undefined && (!Array.isArray(list) || new Set(list).size !== list.length)) invalid();
  }
  if (hook.inputs && (!hook.inputs.length || hook.inputs.some((v) => !['records', 'data'].includes(v)))) invalid();
  for (const names of [hook.collections, hook.models]) {
    if (names && (!names.length || !names.every(named))) invalid();
  }
  if (hook.inputFields && !hook.inputFields.every(path)) invalid();
  if ('outputFields' in hook && hook.outputFields !== undefined) {
    if (!Array.isArray(hook.outputFields)) invalid();
    const seen = new Set<string>();
    for (const f of hook.outputFields) {
      if (
        !path(f?.name) ||
        f.name.includes('.') ||
        reserved.has(f.name) ||
        seen.has(f.name) ||
        !named(f.title) ||
        (f.type !== undefined && !fieldTypes.has(f.type))
      )
        invalid();
      seen.add(f.name);
    }
  }
}

function metadata(hook: BeforePrintHook | AfterPrintHook) {
  const { code, name, inputs, inputFields, collections, models } = hook;
  return {
    code,
    name,
    inputs: inputs?.slice() ?? ['records' as const],
    inputFields: inputFields?.slice() ?? [],
    collections: collections?.slice(),
    models: models?.slice(),
    ...('outputFields' in hook && {
      outputFields: hook.outputFields?.map(({ name, title, type }) => ({ name, title, type })),
    }),
  };
}

// 生命周期随应用实例。卸载时只能撤销本次注册，过期的清理函数不能清掉后来注册的同名处理器。
export class PrintHookRegistry {
  private readonly before = new Map<string, BeforePrintHook>();
  private readonly after = new Map<string, AfterPrintHook>();

  private register<T extends BeforePrintHook | AfterPrintHook>(map: Map<string, T>, hook: T) {
    validate(hook);
    if (map.has(hook.code)) throw new Error('打印 Hook 重复注册 ' + hook.code);
    const entry = { ...metadata(hook), handler: hook.handler } as T;
    map.set(entry.code, entry);
    return () => {
      if (map.get(entry.code) === entry) map.delete(entry.code);
    };
  }

  registerBefore(hook: BeforePrintHook) {
    return this.register(this.before, hook);
  }

  registerAfter(hook: AfterPrintHook) {
    return this.register(this.after, hook);
  }

  catalog(): HookCatalog {
    return { before: [...this.before.values()].map(metadata), after: [...this.after.values()].map(metadata) };
  }

  resolve(ctx: Context, binding: HookSource & Partial<HookBinding>) {
    const check = <T extends HookDefinition>(map: Map<string, T>, code?: string) => {
      if (!code) return;
      const hook = map.get(code);
      if (!hook) detailsError(ctx, 'Hook.Unavailable', [code]);
      if (!supportsType(hook, binding)) detailsError(ctx, 'Hook.Scope', [code, binding.sourceName]);
      if (binding.input && !hook.inputs.includes(binding.input)) detailsError(ctx, 'Hook.Input', [code, binding.input]);
      return hook;
    };
    return { before: check(this.before, binding.beforeHook), after: check(this.after, binding.afterHook) };
  }
}

export function printHooks(ctx: Context): PrintHookRegistry {
  return ctx.app.pm.get('@orchisky/plugin-printer').printHooks;
}

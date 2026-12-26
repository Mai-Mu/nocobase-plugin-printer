import type { Context } from '@nocobase/actions';

export function fail(ctx: Context, status = 400, key = 'Invalid printer parameters'): never {
  if (['printerSdk', 'printerApi'].includes(ctx.action?.resourceName)) {
    ctx.set('X-Printer-Error', key.replace(/[^a-zA-Z0-9._-]+/g, '_'));
  }
  return ctx.throw(status, ctx.t(key, { ns: '@orchisky/plugin-printer' }));
}

function record(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function positiveInt(ctx: Context, value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) fail(ctx);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) fail(ctx);
  return number;
}

export function readName(ctx: Context, name: unknown) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) fail(ctx);
  return name.trim();
}

// 兼容业务系统外层对象与字符串形式的 template，校验时不修改用户原始 JSON。
export function readPanels(ctx: Context, source: unknown) {
  const invalid = () => fail(ctx, 400, 'Invalid print template');
  if (!record(source)) return invalid();
  let value = Array.isArray(source.panels) ? source : source.template;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return invalid();
    }
  }
  const panels = value?.panels;
  const dimension = (n: unknown) =>
    (typeof n === 'string' || typeof n === 'number') && Number.isFinite(Number(n)) && Number(n) > 0;
  if (!Array.isArray(panels) || !panels.length) return invalid();
  for (const panel of panels) {
    if (!record(panel) || !dimension(panel.width) || !dimension(panel.height) || !Array.isArray(panel.printElements)) {
      return invalid();
    }
    if (!panel.printElements.every((element) => record(element) && record(element.options))) return invalid();
  }
  return panels;
}

export function readLayout(ctx: Context, value: unknown, source: unknown, allPanels = false) {
  const invalid = () => fail(ctx, 400, 'Invalid print layout');
  if (!record(value)) return invalid();
  const { layoutVersion, enabled, x, y, width, height, leftMargin, horizontalGap, offsetX, offsetY } = value;
  if (
    layoutVersion !== 2 ||
    typeof enabled !== 'boolean' ||
    ![x, y, x * y].every(Number.isSafeInteger) ||
    x < 1 ||
    y < 1 ||
    ![width, height, leftMargin, horizontalGap, offsetX, offsetY].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    leftMargin < 0 ||
    horizontalGap < 0
  )
    return invalid();
  if (enabled) {
    const index = ctx.action.params.values.panelIndex ?? 0;
    if (!Number.isSafeInteger(index) || index < 0) return invalid();
    const panels = readPanels(ctx, source);
    if (!allPanels && !panels[index]) return invalid();
    for (const panel of allPanels ? panels : [panels[index]]) {
      const used = leftMargin + Number(panel.width) * x + horizontalGap * (x - 1);
      if (used - width > 1e-7 || Number(panel.height) * y - height > 1e-7) fail(ctx, 400, 'Release.LayoutMismatch');
    }
  }
  return { layoutVersion, enabled, x, y, width, height, leftMargin, horizontalGap, offsetX, offsetY };
}

export const options = (ctx: Context) => ({ context: ctx, transaction: ctx.transaction });

export function body(ctx: Context) {
  const { values } = ctx.action.params;
  if (ctx.method !== 'POST' || !record(values)) fail(ctx);
  return values;
}

export function pathName(ctx: Context, value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 255 ||
    value
      .split('.')
      .some((name) => !name || /[\s$[\]:]/.test(name) || ['__proto__', 'prototype', 'constructor'].includes(name))
  )
    fail(ctx);
  return value;
}

export function stringList(ctx: Context, values: unknown) {
  if (!Array.isArray(values)) fail(ctx);
  return [...new Set(values.map((v) => pathName(ctx, v)))];
}

export function readIds(ctx: Context, values: unknown) {
  if (!Array.isArray(values) || !values.length) fail(ctx);
  const seen = new Map<string, string | number>();
  for (const id of values) {
    if (typeof id === 'string' ? !id.trim() || id.length > 255 : !Number.isSafeInteger(id)) fail(ctx);
    if (!seen.has(String(id))) seen.set(String(id), id);
  }
  return [...seen.values()];
}

export function invalidSource(ctx: Context): never {
  return fail(ctx, 400, 'Invalid printer source');
}

export function inUse(ctx: Context): never {
  return fail(ctx, 409, 'Printer configuration in use');
}

export function duplicate(ctx: Context): never {
  return fail(ctx, 409, 'Duplicate printer configuration');
}

export function detailsError(ctx: Context, key: string, details: string[]): never {
  if (['printerSdk', 'printerApi'].includes(ctx.action?.resourceName))
    ctx.set('X-Printer-Error', key.replace(/ /g, '_'));
  const message = ctx.t(key, { ns: '@orchisky/plugin-printer' });
  return ctx.throw(400, message + '：' + details.join('、'));
}

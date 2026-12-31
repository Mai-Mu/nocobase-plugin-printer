export interface Paper {
  width: number;
  height: number;
}

export interface Layout extends Paper {
  layoutVersion: 2;
  enabled: boolean;
  x: number;
  y: number;
  leftMargin: number;
  horizontalGap: number;
  offsetX: number;
  offsetY: number;
}

export interface Box extends Paper {
  left: number;
  top: number;
}

export type Translate = (key: string, values?: Record<string, unknown>) => string;
export type PrintMode = 'trial' | 'batch' | 'join';
export type Row = Record<string, unknown>;

const epsilon = 1e-7;
export const mm = (n: number) => Number(n.toFixed(3));

export function defaults({ width, height }: Paper): Layout {
  const mini = width === 5 && height === 5;
  return {
    layoutVersion: 2,
    enabled: false,
    x: mini ? 5 : 1,
    y: 1,
    width: mini ? 35 : width,
    height,
    leftMargin: mini ? 1 : 0,
    horizontalGap: mini ? 2 : 0,
    offsetX: 0,
    offsetY: 0,
  };
}

// 兼容旧版 offset（左右等量留边）。只清理输入显示的浮点尾数，排版过程中不逐列取整。
export function loadLayout(label: Paper, saved?: Partial<Layout> & { offset?: number }): Layout {
  const result = defaults(label);
  if (!saved) return result;
  for (const key of ['x', 'y', 'width', 'height', 'leftMargin', 'horizontalGap', 'offsetX', 'offsetY'] as const) {
    if (saved[key] != null) result[key] = Number(saved[key]);
  }
  result.enabled = saved.enabled === true;
  if (!saved.layoutVersion && saved.x && saved.y && saved.width && saved.height) {
    const offset = Number(saved.offset ?? 0);
    const pitch = (result.width - 2 * offset) / result.x;
    result.leftMargin = Number((offset + (pitch - label.width) / 2).toPrecision(14));
    result.horizontalGap = result.x === 1 ? 0 : Number((pitch - label.width).toPrecision(14));
  }
  return result;
}

export function planSheet(label: Paper, saved: Layout, t: Translate) {
  // 普通打印完全忽略拼版纸型和补偿，即使保存过五列预设。
  const options = saved.enabled
    ? saved
    : { ...label, x: 1, y: 1, leftMargin: 0, horizontalGap: 0, offsetX: 0, offsetY: 0 };
  const { x, y, width, height, leftMargin, horizontalGap, offsetX, offsetY } = options;
  if (![x, y, x * y].every(Number.isSafeInteger) || x < 1 || y < 1) throw new Error(t('Print.InvalidGrid'));
  if (![width, height, label.width, label.height].every((n) => Number.isFinite(n) && n > 0)) {
    throw new Error(t('Print.InvalidSize'));
  }
  if (![leftMargin, horizontalGap, offsetX, offsetY].every(Number.isFinite) || leftMargin < 0 || horizontalGap < 0) {
    throw new Error(t('Print.InvalidMargin'));
  }
  const used = leftMargin + x * label.width + (x - 1) * horizontalGap;
  if (used - width > epsilon) throw new Error(t('Print.WidthRequired') + ' ' + mm(used) + ' mm');
  const rowHeight = height / y;
  if (label.height - rowHeight > epsilon)
    throw new Error(t('Print.HeightRequired') + ' ' + mm(label.height * y) + ' mm');
  const pitch = label.width + horizontalGap;
  const capacity = x * y;
  return {
    ...options,
    joined: saved.enabled,
    pitch,
    rightMargin: Math.max(0, width - used),
    capacity,
    position(index: number) {
      const i = index % capacity;
      const col = i % x;
      const row = Math.floor(i / x);
      return {
        page: Math.floor(index / capacity),
        row,
        col,
        left: leftMargin + col * pitch + offsetX,
        top: row * rowHeight + (rowHeight - label.height) / 2 + offsetY,
      };
    },
  };
}

export type Plan = ReturnType<typeof planSheet>;

export function printJob(plan: Plan, mode: PrintMode, rows: Row[], copies: number, t: Translate) {
  // 拼版设置用首条填满一页。试印和正式输出保留选定的完整记录顺序。
  const records = mode === 'join' || (mode === 'trial' && !rows.length) ? [rows[0] ?? {}] : rows;
  if (!records.length) throw new Error(t('Print.NoData'));
  const count = mode === 'join' ? plan.capacity : records.length * copies;
  if (!Number.isSafeInteger(copies) || copies < 1 || !Number.isSafeInteger(count)) {
    throw new Error(t('Print.InvalidQuantity'));
  }
  return {
    plan,
    rows: records,
    count,
    pages: Math.ceil(count / plan.capacity),
    guides: mode === 'join' && plan.joined,
  };
}

export type Job = ReturnType<typeof printJob> & { documents?: { row: Row; subpage: number }[] };

export function pageRange({ plan, count }: Job, page: number) {
  const start = page * plan.capacity;
  return { start, end: Math.min(count, start + plan.capacity) };
}

export function overflow(box: Box, sheet: Paper, tolerance = epsilon) {
  const distances: [string, number][] = [
    ['Print.Left', -box.left],
    ['Print.Top', -box.top],
    ['Print.Right', box.left + box.width - sheet.width],
    ['Print.Bottom', box.top + box.height - sheet.height],
  ];
  return distances.filter(([, distance]) => distance > tolerance);
}

export function overlaps(a: Box, b: Box, tolerance = epsilon) {
  return (
    Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > tolerance &&
    Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > tolerance
  );
}

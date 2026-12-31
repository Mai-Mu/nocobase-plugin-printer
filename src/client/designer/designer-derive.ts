import type { Item, Board } from '../../common/design-model';
export type { Item };
export type Panel = Board;
let serial = 0;
export const itemId = () => 'e' + Date.now().toString(36) + '_' + (++serial).toString(36);

export const ptPerMm = 72 / 25.4;
export const pxPerPt = 96 / 72;
export const zoomLimit = (n: number) => Math.min(50, Math.max(0.25, Math.round(n * 100) / 100));
export const round = (n: number) => Number(n.toFixed(2));
export const names = {
  text: '文本',
  image: '图片',
  longText: '长文',
  table: '表格',
  emptyTable: '空白表格',
  html: 'HTML',
  customText: '自定义',
  hline: '横线',
  vline: '竖线',
  rect: '矩形',
  oval: '椭圆',
  barcode: '条形码',
  qrcode: '二维码',
};
export type Kind = keyof typeof names;
export const kinds = Object.keys(names) as Kind[];

export function kindOf(item: Item): Kind {
  return item.type as Kind;
}

export function geometry({ options: o }: Item) {
  return {
    left: Number(o.left) || 0,
    top: Number(o.top) || 0,
    width: Math.max(0.01, Number(o.width) || 1),
    height: Math.max(0.01, Number(o.height) || 1),
  };
}

export function positionFixed({ options }: Item) {
  return options.fixed === true;
}

export function ratioLocked(item: Item): boolean {
  return item.options.widthHeightSync ?? kindOf(item) === 'qrcode';
}

export function newItem(panel: Panel, kind: Kind, title: string, position?: { left: number; top: number }): Item {
  const w = Number(panel.width) * ptPerMm;
  const h = Number(panel.height) * ptPerMm;
  const code = kind === 'barcode' || kind === 'qrcode';
  const table = kind === 'table' || kind === 'emptyTable';
  const line = kind === 'hline' || kind === 'vline';
  const side = Math.min(48, w * 0.92, h * 0.92);
  const width = round(
    kind === 'vline' ? 0.75 : kind === 'qrcode' || kind === 'image' ? side : Math.min(w * 0.92, table ? 180 : 86),
  );
  const height = round(
    kind === 'hline'
      ? 0.75
      : kind === 'qrcode' || kind === 'image'
        ? side
        : Math.min(h * 0.92, kind === 'text' || kind === 'customText' ? 14 : line ? 60 : 36),
  );
  const options: Item['options'] = {
    title,
    width,
    height,
    left: round(Math.max(0, Math.min(w - width, position?.left ?? (w - width) / 2))),
    top: round(Math.max(0, Math.min(h - height, position?.top ?? (h - height) / 2))),
  };
  if (line || kind === 'rect' || kind === 'oval') options.borderWidth = 0.75;
  else if (code)
    Object.assign(options, {
      hideTitle: true,
      autoHideCodeTitle: true,
      ...(kind === 'qrcode' && { widthHeightSync: true }),
      testData: kind === 'qrcode' ? 'DEMO-QR' : '123456789',
    });
  else Object.assign(options, { fontSize: Math.min(9, Math.floor(height * 0.65)) || 1 });
  if (kind === 'html') options.content = title;
  if (table) {
    options.columns = [
      [
        { field: 'id', title: 'ID', autoTitle: 'ID' },
        { field: 'name', title, autoTitle: title },
      ],
    ];
    options.testData = '[{"id":1,"name":"Demo"}]';
  }
  return { id: itemId(), type: kind, options };
}

// 只修改本次输入的键，导入时的高精度坐标和业务扩展保留原值。
export function patchItem(item: Item, patch: Item['options']): Item {
  const options = { ...item.options, ...patch };
  for (const key of Object.keys(patch)) if (patch[key] === undefined) delete options[key];
  // 普通文本通常只有一行高，切换成码图时沿用新建码图的隐藏码值设置。
  // 仅撤销自动设置的隐藏标记，用户明确选择的显示方式不受影响。
  if ('hideTitle' in patch) delete options.autoHideCodeTitle;
  else if ('textType' in patch) {
    if (['barcode', 'qrcode'].includes(patch.textType)) {
      if (options.hideTitle == null && !['barcode', 'qrcode'].includes(kindOf(item))) {
        options.hideTitle = true;
        options.autoHideCodeTitle = true;
      }
    } else if (options.autoHideCodeTitle) {
      delete options.hideTitle;
      delete options.autoHideCodeTitle;
    }
  }
  const type = patch.textType || item.type;
  delete options.textType;
  // 仅切换成二维码或重新上锁时收成正方形，打开历史矩形码框时不改版面。
  if (type === 'qrcode' && options.widthHeightSync !== false && (item.type !== type || patch.widthHeightSync)) {
    const side = Math.min(options.width, options.height);
    if (side > 0) options.width = options.height = side;
  }
  return { ...item, type, options };
}

// 拖拽和属性输入共用一套尺寸规则。二维码锁定为正方形，其他组件保持原比例。
export function resizeItem(item: Item, width?: number, height?: number): Item {
  if (width == null && height == null) return item;
  const patch: Item['options'] = {};
  if (width != null) patch.width = width;
  if (height != null) patch.height = height;
  if (ratioLocked(item)) {
    const b = geometry(item);
    if (kindOf(item) === 'qrcode') {
      const byHeight = height != null && (width == null || Math.abs(height - b.height) > Math.abs(width - b.width));
      patch.width = patch.height = byHeight ? height : width;
    } else if (width != null) patch.height = Math.max(0.01, round((b.height * width) / b.width));
    else patch.width = Math.max(0.01, round((b.width * height) / b.height));
  }
  return patchItem(item, patch);
}

export function dragDelta(dx: number, dy: number, zoom: number) {
  if (Math.hypot(dx, dy) < 3) return null;
  const step = (distance: number) => Math.round((distance * 10) / (pxPerPt * zoom)) / 10;
  const x = step(dx);
  const y = step(dy);
  return x || y ? { x, y } : null;
}

export function shift(item: Item, dx: number, dy: number, resize = false): Item {
  if (!resize && positionFixed(item)) return item;
  const b = geometry(item);
  const o = item.options;
  if (resize) {
    return resizeItem(
      item,
      dx ? Math.max(0.1, round(b.width + dx)) : undefined,
      dy ? Math.max(0.1, round(b.height + dy)) : undefined,
    );
  }
  const patch: Item['options'] = {};
  if (dx && o.axis !== 'y') patch.left = Number((b.left + dx).toFixed(10));
  if (dy && o.axis !== 'x') patch.top = Number((b.top + dy).toFixed(10));
  return Object.keys(patch).length ? patchItem(item, patch) : item;
}

export const alignment = {
  left: '左对齐',
  center: '水平居中',
  right: '右对齐',
  top: '顶端对齐',
  middle: '垂直居中',
  bottom: '底端对齐',
  distributeX: '横向分布',
  distributeY: '纵向分布',
  spaceX: '水平间距',
  spaceY: '垂直间距',
};
export type Align = keyof typeof alignment;

export function arrange(items: Item[], ids: number[], mode: Align, spacing: number) {
  if (ids.length < 2) return items;
  const axis = ['top', 'middle', 'bottom', 'spaceY', 'distributeY'].includes(mode) ? 'top' : 'left';
  const size = axis === 'left' ? 'width' : 'height';
  const parts = ids.map((index) => ({ index, ...geometry(items[index]) })).sort((a, b) => a[axis] - b[axis]);
  const min = parts[0][axis];
  const max = Math.max(...parts.map((p) => p[axis] + p[size]));
  const gap = mode.startsWith('space')
    ? spacing
    : (max - min - parts.reduce((n, p) => n + p[size], 0)) / (ids.length - 1);
  const output = items.slice();
  let cursor = min;
  for (const p of parts) {
    const target =
      mode === axis
        ? min
        : mode === 'right' || mode === 'bottom'
          ? max - p[size]
          : mode === 'center' || mode === 'middle'
            ? (min + max - p[size]) / 2
            : cursor;
    if (!positionFixed(items[p.index]) && target !== p[axis]) {
      output[p.index] = patchItem(items[p.index], { [axis]: round(target) });
    }
    cursor += p[size] + gap;
  }
  return output;
}

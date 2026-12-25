export interface PublishedDesign {
  publishedVersion: number;
  note: string;
  publishedBy: string;
  createdAt: string;
  template?: any;
}

// 业务封装字段与拼版独立更新。只比较交给 HiPrint 的版式，保留画板、元素与明细列顺序。
function design(source: any) {
  if (!source || Array.isArray(source.panels) || !Object.prototype.hasOwnProperty.call(source, 'template'))
    return source;
  if (typeof source.template !== 'string') return source.template;
  try {
    return JSON.parse(source.template);
  } catch {
    return source.template;
  }
}

function canonical(source: any) {
  return JSON.stringify(design(source), (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

export function sameDesign(left: any, right: any) {
  return left === right || canonical(left) === canonical(right);
}

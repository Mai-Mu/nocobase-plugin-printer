import { openDesign, saveDesign } from './design-model';
import { isV1 } from './template-protocol';

export interface PublishedDesign {
  publishedVersion: number;
  note: string;
  publishedBy: string;
  createdAt: string;
  template?: any;
}

// 忽略对象键顺序。标签、明细和元素的数组顺序会影响成品，必须保留。
export function stableJson(source: unknown) {
  return JSON.stringify(source, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

// 手工输入的简写、缺省坐标和设计器补全的默认值都以相同的编辑模型比较。
export function sameDesign(left: unknown, right: unknown) {
  if (left === right || stableJson(left) === stableJson(right)) return true;
  if (!isV1(left) || !isV1(right)) return false;
  try {
    return stableJson(saveDesign(openDesign(left))) === stableJson(saveDesign(openDesign(right)));
  } catch {
    return false;
  }
}

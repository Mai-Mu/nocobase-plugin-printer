import { extractFields } from '../common/resolve';

// 历史快照原样保存。没有有效 V1 结构时不推断取数字段，禁止生成错误的空依赖。
export function legacyFields(source: unknown, extraFields: string[]) {
  try {
    return extractFields(source, extraFields);
  } catch {
    return null;
  }
}

import { extractFields } from '../common/resolve';

// 旧版只校验了画板几何和元素结构，内部格式串不一定能解析。坏模板仍允许打开、修复及导出。
// 升级阶段不写入错误的空依赖，后续保存与打印必须重新严格校验。
export function legacyFields(source: unknown, extraFields: string[]) {
  try {
    return extractFields(source, extraFields);
  } catch {
    return null;
  }
}

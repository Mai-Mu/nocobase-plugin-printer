import type { MappingDetail } from './contracts';

// 只读取自有属性。字段路径由模板作者提供，禁止沿原型链读取或赋值。
export function validPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    path
      .split('.')
      .every((key) => key && !key.startsWith('$') && !['constructor', 'prototype', '__proto__'].includes(key))
  );
}
const own = (row: any, key: string) => row != null && Object.prototype.hasOwnProperty.call(row, key);
export function readPath(row: any, path: string): any {
  if (!validPath(path)) return undefined;
  if (own(row, path)) return row[path];
  const read = (item: any, keys: string[]): any => {
    if (!keys.length) return item;
    const [key, ...tail] = keys;
    if (Array.isArray(item) && !/^\d+$/.test(key)) return item.map((child) => read(child, keys));
    return own(item, key) ? read(item[key], tail) : undefined;
  };
  return read(row, path.split('.'));
}

// 设计、试印和服务端取数共用这条规则。只有非空拼接接管原字段，错误的 JSON 不可静默回退。
export function readFormatParts({ dataType, format }: Record<string, any>): Record<string, any>[] {
  if (dataType !== 'format' || format == null || (typeof format === 'string' && !format.trim())) return [];
  const parts = typeof format === 'string' ? JSON.parse(format) : format;
  if (!Array.isArray(parts) || !parts.every((part) => part?.type === 'field' || part?.type === 'string')) {
    throw new TypeError('Use field or string entries in field expressions');
  }
  return parts;
}

export function extractFields(source: any, extraFields: string[] = []) {
  const fields = new Set<string>(),
    required = new Set<string>();
  const add = (path: any, mandatory?: boolean) => {
    if (!validPath(path)) return;
    fields.add(path);
    if (mandatory) required.add(path);
  };
  const raw = source?.panels ? source : (source?.template ?? source);
  const template = typeof raw === 'string' ? JSON.parse(raw) : raw;
  for (const panel of template?.panels ?? [])
    for (const item of panel.printElements ?? []) {
      const o = item.options ?? {};
      const field = o.field || item.printElementType?.field;
      const type = item.printElementType?.type || item.tid?.replace(/^defaultModule\./, '');
      if (['emptyTable', 'table'].includes(type)) {
        if (!validPath(field)) continue;
        add(field, o.required);
        for (const col of (o.columns ?? item.printElementType?.columns ?? []).flat()) {
          if (col?.field && col.checked !== false) add(field + '.' + col.field, col.required);
        }
      } else {
        const parts = readFormatParts(o);
        if (!parts.length) add(field, o.required);
        for (const part of parts) if (part.type === 'field') add(part.field, part.required ?? o.required);
      }
    }
  for (const f of extraFields ?? []) add(f);
  return { templateFields: [...fields], requiredFields: [...required] };
}

export function missingFields(row: any, requiredFields: string[] = []) {
  const missing = (v: any): boolean =>
    v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && (!v.length || v.some(missing)));
  return requiredFields.filter((path) => missing(readPath(row, path)));
}

// 优先精确映射，其次使用最长的关联路径前缀。
export function sourcePath(path: string, details: MappingDetail[] = []) {
  const match = details
    .filter((d) => d.modelField === path || path.startsWith(d.modelField + '.'))
    .sort((a, b) => b.modelField.length - a.modelField.length)[0];
  return match ? match.collectionField + path.slice(match.modelField.length) : path;
}

export function mapRecord(row: any, details: MappingDetail[] = []) {
  // 读原始行、另建结果对象，同一数据字段允许多次引用。数组明细按行对齐，不能将列数组平铺在主记录。
  if (!details.length) return { ...row };
  const clone = (v: any): any =>
    v && typeof v === 'object' ? (Array.isArray(v) ? v.map(clone) : v instanceof Date ? v : { ...v }) : v;
  const out = { ...row };
  for (const { modelField, collectionField } of [...details].sort(
    (a, b) => a.modelField.split('.').length - b.modelField.split('.').length,
  )) {
    if (!validPath(modelField) || !validPath(collectionField)) continue;
    const value = readPath(row, collectionField);
    if (value === undefined) continue;
    const put = (parent: any, keys: string[], v: any) => {
      const [key, ...tail] = keys;
      if (!tail.length) {
        parent[key] = clone(v);
        return;
      }
      const prior = own(parent, key) ? parent[key] : null;
      const object = (val: any) => (val && typeof val === 'object' && !Array.isArray(val) ? { ...val } : {});
      if (Array.isArray(v)) {
        parent[key] = v.map((part, i) => {
          const child = object(prior?.[i]);
          put(child, tail, part);
          return child;
        });
      } else {
        parent[key] = object(prior);
        put(parent[key], tail, v);
      }
    };
    put(out, modelField.split('.'), value);
  }
  return out;
}

type FilterLeaf = (path: string, operator: string, input: any) => boolean;
function visitRules(filter: any, leaf: FilterLeaf, prefix = ''): boolean {
  if (filter == null) return true;
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return false;
  return Object.entries(filter).every(([key, v]) => {
    if (key === '$and' || key === '$or') {
      if (!Array.isArray(v)) return false;
      if (!v.length) return true;
      return key === '$or' ? v.some((x) => visitRules(x, leaf, prefix)) : v.every((x) => visitRules(x, leaf, prefix));
    }
    if (key.startsWith('$')) return validPath(prefix) && leaf(prefix, key, v);
    if (!validPath(key)) return false;
    const path = prefix ? prefix + '.' + key : key;
    return v !== null && typeof v === 'object' ? visitRules(v, leaf, path) : leaf(path, '$eq', v);
  });
}

export function ruleFields(rules: any): string[] {
  const result = new Set<string>();
  // 遍历所有分支，避免或条件提前返回时漏掉需要预加载的关联字段。
  function collect(value: any, prefix = '') {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === '$and' || key === '$or') {
        if (Array.isArray(child)) child.forEach((c) => collect(c, prefix));
      } else if (key.startsWith('$')) {
        if (validPath(prefix)) result.add(prefix);
      } else if (validPath(key)) {
        const path = prefix ? prefix + '.' + key : key;
        if (child != null && typeof child === 'object') collect(child, path);
        else result.add(path);
      }
    }
  }
  collect(rules);
  return [...result];
}

export function matches(row: any, rules: any): boolean {
  return visitRules(rules, (path, op, value) => {
    const test = (v: any): boolean => {
      const empty = v == null || v === '' || (Array.isArray(v) && !v.length);
      if (op === '$empty' || op === '$notEmpty') return (op === '$empty' ? empty : !empty) !== (value === false);
      if (Array.isArray(v)) return v.some(test);
      const eq = (right: any) =>
        v === right || (v != null && right != null && typeof v !== 'object' && String(v) === String(right));
      const s = String(v ?? ''),
        key = String(value ?? '');
      switch (op) {
        case '$eq':
          return eq(value);
        case '$ne':
          return !eq(value);
        case '$includes':
        case '$like':
          return s.includes(key);
        case '$notIncludes':
        case '$notLike':
          return !s.includes(key);
        case '$startsWith':
          return s.startsWith(key);
        case '$endsWith':
          return s.endsWith(key);
        case '$lt':
          return !empty && v < value;
        case '$lte':
          return !empty && v <= value;
        case '$gt':
          return !empty && v > value;
        case '$gte':
          return !empty && v >= value;
        case '$in':
        case '$anyOf':
          return Array.isArray(value) && value.some(eq);
        case '$notIn':
        case '$noneOf':
          return Array.isArray(value) && !value.some(eq);
        default:
          return false;
      }
    };
    return test(readPath(row, path));
  });
}

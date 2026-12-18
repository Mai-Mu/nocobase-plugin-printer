import { validPath } from '../../common/resolve';

export type Value = string | number | boolean;
export type Criterion = { path: string; op: string; value?: Value | Value[] };
export type RuleGroup = { join: '$and' | '$or'; rows: (Criterion | RuleGroup)[] };

export const multi = (op: string) => ['$in', '$notIn', '$anyOf', '$noneOf'].includes(op);
export const noValue = (op: string) => op === '$empty' || op === '$notEmpty';
export const blankRule = (): Criterion => ({ path: '', op: '$in', value: [] });

// 老版筛选器将关联字段和分组嵌套保存。只有编辑规则时才重新编码，保留原来的与/或层级。
export function unpackRules(raw: Record<string, any> = {}): RuleGroup {
  function visit(input: any, path: string): Criterion | RuleGroup {
    if (!input || typeof input !== 'object') return { path, op: '$eq', value: input };
    const entries = Object.entries(input);
    const rows = entries.map(([key, value]): Criterion | RuleGroup => {
      if (key === '$and' || key === '$or') {
        return { join: key, rows: (Array.isArray(value) ? value : []).map((child) => visit(child, path)) };
      }
      if (key.startsWith('$')) return { path, op: key, value: value as Criterion['value'] };
      return visit(value, path ? path + '.' + key : key);
    });
    return rows.length === 1 ? rows[0] : { join: '$and', rows };
  }
  const node = visit(raw, '');
  return 'rows' in node ? node : { join: '$and', rows: [node] };
}

export function packRules(group: RuleGroup): Record<string, any> {
  return {
    [group.join]: group.rows.map((row) => ('rows' in row ? packRules(row) : { [row.path]: { [row.op]: row.value } })),
  };
}

export function completeRules(group: RuleGroup): boolean {
  return group.rows.every((row) => {
    if ('rows' in row) return row.rows.length > 0 && completeRules(row);
    if (!validPath(row.path) || !row.op) return false;
    if (noValue(row.op)) return true;
    if (multi(row.op)) return Array.isArray(row.value) && row.value.length > 0;
    return row.value != null && row.value !== '';
  });
}

export function changeOperator(row: Criterion, op: string): Criterion {
  const values = ([] as Value[]).concat(row.value ?? []).filter((v) => v !== '');
  const keep = noValue(row.op) ? [] : values;
  return { ...row, op, value: noValue(op) ? true : multi(op) ? keep : keep[0] };
}

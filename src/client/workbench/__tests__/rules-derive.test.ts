import { describe, expect, it } from 'vitest';
import { matches, ruleFields } from '../../../common/resolve';
import { blankRule, changeOperator, completeRules, packRules, unpackRules } from '../rules-derive';

describe('适用规则', () => {
  it('旧条件分组和关联过滤转成适用规则后不改变命中结果', () => {
    const raw = {
      $and: [{ sku: { code: { $in: ['01', '02'] } } }, { $or: [{ qty: { $gt: 2 } }, { name: { $includes: 'A' } }] }],
    };
    const rules = packRules(unpackRules(raw));
    expect(ruleFields(rules)).toEqual(['sku.code', 'qty', 'name']);
    for (const row of [
      { sku: { code: '01' }, qty: 3 },
      { sku: { code: '02' }, name: 'AB' },
      { sku: { code: '01' }, qty: 1 },
      { sku: { code: '1' }, qty: 8 },
    ]) {
      expect(matches(row, rules)).toBe(matches(row, raw));
    }
    expect(matches({ sku: { code: '1' }, qty: 8 }, rules)).toBe(false);
  });
  it('空条件匹配全部，未配置的新增行和未选值不允许保存，零和否是有效值', () => {
    expect(completeRules(unpackRules({ $and: [] }))).toBe(true);
    expect(completeRules({ join: '$and', rows: [blankRule()] })).toBe(false);
    expect(completeRules(unpackRules({ qty: { $in: [] } }))).toBe(false);
    expect(completeRules(unpackRules({ qty: { $eq: 0 }, flag: { $eq: false } }))).toBe(true);
    expect(changeOperator({ path: 'flag', op: '$eq', value: false }, '$in').value).toEqual([false]);
  });
});

import { describe, expect, it } from 'vitest';
import type { Settings } from '../../../common/contracts';
import { catalogRows } from '../catalog-derive';

const settings: Settings = {
  templates: [{ name: '订单标签', code: 'A', enabled: false, typeCode: 'SKU' }],
  types: [
    { name: '物料', code: 'SKU', mode: 'DATABASE', sourceName: 'sku' },
    { name: '订单', code: 'ORDER', mode: 'MODEL', sourceName: 'model' },
  ],
  models: [{ name: '订单', code: 'model', fields: [{ title: '料号', path: 'line.sku', type: 'string' }] }],
  mappings: [
    { name: '入库', code: 'in', typeCode: 'ORDER', collectionName: 'stockIn', details: [] },
    { name: '出库', code: 'out', typeCode: 'ORDER', collectionName: 'stockOut', details: [] },
  ],
};

describe('打印配置筛选', () => {
  it('打印类型按取数模式、名称或编码、模板关联组合筛选，停用模板仍算关联', () => {
    expect(catalogRows(settings, 'type', { mode: 'DATABASE', search: ' sku ', binding: 'linked' })).toEqual([
      settings.types[0],
    ]);
    expect(catalogRows(settings, 'type', { binding: 'unlinked' })).toEqual([settings.types[1]]);
    expect(catalogRows(settings, 'type', { mode: 'MODEL', search: '物料' })).toEqual([]);
  });

  it('模型可按嵌套字段路径、字段标题及字段类型筛选', () => {
    expect(catalogRows(settings, 'model', { search: 'line.SKU', fieldType: 'string' })).toEqual(settings.models);
    expect(catalogRows(settings, 'model', { search: '料号' })).toEqual(settings.models);
    expect(catalogRows(settings, 'model', { fieldType: 'array' })).toEqual([]);
  });

  it('映射同时匹配打印类型和目标表', () => {
    expect(catalogRows(settings, 'mapping', { typeCode: 'ORDER', collectionName: 'stockOut' })).toEqual([
      settings.mappings[1],
    ]);
    expect(catalogRows(settings, 'mapping', { typeCode: 'SKU', collectionName: 'stockOut' })).toEqual([]);
  });
});

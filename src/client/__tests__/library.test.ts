import { describe, expect, it } from 'vitest';
import { configOf, pack, unpack } from '../library-derive';
import { parsePrintData, preparePreview, serializeTemplate } from '../engine/template';
import { miniData, miniTemplate } from '../samples/label-5x5';
import { exampleData } from '../samples/example-data';
import sample from '../samples/label-100x70.json';
import data from '../samples/print-data.json';

describe('标签模板读写与预览', () => {
  const t = (key: string) => key;
  it('列表和设计器读取同一份设置，不把正文、拼版和派生字段混入配置', () => {
    const config = {
      category: 'DOCUMENT' as const,
      enabled: false,
      code: 'A',
      typeCode: 'ORDER',
      priority: 3,
      rules: { $and: [{ status: { $eq: 'DONE' } }] },
      extraFields: ['customer.code'],
    };
    const record = { ...config, template: sample, layout: { enabled: true }, version: 5, templateFields: ['id'] };
    expect(configOf(record)).toEqual(config);
    expect(configOf()).toMatchObject({ enabled: true, typeCode: null, rules: { $and: [] }, extraFields: [] });
  });
  it('重开示例时还原数据，其他模板同名字段不会套用示例码值', () => {
    expect(JSON.parse(exampleData(unpack(sample, t)))).toEqual(data);
    expect(JSON.parse(exampleData(unpack(miniTemplate, t)))).toEqual(miniData);
    const imported = structuredClone(miniTemplate);
    imported.pages[0].elements[0].sample = 'X';
    expect(exampleData(unpack(imported, t))).toBe('{}');
  });
  it('V1 直接读写并保留坐标精度，拒绝二次包装和旧版结构', () => {
    const design = unpack(miniTemplate, t);
    design.boards[0].items[0].options.left = 0.585;
    const line = serializeTemplate(pack(design));
    expect(line).not.toContain('\n');
    const saved = JSON.parse(line);
    expect(saved.schemaVersion).toBe(1);
    expect(unpack(saved, t).boards[0].items[0].options.left).toBeCloseTo(0.585, 7);
    expect(miniTemplate.pages[0].elements[0].x).toBe(0.2);
    for (const wrapper of [{ template: miniTemplate }, { template: JSON.stringify(miniTemplate) }, { panels: [] }])
      expect(() => unpack(wrapper, t)).toThrow('Template.Version');
  });
  it('画布样例只取第一条，五列模板有可用码值', async () => {
    const prepared = await preparePreview(unpack(miniTemplate, t), parsePrintData(JSON.stringify(miniData)));
    expect(prepared.data.preview_0_0).toBe('01');
    expect(() => parsePrintData('[null]')).toThrow();
  });
  it('交货示例包含可打印内容', async () => {
    const { template } = await preparePreview(unpack(sample, t), data);
    expect(template.boards[0].width).toBe(100);
    expect(template.boards[0].items.length).toBeGreaterThan(20);
  });
  it('格式化和样式在独立虚拟机执行，只输出白名单属性', async () => {
    const element = {
      id: 'a',
      type: 'text',
      options: {
        field: 'batch',
        formatter: 'function(title,value){return typeof window + value}',
        styler: 'function(v,o,target){target.css("font-size","16px");return {fontWeight:"bold", position:"fixed"}}',
      },
    };
    const { template, data } = await preparePreview(
      { boards: [{ width: 10, height: 10, items: [element] }] },
      { batch: 'AB' },
    );
    expect(data.preview_0_0).toBe('undefinedAB');
    const out = template.boards[0].items[0].options;
    expect(out.fontSize).toBe(12);
    expect(out.fontWeight).toBe('bold');
    expect(out.position).toBeUndefined();
    expect(out.styler).toBeUndefined();
    expect(out.formatter).toBeUndefined();
  });
});

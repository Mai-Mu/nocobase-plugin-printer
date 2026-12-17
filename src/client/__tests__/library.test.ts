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
    expect(JSON.parse(exampleData(sample))).toEqual(data);
    expect(JSON.parse(exampleData(miniTemplate))).toEqual(miniData);
    const imported = structuredClone(miniTemplate);
    imported.panels[0].printElements[0].options.testData = 'X';
    expect(exampleData(imported)).toBe('{}');
  });
  it('支持对象与单行字符串包装，保留业务外层字段及精度', () => {
    for (const value of [miniTemplate, JSON.stringify(miniTemplate)]) {
      const source = { extra: 'ok', template: value };
      const edited = unpack(source, t);
      edited.panels[0].printElements[0].options.left = 0.585;
      const line = serializeTemplate(pack(source, edited));
      expect(line).not.toContain('\n');
      expect(typeof JSON.parse(line).template).toBe(typeof value);
      expect(JSON.parse(line).extra).toBe('ok');
      expect(unpack(JSON.parse(line), t)).toEqual(edited);
      expect(unpack(source, t)).toEqual(miniTemplate);
    }
  });
  it('试打印只取第一条，五列模板有可用码值', async () => {
    const prepared = await preparePreview(miniTemplate, parsePrintData(JSON.stringify(miniData)));
    expect(prepared.data.preview_0_0).toBe('01');
    expect(() => parsePrintData('[null]')).toThrow();
  });
  it('交货示例包含可打印内容', async () => {
    const { template } = await preparePreview(sample, data);
    expect(template.panels[0].width).toBe(100);
    expect(template.panels[0].printElements.length).toBeGreaterThan(20);
  });
  it('格式化和样式在独立虚拟机执行，只输出白名单属性', async () => {
    const element = {
      printElementType: { type: 'text' },
      options: {
        field: 'batch',
        formatter: 'function(title,value){return typeof window + value}',
        styler: 'function(v,o,target){target.css("font-size","16px");return {fontWeight:"bold", position:"fixed"}}',
      },
    };
    const { template, data } = await preparePreview(
      { panels: [{ width: 10, height: 10, printElements: [element] }] },
      { batch: 'AB' },
    );
    expect(data.preview_0_0).toBe('undefinedAB');
    const out = template.panels[0].printElements[0].options;
    expect(out.fontSize).toBe(12);
    expect(out.fontWeight).toBe('bold');
    expect(out.position).toBeUndefined();
    expect(out.styler).toBeUndefined();
    expect(out.formatter).toBeUndefined();
  });
});

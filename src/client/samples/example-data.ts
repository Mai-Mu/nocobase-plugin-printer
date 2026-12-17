import delivery from './label-100x70.json';
import data from './print-data.json';
import { miniData, miniTemplate } from './label-5x5';

// 仅还原内置示例的测试值，避免其他模板因为同样叫 qr 而打印出示例码。
export function exampleData(template: { panels: any[] }) {
  const panel = template.panels[0];
  if (template.panels.length !== 1 || !panel) return '{}';
  const matches = (sample: typeof panel) =>
    Number(sample.width) === Number(panel.width) &&
    Number(sample.height) === Number(panel.height) &&
    sample.printElements.length === panel.printElements.length &&
    sample.printElements.every(({ options }, i) => {
      const target = panel.printElements[i].options;
      return ['field', 'testData', 'textType', 'format'].every((key) => options[key] === target[key]);
    });
  if (matches(miniTemplate.panels[0])) return JSON.stringify(miniData, null, 2);
  if (matches(delivery.panels[0])) return JSON.stringify(data, null, 2);
  return '{}';
}

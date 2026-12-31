import shipment from '../../../docs/examples/DELIVERY_NOTE.json';
import delivery from './label-100x70.json';
import data from './print-data.json';
import { miniData, miniTemplate } from './label-5x5';
import { openDesign, saveDesign, type Design } from '../../common/design-model';
import { stableJson } from '../../common/versioning';
import { parsePrintRows } from '../engine/template';
import type { Row, Translate } from '../print/layout-derive';

// 保留原文供编辑和画布取样，试印、导出共用校验过的完整记录。
export function readSample(text: string, t: Translate): { text: string; rows: Row[] } {
  const rows = parsePrintRows(text, t);
  if (!rows.length) throw new Error(t('No sample record to preview'));
  return { text, rows };
}

// 按协议规范化后精确匹配内置示例，防止同名业务字段被自动套用演示数据。
const fingerprint = (source: unknown) => stableJson(saveDesign(openDesign(source)));
const miniKey = fingerprint(miniTemplate);
const deliveryKey = fingerprint(delivery);
const shipmentKey = fingerprint(shipment);
export const shipmentData = {
  number: 'DH-20261211-018',
  items: Array.from({ length: 52 }, (_, i) => ({
    sku: { code: 'M-' + String(i + 1).padStart(4, '0'), name: 'Demo ' + String.fromCharCode(65 + (i % 6)) },
    quantity: (i % 13) + 1,
  })),
};
export { shipment };
export function exampleData(template: Design) {
  const key = stableJson(saveDesign(template));
  if (key === shipmentKey) return JSON.stringify(shipmentData, null, 2);
  if (key === miniKey) return JSON.stringify(miniData, null, 2);
  if (key === deliveryKey) return JSON.stringify(data, null, 2);
  return '{}';
}

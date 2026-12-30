import { defineCollection } from '@nocobase/database';

// 放入业务插件的 src/server/collections。示例按每张标签每次操作记录一行。
export default defineCollection({
  name: 'packingPrintEvents',
  fields: [
    { name: 'eventKey', type: 'string', unique: true, allowNull: false },
    { name: 'action', type: 'string', allowNull: false },
    { name: 'batchId', type: 'bigInt', allowNull: false },
    { name: 'batchCode', type: 'string', allowNull: false },
    { name: 'detailId', type: 'bigInt', allowNull: false },
    { name: 'reprintLogId', type: 'bigInt' },
    { name: 'sourceId', type: 'string', allowNull: false },
    { name: 'splitIndex', type: 'integer', allowNull: false },
    { name: 'copyIndex', type: 'integer', allowNull: false },
    { name: 'materialCode', type: 'string', allowNull: false },
    { name: 'supplierCode', type: 'string', allowNull: false },
    { name: 'labelQty', type: 'bigInt', allowNull: false },
    { name: 'printedBy', type: 'string', allowNull: false },
  ],
  indexes: [{ fields: ['batchId'] }, { fields: ['detailId'] }, { fields: ['sourceId'] }],
});

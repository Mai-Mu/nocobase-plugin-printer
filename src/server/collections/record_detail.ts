import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_record_detail',
  fields: [
    { name: 'recordId', type: 'bigInt', allowNull: false },
    { name: 'sourceId', type: 'string', allowNull: false },
    { name: 'splitIndex', type: 'integer' },
    { name: 'copyIndex', type: 'integer' },
    { name: 'code', type: 'string', allowNull: false },
    { name: 'name', type: 'string', allowNull: false },
    { name: 'category', type: 'string', allowNull: false },
    { name: 'snapshotId', type: 'bigInt', allowNull: false },
    // 同一快照可以对应多次发布。未启用版本管理时的历史明细无法确定发布版。
    { name: 'publishedVersion', type: 'integer', allowNull: true },
    { name: 'data', type: 'json', allowNull: false },
  ],
  indexes: [{ fields: ['recordId'] }],
});

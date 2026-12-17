import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_record_detail',
  fields: [
    { name: 'recordId', type: 'bigInt', allowNull: false },
    { name: 'sourceId', type: 'string', allowNull: false },
    { name: 'code', type: 'string', allowNull: false },
    { name: 'name', type: 'string', allowNull: false },
    { name: 'category', type: 'string', allowNull: false },
    { name: 'template', type: 'json', allowNull: false },
    { name: 'layout', type: 'json' },
    { name: 'data', type: 'json', allowNull: false },
  ],
  indexes: [{ fields: ['recordId'] }],
});

import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_reprint_log',
  fields: [
    { name: 'recordId', type: 'bigInt', allowNull: false },
    { name: 'printedBy', type: 'string', allowNull: false },
    { name: 'count', type: 'integer', allowNull: false },
    { name: 'detailIds', type: 'json', allowNull: false },
  ],
  indexes: [{ fields: ['recordId'] }],
});

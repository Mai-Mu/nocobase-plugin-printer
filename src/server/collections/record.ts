import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_record',
  fields: [
    { name: 'code', type: 'string', allowNull: false, unique: true },
    { name: 'source', type: 'string', allowNull: false },
    { name: 'collectionName', type: 'string', allowNull: false },
    { name: 'count', type: 'integer', allowNull: false },
    { name: 'printedBy', type: 'string', allowNull: false },
    { name: 'hookBinding', type: 'json' },
  ],
});

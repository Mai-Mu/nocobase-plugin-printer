import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_mapping',
  fields: [
    { name: 'code', type: 'string', allowNull: false, unique: true },
    { name: 'name', type: 'string', allowNull: false },
    { name: 'typeCode', type: 'string', allowNull: false },
    { name: 'collectionName', type: 'string', allowNull: false },
  ],
  indexes: [{ fields: ['typeCode', 'collectionName'], unique: true }],
});

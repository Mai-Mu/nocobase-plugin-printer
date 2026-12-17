import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_mapping_detail',
  fields: [
    { name: 'mappingId', type: 'bigInt', allowNull: false },
    { name: 'modelField', type: 'string', allowNull: false },
    { name: 'collectionField', type: 'string', allowNull: false },
  ],
  indexes: [{ fields: ['mappingId', 'modelField'], unique: true }],
});

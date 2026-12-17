import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_model_field',
  fields: [
    { name: 'modelId', type: 'bigInt', allowNull: false },
    { name: 'path', type: 'string', allowNull: false },
    { name: 'title', type: 'string', allowNull: false },
    { name: 'type', type: 'string', allowNull: false },
  ],
  indexes: [{ fields: ['modelId', 'path'], unique: true }],
});

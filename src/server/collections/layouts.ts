import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_layout',
  fields: [
    { name: 'templateId', type: 'bigInt', allowNull: false, unique: true },
    { name: 'layout', type: 'json', allowNull: false },
  ],
});

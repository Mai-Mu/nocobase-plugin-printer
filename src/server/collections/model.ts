import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_model',
  fields: [
    { name: 'code', type: 'string', allowNull: false, unique: true },
    { name: 'name', type: 'string', allowNull: false },
  ],
});

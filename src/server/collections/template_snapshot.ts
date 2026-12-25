import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_template_snapshot',
  fields: [
    { name: 'code', type: 'string', allowNull: false },
    { name: 'digest', type: 'string', allowNull: false, unique: true },
    { name: 'template', type: 'json', allowNull: false },
    { name: 'layout', type: 'json' },
  ],
});

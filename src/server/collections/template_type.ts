import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_template_type',
  fields: [
    { name: 'code', type: 'string', allowNull: false, unique: true },
    { name: 'name', type: 'string', allowNull: false },
    { name: 'mode', type: 'string', allowNull: false },
    { name: 'sourceName', type: 'string', allowNull: false },
    { name: 'beforeHook', type: 'string' },
    { name: 'afterHook', type: 'string' },
  ],
});

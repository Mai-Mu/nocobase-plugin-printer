import { definePrinterCollection } from '../catalog';

export default definePrinterCollection({
  name: 'o_printer_template',
  fields: [
    { name: 'code', type: 'string', allowNull: false, unique: true },
    { name: 'name', type: 'string', allowNull: false },
    { name: 'template', type: 'json', allowNull: false },
    { name: 'version', type: 'integer', allowNull: false, defaultValue: 1 },
    { name: 'typeCode', type: 'string' },
    { name: 'enabled', type: 'boolean', allowNull: false, defaultValue: true },
    { name: 'priority', type: 'double', allowNull: false, defaultValue: 0 },
    { name: 'category', type: 'string', allowNull: false, defaultValue: 'LABEL' },
    { name: 'rules', type: 'json' },
    { name: 'extraFields', type: 'json' },
    { name: 'templateFields', type: 'json' },
    { name: 'requiredFields', type: 'json' },
  ],
  indexes: [{ fields: ['typeCode', 'enabled'] }],
});
